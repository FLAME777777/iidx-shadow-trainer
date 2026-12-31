import type { Dispatch, RefObject, SetStateAction } from 'react';
import { useRef, useState } from 'react';
import type { ControlTab } from '../components/settings/choices';
import type { HandclapEngine } from '../engine/audio';
import { ClockMap } from '../engine/clock';
import type { FrameLog } from '../engine/frameLog';
import { beatToTimeMs } from '../engine/generator';
import type { HoldMenu } from '../engine/holdMenu';
import { canPause } from '../engine/pauseRule';
import type { PlaySession } from '../engine/playSession';
import type { RunBundle, RunOutcome } from '../engine/runTypes';
import { StartPause } from '../engine/startPause';
import { whenSteady } from '../engine/steadyFrames';
import type { ChartData, JudgeLiveSnapshot, PlaySettings } from '../engine/types';
import type { LiveMatch } from './playActions';

interface PlaybackInput {
  retireMatch: () => void;
  audioRef: RefObject<HandclapEngine | null>;
  session: PlaySession;
  setIsPlaying: Dispatch<SetStateAction<boolean>>;
  menu: HoldMenu;
  setActiveTab: Dispatch<SetStateAction<ControlTab>>;
  matchRef: RefObject<LiveMatch | null>;
  chartRef: RefObject<ChartData>;
  pendingChangesRef: RefObject<number>;
  bmsSoundPendingRef: RefObject<boolean>;
  loopRangeRef: RefObject<{ start: number | null; end: number | null; }>;
  setLiveJudge: (next: JudgeLiveSnapshot | ((prev: JudgeLiveSnapshot) => JudgeLiveSnapshot)) => void;
  settingsRef: RefObject<PlaySettings>;
  liveRateRef: RefObject<number>;
  clockMapRef: RefObject<ClockMap | null>;
  lastRunRef: RefObject<RunBundle | null>;
  frameLog: FrameLog;
}

