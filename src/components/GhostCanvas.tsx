import { useEffect, useRef } from 'react';
import type { JudgeEngine } from '../engine/judge';
import { computeEffectiveWhite, renderPlayfield, startHiSpeed } from '../engine/renderer';
import type { ChartData, PlaySettings } from '../engine/types';
import { currentFit } from '../frameFit';

/** 自分のレーンの描画を妨げないよう、横のレーンは2コマに1回だけ描く */
const FRAME_SKIP = 2;

/** 打鍵を時刻に合わせて流すもの */
export interface LanePlayer {
  advance: (chartMs: number, perfMs: number) => void;
  /** 時刻が戻ったときに呼ぶ */
  seek?: (chartMs: number) => void;
  readonly judge: JudgeEngine;
  readonly activeLanes: boolean[];
}

interface GhostCanvasProps {
  chart: ChartData;
  /** 変わると、最初から流し直す。呼び出し側で値を固定しておくこと */
  createPlayer: () => LanePlayer;
  settings: PlaySettings;
  /** 見せる譜面時刻 */
  nowMs: () => number;
}

/** 自分のレーンの横に出す、ほかのプレイのレーン */
export function GhostCanvas({ chart, createPlayer, settings, nowMs }: GhostCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const live = useRef({ settings, nowMs });
  useEffect(() => {
    live.current = { settings, nowMs };
  });
  useEffect(() => {
    const player = createPlayer();
    let raf = 0;
    let count = 0;
    let last = -Infinity;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      if (count++ % FRAME_SKIP !== 0) return;
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;
      const now = performance.now();
      const ms = live.current.nowMs();
      if (ms < last) player.seek?.(ms);
      last = ms;
      player.advance(ms, now);
      const box = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const [w, h] = [Math.max(1, Math.floor(box.width * dpr)), Math.max(1, Math.floor(box.height * dpr))];
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // 見やすさは自分の設定のまま。演出は、自分のレーンの邪魔にならないように切る
      const view: PlaySettings = { ...live.current.settings, bombLevel: 'off', fullComboEffect: false, showEarlyLateMs: false };
      const hs = startHiSpeed(chart, 1, view.greenNumber, computeEffectiveWhite(view));
      renderPlayfield(ctx, box.width, box.height, chart, view, hs, Math.max(0, ms), 1, 0, player.activeLanes, null, null, player.judge.getSnapshot(), null, now, null, currentFit(view).lane);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [chart, createPlayer]);
  return <canvas ref={canvasRef} />;
}
