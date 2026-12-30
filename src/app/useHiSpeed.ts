import type { Dispatch, RefObject, SetStateAction } from 'react';
import { useCallback, useRef, useState } from 'react';
import type { HandclapEngine } from '../engine/audio';
import { clampGreen } from '../engine/limits';
import { computeEffectiveWhite, computeGreenFromHiSpeed, computeHiSpeed, startHiSpeed } from '../engine/renderer';
import { DEFAULT_GENERATOR_CONFIG } from '../engine/share';
import type { ChartData, PlaySettings } from '../engine/types';
import { useLiveStore } from '../liveStore';

interface HiSpeedInput {
  settings: PlaySettings;
  settingsRef: RefObject<PlaySettings>;
  setSettings: Dispatch<SetStateAction<PlaySettings>>;
  chartRef: RefObject<ChartData>;
  liveRateRef: RefObject<number>;
  audioRef: RefObject<HandclapEngine | null>;
}

/** ハイスピード・緑数字・白数字。始まりの緑数字は、前のプレイの終わりの値を引き継ぐ */
export function useHiSpeed({
  settings,
  settingsRef,
  setSettings,
  chartRef,
  liveRateRef,
  audioRef,
}: HiSpeedInput) {
  const bpmStore = useLiveStore(() => 180);
  const setLiveBpm = bpmStore.set;
  const greenStore = useLiveStore(() => settings.greenNumber);
  const setLiveGreen = greenStore.set;

  const [liveHiSpeed, setLiveHiSpeed] = useState(() =>
    computeHiSpeed(
      DEFAULT_GENERATOR_CONFIG.bpm * settings.playbackRate,
      settings.greenNumber,
      computeEffectiveWhite(settings)
    )
  );

  const liveHiSpeedRef = useRef(liveHiSpeed);
  const liveBpmRef = useRef(bpmStore.get());

  /** プレイ中の、いちばん新しい緑数字。次の始まりへ引き継いだら null */
  const playedGreenRef = useRef<number | null>(null);

  /** 本家と同じく、始まりの緑数字は、前のプレイの終わりの値にする。以後の皿チョンも、この値に戻す */
  const takeStartGreen = useCallback((): number => {
    if (playedGreenRef.current === null) return settingsRef.current.greenNumber;
    const greenNumber = clampGreen(playedGreenRef.current);
    playedGreenRef.current = null;
    setSettings((s) => ({ ...s, greenNumber }));
    return greenNumber;
  }, [settingsRef, setSettings]);

  /** 先頭に戻ったときの、始まりのハイスピード */
  const resetHiSpeed = () => {
    const hs = startHiSpeed(chartRef.current, liveRateRef.current, takeStartGreen(), computeEffectiveWhite(settingsRef.current));
    liveHiSpeedRef.current = hs;
    setLiveHiSpeed(hs);
  };

  const setFhsMode = (nextFhs: boolean) => {
    setSettings((prev) => {
      if (prev.fhs === nextFhs) return prev;
      if (nextFhs) {
        const effW = computeEffectiveWhite(prev);
        const lockedGreen = clampGreen(computeGreenFromHiSpeed(liveBpmRef.current, liveHiSpeedRef.current, effW));
        setLiveGreen(lockedGreen);
        return { ...prev, fhs: true, greenNumber: lockedGreen };
      }
      return { ...prev, fhs: false };
    });
  };

  /** 途中で止めている間に変えた緑数字も、終わりの値として引き継ぐ */
  const notePausedGreen = (green: number) => {
    if (playedGreenRef.current !== null) playedGreenRef.current = green;
  };
  /** まだ1つも流れていないか。カウントダウン中も含む */
  const atStart = (): boolean => {
    const engine = audioRef.current;
    return playedGreenRef.current === null && (!engine?.isPlaying() || engine.getCountdownMs() > 0);
  };

  const toggleFhsMode = () => setFhsMode(!settingsRef.current.fhs);

  const handleTargetGreenChange = (nextTargetGreen: number) => {
    const clamped = clampGreen(nextTargetGreen);
    const effW = computeEffectiveWhite(settingsRef.current);
    const nextHs = computeHiSpeed(liveBpmRef.current, clamped, effW);
    liveHiSpeedRef.current = nextHs;
    setLiveHiSpeed(nextHs);
    setLiveGreen(clamped);
    notePausedGreen(clamped);
    setSettings((s) => ({ ...s, greenNumber: clamped }));
  };

  const updateWhiteCover = (
    patch: Partial<Pick<PlaySettings, 'suddenPlus' | 'suddenEnabled' | 'lift'>>
  ) => {
    setSettings((prev) => {
      const next: PlaySettings = { ...prev, ...patch };
      next.suddenPlus = Math.max(0, Math.min(850, Math.round(next.suddenPlus)));
      next.lift = Math.max(0, Math.min(500, Math.round(next.lift)));
      if (next.suddenPlus + next.lift > 950) {
        if (patch.suddenPlus !== undefined) next.suddenPlus = Math.max(0, 950 - next.lift);
        else if (patch.lift !== undefined) next.lift = Math.max(0, 950 - next.suddenPlus);
      }
      const newW = computeEffectiveWhite(next);
      if (next.fhs) {
        const nextHs = computeHiSpeed(liveBpmRef.current, next.greenNumber, newW);
        liveHiSpeedRef.current = nextHs;
        setLiveHiSpeed(nextHs);
      }
      const green = computeGreenFromHiSpeed(liveBpmRef.current, liveHiSpeedRef.current, newW);
      setLiveGreen(green);
      notePausedGreen(green);
      return next;
    });
  };

  const adjustHiSpeedByStep = (direction: 1 | -1) => {
    const prev = settingsRef.current;
    const effW = computeEffectiveWhite(prev);
    const currentHs = liveHiSpeedRef.current;
    const step = prev.fhs ? prev.hsStep : 0.25;
    let nextHs: number;
    if (!prev.fhs) {
      const nearest = Math.round(currentHs / step) * step;
      if (Math.abs(currentHs - nearest) < step * 0.15) nextHs = nearest + direction * step;
      else
        nextHs =
          direction > 0
            ? Math.ceil(currentHs / step) * step
            : Math.floor(currentHs / step) * step;
    } else {
      nextHs = currentHs + direction * step;
    }
    nextHs = Math.max(0.25, Math.min(10.0, Number(nextHs.toFixed(2))));
    liveHiSpeedRef.current = nextHs;
    setLiveHiSpeed(nextHs);
    const newG = computeGreenFromHiSpeed(liveBpmRef.current, nextHs, effW);
    setLiveGreen(newG);
    notePausedGreen(newG);
    // 始める前に変えたら、それが始まりの緑数字になる
    if ((prev.fhs && chartRef.current.bpmTimeline.length <= 1) || atStart()) {
      setSettings((s) => ({ ...s, greenNumber: clampGreen(newG) }));
    }
  };

  return { takeStartGreen, liveHiSpeedRef, setLiveHiSpeed, liveBpmRef, setLiveBpm, setLiveGreen, updateWhiteCover, adjustHiSpeedByStep, toggleFhsMode, resetHiSpeed, playedGreenRef, liveHiSpeed, bpmStore, greenStore, setFhsMode, handleTargetGreenChange };
}
