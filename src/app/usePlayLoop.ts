import type { Dispatch, RefObject, SetStateAction } from 'react';
import { useEffect } from 'react';
import type { HandclapEngine } from '../engine/audio';
import { ClockMap } from '../engine/clock';
import type { FrameRateMonitor } from '../engine/clock';
import type { FrameLog } from '../engine/frameLog';
import { showingFullCombo } from '../engine/fullCombo';
import type { ControllerManager } from '../engine/gamepad';
import { appendInfiniteMeasures, beatToTimeMs } from '../engine/generator';
import type { PlacementProcessor } from '../engine/generator';
import { STEP_UP_MAX } from '../engine/limits';
import { renderPlayfield } from '../engine/renderer';
import { QuickRetry } from '../engine/quickRetry';
import { startGuide } from '../engine/startGuide';
import type { StartPause } from '../engine/startPause';
import type { ChartData, CoverMediaAsset, JudgeKind, JudgeLiveSnapshot, JudgeSkinAsset, TimingDiagnosticsSnapshot } from '../engine/types';
import { input } from '../platform/input';
import { currentFit, playContext } from '../frameFit';
import type { LiveStore } from '../liveStore';
import { padActions } from './padActions';
import type { PadContext } from './padActions';

interface PlayLoopInput {
  /** コントローラーの操作でも使うもの */
  pad: PadContext;
  audioRef: RefObject<HandclapEngine | null>;
  controllerRef: RefObject<ControllerManager | null>;
  frameMonitorRef: RefObject<FrameRateMonitor>;
  clockMapRef: RefObject<ClockMap | null>;
  diagnosticsStore: LiveStore<TimingDiagnosticsSnapshot>;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  chartRef: RefObject<ChartData>;
  loopRangeRef: RefObject<{ start: number | null; end: number | null; }>;
  liveRateRef: RefObject<number>;
  frameLog: FrameLog;
  setLiveJudge: (next: JudgeLiveSnapshot | ((prev: JudgeLiveSnapshot) => JudgeLiveSnapshot)) => void;
  setIsPlaying: Dispatch<SetStateAction<boolean>>;
  startPauseRef: RefObject<StartPause>;
  pendingChangesRef: RefObject<number>;
  bmsSoundPendingRef: RefObject<boolean>;
  liveHiSpeedRef: RefObject<number>;
  suddenMediaRef: RefObject<CoverMediaAsset | null>;
  liftMediaRef: RefObject<CoverMediaAsset | null>;
  judgeSkinsRef: RefObject<Partial<Record<JudgeKind, JudgeSkinAsset>>>;
  liveBpmRef: RefObject<number>;
  playedGreenRef: RefObject<number | null>;
  processorRef: RefObject<PlacementProcessor>;
  setInfiniteTick: Dispatch<SetStateAction<number>>;
  lastStepUpBlockRef: RefObject<number>;
  setLiveRate: Dispatch<SetStateAction<number>>;
  setCurrentMeasure: (next: number | ((prev: number) => number)) => void;
  setLiveBpm: (next: number | ((prev: number) => number)) => void;
  setLiveGreen: (next: number | ((prev: number) => number)) => void;
  enterHeldRef: RefObject<boolean>;
  setStartHeld: (held: boolean) => void;
  /** 「STAGE FAILED」が出ているか */
  stageShownRef: RefObject<boolean>;
}

