import type { RefObject } from 'react';
import { useRef } from 'react';
import type { HandclapEngine } from '../engine/audio';
import { ClockMap, FrameRateMonitor } from '../engine/clock';
import type { PlaySettings, TimingDiagnosticsSnapshot } from '../engine/types';
import { useLiveStore } from '../liveStore';

interface PlayClockInput {
  audioRef: RefObject<HandclapEngine | null>;
  settingsRef: RefObject<PlaySettings>;
}

/** 音に合わせた時計。いま耳に届いている所と、判定に使う時刻を求める */
export function usePlayClock({
  audioRef,
  settingsRef,
}: PlayClockInput) {
  const diagnosticsStore = useLiveStore<TimingDiagnosticsSnapshot>(() => ({
    estimatedHz: 60,
    medianFrameMs: 16.67,
    isLowRefreshWarning: true,
    outputLatencyMs: 0,
    clockMode: 'uninitialized',
    recordedPressCount: 0,
  }));

  const clockMapRef = useRef<ClockMap | null>(null);
  const frameMonitorRef = useRef<FrameRateMonitor>(new FrameRateMonitor(30));

  const getAudibleChartMs = (perfMs = performance.now()): number => {
    const engine = audioRef.current;
    if (!engine) return 0;
    const cm = clockMapRef.current;
    if (
      settingsRef.current.autoLatencyCompensation &&
      engine.isPlaying() &&
      cm &&
      cm.isReady()
    ) {
      return cm.perfToChartMs(perfMs, (ctxSec) => engine.chartMsAtCtxSec(ctxSec));
    }
    return engine.getCurrentTimeMs();
  };

  /** 判定に使う時刻。打鍵とフレームの両方に同じ補正をかけないと、遅めの打鍵が先に見逃し扱いになる。 */
  const toJudgeMs = (audibleChartMs: number): number =>
    audibleChartMs - settingsRef.current.judgeOffsetMs;

  return { frameMonitorRef, clockMapRef, diagnosticsStore, toJudgeMs, getAudibleChartMs };
}