/** 再生の開始・一時停止・空白時間。止める経路を1つにして、音の停止と記録の保存をそろえる */
export function usePlayback({
  retireMatch,
  audioRef,
  session,
  setIsPlaying,
  menu,
  setActiveTab,
  matchRef,
  chartRef,
  pendingChangesRef,
  bmsSoundPendingRef,
  loopRangeRef,
  setLiveJudge,
  settingsRef,
  liveRateRef,
  clockMapRef,
  lastRunRef,
  frameLog,
}: PlaybackInput) {
  const [isPreparing, setIsPreparing] = useState(false);
  const cancelStartRef = useRef<(() => void) | null>(null);
  const startedChartRef = useRef<ChartData | null>(null);

  const startPauseRef = useRef(new StartPause());
  const [isPausing, setIsPausing] = useState(false);

  /** 再生を止める唯一の経路。音声の停止と記録の途中保存を必ず揃える。 */
  const cancelWaitingStart = () => {
    cancelStartRef.current?.();
    cancelStartRef.current = null;
    startPauseRef.current.cancel();
    setIsPausing(false);
    setIsPreparing(false);
  };

  const pausePlayback = () => {
    cancelWaitingStart();
    // 対戦は途中から再開できないので、止めたら棄権にする
    retireMatch();
    const engine = audioRef.current;
    if (!engine?.isPlaying()) {
      engine?.pause(); // 曲の余韻だけが残っていることがある
      return;
    }
    session.pause(engine.pause());
    setIsPlaying(false);
  };

  /** 空白時間に入る。終わったら、画面の更新の中から startPlayback を呼ぶ */
  const beginStartPause = () => {
    cancelWaitingStart();
    menu.set(false);
    setActiveTab('basic');
    startPauseRef.current.begin();
    cancelStartRef.current = () => {};
    setIsPausing(true);
  };
  /** 先頭から始めるときは、設定を直せるように空白時間をはさむ。止めた所から続けるときは、はさまない */
  const startOrPause = () => {
    if (startPoint().fresh) beginStartPause();
    else startPlayback();
  };
  const endStartPause = () => {
    cancelWaitingStart();
    startPlayback();
  };
  /** カウントダウン中に設定を開いたら、空白時間へ戻す */
  const holdCountdown = () => {
    if (matchRef.current) return;
    pausePlayback();
    startPauseRef.current.begin();
    cancelStartRef.current = () => {};
    setIsPausing(true);
  };

  /** 曲を途中で終わらせる。全部のノーツを判定した後なら、最後まで通したことにする（beatoraja と同じ）。対戦は止められない */
  const endSong = (): RunOutcome | null => {
    const engine = audioRef.current;
    if (!engine?.isPlaying() || matchRef.current) return null;
    const atMs = engine.pause();
    let outcome: RunOutcome = 'interrupted';
    if (session.isOver) outcome = session.finish('end', chartRef.current.totalDurationMs, performance.now());
    else session.stop(atMs);
    setLiveJudge(session.judge.getSnapshot());
    engine.reset();
    setIsPlaying(false);
    return outcome;
  };

  const pausable = () => canPause({ inMatch: matchRef.current !== null, isBms: chartRef.current.source !== undefined && chartRef.current.source.practiceOf === undefined, startKind: session.startKind });

  const togglePlay = () => {
    const engine = audioRef.current;
    if (!engine) return;
    // 打鍵の途中で触れてしまっても、対戦は止めない。やめるときは「棄権」を押す
    if (matchRef.current) return;
    if (engine.isPlaying() && !pausable()) return;
    if (engine.isPlaying() || cancelStartRef.current) {
      pausePlayback();
    } else if (startedChartRef.current !== chartRef.current || pendingChangesRef.current > 0) {
      // 譜面を変えた後の最初の1回だけ、生成と描画の後始末が済むのを待つ
      setIsPreparing(true);
      cancelStartRef.current = whenSteady(
        () => pendingChangesRef.current === 0 && !bmsSoundPendingRef.current,
        () => {
          cancelWaitingStart();
          startOrPause();
        }
      );
    } else startOrPause();
  };

  /** 今始めると、どこからになるか。fresh は、先頭か、選んだ区間の頭から */
  const startPoint = (): { startMs: number; fresh: boolean } => {
    const curChart = chartRef.current;
    const curMs = audioRef.current?.getCurrentTimeMs() ?? 0;
    const { start, end } = loopRangeRef.current;
    if (start !== null && end !== null) {
      const at = (measure: number) => beatToTimeMs(curChart.bpmTimeline, curChart.leadInBeats + measure * 4);
      const loopStartMs = at(start - 1);
      const inside = curMs >= loopStartMs && curMs < at(end) - 50;
      return inside ? { startMs: curMs, fresh: false } : { startMs: loopStartMs, fresh: true };
    }
    const ended = !curChart.config.infinite && curMs >= curChart.totalDurationMs;
    return curMs <= 0 || ended ? { startMs: 0, fresh: true } : { startMs: curMs, fresh: false };
  };

  /** delayMs を渡すと、先頭から、ちょうどその時間のあとに始める */
  const startPlayback = (delayMs?: number) => {
    const engine = audioRef.current;
    if (!engine) return;
    menu.set(false);
    const curChart = chartRef.current;
    startedChartRef.current = curChart;
    const lr = loopRangeRef.current;
    const { startMs, fresh: shouldResetJudge } = delayMs !== undefined ? { startMs: 0, fresh: true } : startPoint();
    if (shouldResetJudge) {
      session.restart(lr.start !== null && lr.end !== null ? 'loop' : 'start', startMs);
      setLiveJudge(session.judge.getSnapshot());
    }
    engine.setChartTiming(curChart.bpmTimeline);
    engine.start(
      curChart.notes,
      startMs,
      delayMs ?? Math.round(settingsRef.current.startDelaySec * 1000),
      liveRateRef.current
    );
    const clock = engine.getOutput()?.clock;
    if (clock) {
      if (!clockMapRef.current) {
        clockMapRef.current = new ClockMap(clock, 9);
      }
      clockMapRef.current.sample(performance.now());
    }
    session.resume(startMs);
    lastRunRef.current = null;
    frameLog.reset();
    setIsPlaying(true);
  };

  return { pausable, endSong, pausePlayback, startPlayback, cancelStartRef, togglePlay, holdCountdown, endStartPause, startPoint, startPauseRef, cancelWaitingStart, isPreparing, isPausing };
}