/** 画面の更新ごとに、コントローラーを読み、譜面を描き、見逃しを判定する */
export function usePlayLoop({
  pad,
  audioRef,
  controllerRef,
  frameMonitorRef,
  clockMapRef,
  diagnosticsStore,
  canvasRef,
  chartRef,
  loopRangeRef,
  liveRateRef,
  frameLog,
  setLiveJudge,
  setIsPlaying,
  startPauseRef,
  pendingChangesRef,
  bmsSoundPendingRef,
  liveHiSpeedRef,
  suddenMediaRef,
  liftMediaRef,
  judgeSkinsRef,
  liveBpmRef,
  playedGreenRef,
  processorRef,
  setInfiniteTick,
  lastStepUpBlockRef,
  setLiveRate,
  setCurrentMeasure,
  setLiveBpm,
  setLiveGreen,
  enterHeldRef,
  setStartHeld,
  stageShownRef,
}: PlayLoopInput) {
  const { viewRef, showCalibrationModalRef, showControllerModalRef, settingsRef, actionsRef, menu, session, toJudgeMs, getAudibleChartMs } = pad;
  useEffect(() => {
    let rafId = 0;
    let lastShownMeasure = -1;
    let lastShownBpm = -1;
    let lastShownGreen = -1;
    let lastClockSampleMs = 0;
    let lastDiagUpdateMs = 0;
    let lastJudgeHudMs = 0;
    const quickRetry = new QuickRetry();

    const frame = (nowMs: number) => {
      const engine = audioRef.current;
      const controller = controllerRef.current;
      const perfNow = performance.now();

      frameMonitorRef.current.tick(nowMs);

      if (engine) {
        const clock = engine.getOutput()?.clock;
        if (clock) {
          if (!clockMapRef.current) {
            clockMapRef.current = new ClockMap(clock, 9);
          }
          if (nowMs - lastClockSampleMs >= 200) {
            clockMapRef.current.sample(perfNow);
            lastClockSampleMs = nowMs;
          }
        }
      }

      if (nowMs - lastDiagUpdateMs >= 400) {
        lastDiagUpdateMs = nowMs;
        const fr = frameMonitorRef.current.getStats();
        const cm = clockMapRef.current;
        diagnosticsStore.set({
          estimatedHz: fr.estimatedHz,
          medianFrameMs: fr.medianFrameMs,
          isLowRefreshWarning: fr.isLowRefreshWarning,
          outputLatencyMs: cm ? cm.getEstimatedOutputLatencyMs() : 0,
          clockMode: cm ? cm.getMode() : 'uninitialized',
          recordedPressCount: session.pressCount,
        });
      }

      input.setPlaying(viewRef.current === 'play' && Boolean(engine?.isPlaying()));
      if (controller && engine) input.eachChange((atMs) => controller.poll(atMs ?? nowMs, padActions(pad, engine), atMs));
      if (controller) {
        const retry = quickRetry.tick(viewRef.current === 'play' && stageShownRef.current, { e1: controller.isHeld('e1'), e2: controller.isHeld('e2') });
        if (retry) actionsRef.current.quickRetry(retry);
      }

      const canvas = canvasRef.current;
      if (viewRef.current === 'play' && canvas && engine) {
        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        const targetW = Math.max(1, Math.floor(rect.width * dpr));
        const targetH = Math.max(1, Math.floor(rect.height * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        const ctx = playContext(canvas);
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          let nowPlayMs = getAudibleChartMs(perfNow);
          const currentChart = chartRef.current;
          const lr = loopRangeRef.current;
          const hasLoop = lr.start !== null && lr.end !== null;

          if (hasLoop && engine.isPlaying()) {
            const loopEndMs = beatToTimeMs(
              currentChart.bpmTimeline,
              currentChart.leadInBeats + lr.end! * 4
            );
            if (nowPlayMs >= loopEndMs) {
              const loopStartMs = beatToTimeMs(
                currentChart.bpmTimeline,
                currentChart.leadInBeats + (lr.start! - 1) * 4
              );
              const preRollMs = Math.min(1000, Math.round(settingsRef.current.startDelaySec * 1000));
              if (settingsRef.current.judgeEnabled) session.finish('loop', loopEndMs, perfNow);
              engine.start(currentChart.notes, loopStartMs, preRollMs, liveRateRef.current);
              session.restart('loop', loopStartMs);
              session.resume(loopStartMs);
              frameLog.pause();
              nowPlayMs = getAudibleChartMs(performance.now());
            }
          } else if (
            !currentChart.config.infinite &&
            engine.isPlaying() &&
            nowPlayMs >= currentChart.totalDurationMs &&
            !showingFullCombo(session.judge.getSnapshot(), settingsRef.current, perfNow)
          ) {
            if (settingsRef.current.judgeEnabled) {
              const outcome = session.finish('end', currentChart.totalDurationMs, perfNow);
              setLiveJudge(session.judge.getSnapshot());
              actionsRef.current.openResultModal(outcome);
            }
            engine.finish();
            setIsPlaying(false);
            actionsRef.current.resetHiSpeed();
          }

          const pause = startPauseRef.current;
          if (menu.visible && engine.isPlaying() && engine.getCountdownMs() > 0) actionsRef.current.holdCountdown();
          if (pause.active) {
            // START を押している間は始まらない（beatoraja と同じ）。ハイスピードとカバーを決める時間になる
            const held = enterHeldRef.current || controller?.isHeld('e1') === true || menu.visible || showCalibrationModalRef.current || showControllerModalRef.current || pendingChangesRef.current > 0 || bmsSoundPendingRef.current;
            if (pause.tick(perfNow, held)) {
              actionsRef.current.endStartPause();
              nowPlayMs = getAudibleChartMs(performance.now());
            } else nowPlayMs = actionsRef.current.startPoint().startMs - settingsRef.current.startDelaySec * 1000 * liveRateRef.current;
          }
          const countdownMs = engine.getCountdownMs();
          // E4 は、プレイ中だけ E1 と同じ
          const startHeld = enterHeldRef.current || controller?.isHeld('e1') === true || (engine.isPlaying() && controller?.isHeld('e4') === true);
          setStartHeld(startHeld);
          const guide = pause.active ? startGuide(currentChart, actionsRef.current.startPoint().startMs, perfNow) : null;
          if (settingsRef.current.judgeEnabled && engine.isPlaying() && countdownMs <= 0) {
            session.frame(toJudgeMs(nowPlayMs), perfNow);
            if (session.isFailed) actionsRef.current.stopSong();
          }
          const judgeSnapshot = settingsRef.current.judgeEnabled
            ? session.judge.getSnapshot()
            : null;

          if (judgeSnapshot && nowMs - lastJudgeHudMs >= 80) {
            lastJudgeHudMs = nowMs;
            setLiveJudge(judgeSnapshot);
          }

          const hud = renderPlayfield(
            ctx,
            rect.width,
            rect.height,
            currentChart,
            settingsRef.current,
            liveHiSpeedRef.current,
            nowPlayMs,
            liveRateRef.current,
            countdownMs,
            controller?.activeLanes,
            suddenMediaRef.current,
            liftMediaRef.current,
            judgeSnapshot,
            judgeSkinsRef.current,
            perfNow,
            judgeSnapshot?.fullComboAtPerfMs ?? null,
            currentFit(settingsRef.current).lane,
            { numbers: startHeld || settingsRef.current.numbersAlways, guide }
          );
          if (engine.isPlaying() && countdownMs <= 0) {
            frameLog.frame(perfNow, nowPlayMs, liveRateRef.current, performance.now() - perfNow);
          }

          liveBpmRef.current = hud.currentBpm;
          if (engine.isPlaying() && countdownMs <= 0) playedGreenRef.current = hud.effectiveGreen;

          if (currentChart.config.infinite && !hasLoop && engine.isPlaying()) {
            const remainingMeasures =
              currentChart.totalMeasures - (hud.currentBeat - currentChart.leadInBeats) / 4;
            if (remainingMeasures < 8) {
              appendInfiniteMeasures(currentChart, 16, processorRef.current);
              engine.setChartTiming(currentChart.bpmTimeline);
              engine.updateNotes(currentChart.notes);
              session.extendChart(nowPlayMs);
              setInfiniteTick((t) => t + 1);
            }
          }

          const m = Math.floor((hud.currentBeat - currentChart.leadInBeats) / 4) + 1;
          const clampedM = Math.max(0, Math.min(currentChart.totalMeasures, m));

          if (
            settingsRef.current.autoStepUpEnabled &&
            !hasLoop &&
            engine.isPlaying() &&
            clampedM > 0
          ) {
            const stepBlock = Math.floor((clampedM - 1) / settingsRef.current.autoStepUpMeasures);
            if (stepBlock > lastStepUpBlockRef.current) {
              lastStepUpBlockRef.current = stepBlock;
              const nextRate = Math.min(
                STEP_UP_MAX,
                Number(
                  (
                    settingsRef.current.playbackRate +
                    stepBlock * settingsRef.current.autoStepUpDelta
                  ).toFixed(2)
                )
              );
              if (Math.abs(nextRate - liveRateRef.current) > 0.001) {
                liveRateRef.current = nextRate;
                setLiveRate(nextRate);
                engine.setPlaybackRate(nextRate);
                session.setRate(nextRate, nowPlayMs);
              }
            }
          }

          if (clampedM !== lastShownMeasure) {
            lastShownMeasure = clampedM;
            setCurrentMeasure(clampedM);
          }
          if (hud.currentBpm !== lastShownBpm) {
            lastShownBpm = hud.currentBpm;
            setLiveBpm(hud.currentBpm);
          }
          if (hud.effectiveGreen !== lastShownGreen) {
            lastShownGreen = hud.effectiveGreen;
            setLiveGreen(hud.effectiveGreen);
          }
        }
      }
      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(rafId);
  }, [menu, enterHeldRef, setStartHeld, stageShownRef]);
}
