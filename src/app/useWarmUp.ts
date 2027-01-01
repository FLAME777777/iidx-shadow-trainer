import type { RefObject } from 'react';
import { useEffect } from 'react';
import type { HandclapEngine } from '../engine/audio';
import type { JudgeKind, JudgeSkinAsset, PlaySettings } from '../engine/types';
import { createWarmUpSteps } from '../engine/warmUp';
import { fontsReady } from '../fonts';
import { currentFit } from '../frameFit';

interface WarmUpInput {
  settings: PlaySettings;
  settingsRef: RefObject<PlaySettings>;
  judgeSkins: Partial<Record<JudgeKind, JudgeSkinAsset>>;
  audioRef: RefObject<HandclapEngine | null>;
}

/** 判定文字やボムを、プレイ前に一度描いておく */
export function useWarmUp({
  settings,
  settingsRef,
  judgeSkins,
  audioRef,
}: WarmUpInput) {
  const usesJudgeImage = settings.judgeStyle === 'custom-image';
  // 判定文字やボムを、プレイ前の手の空いた時間に一度描いておく。ホームにいるうちから始める
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      await fontsReady;
      const fit = currentFit(settingsRef.current);
      const steps = createWarmUpSteps(
        fit.canvas.width,
        fit.canvas.height,
        fit.lane,
        window.devicePixelRatio || 1,
        // ボムを切っていても、入れた直後のプレイに備えて描いておく
        { ...settingsRef.current, bombLevel: 'strong' },
        judgeSkins
      );
      for (const step of steps) {
        const engine = audioRef.current;
        if (cancelled || (engine?.isPlaying() && engine.getCountdownMs() <= 0)) return;
        await step();
      }
    }, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // 色や幅が変わっても GPU のプログラムは同じなので、描き方の種類が変わるときだけやり直す
  }, [audioRef, settingsRef, judgeSkins, usesJudgeImage]);
}
