import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './App.css';
import { CalibrationModal } from './components/CalibrationModal';
import type { CalibrationTapHandler } from './components/CalibrationModal';
import { ControllerModal } from './components/ControllerModal';
import { PLACEMENT_OPTIONS } from './components/placementOptions';
import { HomeView } from './components/HomeView';
import type { HomeTab } from './components/HomeView';
import { BestLane } from './components/BestLane';
import { OpponentLane } from './components/OpponentLane';
import type { TournamentAttempt } from './components/TournamentView';
import { ReplayView } from './components/ReplayView';
import { ResultView } from './components/ResultView';
import { soundOf, useBmsSound } from './useBmsSound';
import type { ResultTab } from './components/ResultView';
import { SavedRunResult } from './components/SavedRunResult';
import { ScorePace } from './components/ScorePace';
import { HandclapEngine } from './engine/audio';
import { DEFAULT_CONTROLLER_MAPPING } from './engine/gamepad';
import { beatToTimeMs, computeActualDensityStats, generateChart } from './engine/generator';
import type { PlacementProcessor } from './engine/generator';
import { ArenaStandings } from './components/ArenaStandings';
import { useArena } from './useArena';
import { input } from './platform/input';
import { onClosing } from './platform/closing';
import { soundDevice } from './platform/sound';
import { FrameLog } from './engine/frameLog';
import { SettingsMenu } from './engine/settingsMenu';
import { loadKeyboard, saveKeyboard } from './engine/keyboard';
import type { KeyboardMapping } from './engine/keyboard';
import { loadFrameReports, saveFrameReport } from './engine/frameReports';
import { buildPlayChart } from './engine/playChart';
import { APP_NAME } from './engine/identity';
import { startSeedingTables } from './engine/bms/tableLoader';
import { loadStoredSongs } from './storedSongs';
import { loadEdits } from './editedSongs';
import { keepStorage } from './platform/database';
import { configBandLabel, getLevelMeta } from './engine/levels';
import { GENERATOR_VERSION } from './engine/limits';
import { measureScratchKeys, scratchKeyGroup } from './engine/scratchKeys';
import { JUDGE_OFFSET_MAX, JUDGE_OFFSET_MIN } from './engine/limits';
import { PlaySession } from './engine/playSession';
import { randomSeed } from './engine/prng';
import { isMatchShift } from './engine/gaugeShift';
import { stageFailedMs } from './engine/quickRetry';
import { ResultRetry, isRetryLane } from './engine/resultRetry';
import type { Retry } from './engine/quickRetry';
import { computeEffectiveWhite, computeGreenFromHiSpeed, greenRange, numbersOnCover, startHiSpeed } from './engine/renderer';
import type { RunBundle, RunOutcome, RunRecord } from './engine/runTypes';
import { buildPlayResult } from './playResult';
import { loadPlaySettings } from './engine/share';
import { analyzeGenerated } from './engine/traitGenerator';
import { Live, useLiveStore } from './liveStore';
import { useRunHistory } from './useRunHistory';
import type { DecodedShareResult } from './engine/share';
import type {
  ChartData,
  CountermeasureLaunchSpec,
  JudgeLiveSnapshot,
  PlacementOption,
  PlayResultPayload,
  PlaySettings,
  SavedChartItem,
} from './engine/types';
import { RANDOM_PLACEMENTS } from './components/settings/choices';
import type { ControlTab } from './components/settings/choices';
import { JudgePanel } from './components/settings/JudgePanel';
import { LanePanel } from './components/settings/LanePanel';
import { NoteLookPanel } from './components/settings/NoteLookPanel';
import { HiSpeedList } from './components/play/HiSpeedList';
import { SpeedPanel } from './components/settings/SpeedPanel';
import { BalancePanel } from './components/settings/BalancePanel';
import { SoundPanel } from './components/settings/SoundPanel';
import { GuidePanel } from './components/settings/GuidePanel';
import { SyncPanel } from './components/settings/SyncPanel';
import { SharePanel } from './components/settings/SharePanel';
import { GeneratorPanel } from './components/settings/GeneratorPanel';
import { GaugeBox } from './components/play/GaugeBox';
import { PlayHud } from './components/play/PlayHud';
import { MeasurePanel } from './components/play/MeasurePanel';
import { TheaterStrip } from './components/play/TheaterStrip';
import { ControllerBar } from './components/play/ControllerBar';
import { BmsNow } from './components/settings/BmsNow';
import { useSkins } from './app/useSkins';
import { useSoundSettings } from './app/useSoundSettings';
import { useShareCode } from './app/useShareCode';
import { useLaneResize } from './app/useLaneResize';
import { useGeneratorSettings } from './app/useGeneratorSettings';
import { useHiSpeed } from './app/useHiSpeed';
import type { LiveMatch, PlayActions } from './app/playActions';
import { useWarmUp } from './app/useWarmUp';
import { usePracticeTime } from './app/usePracticeTime';
import { useController } from './app/useController';
import { usePlayClock } from './app/usePlayClock';
import { usePlayKeys } from './app/usePlayKeys';
import { usePlayLoop } from './app/usePlayLoop';
import type { PadContext } from './app/padActions';
import { CourseResultView } from './components/CoursePanel';
import { recordCourse } from './courseRecords';
import { allowedPlacement, courseResult } from './engine/course';
import type { Course, CourseResult, StageScore } from './engine/course';
import { pressFocus, pressMarked } from './app/focusNav';
import { useOptionMenu } from './app/useOptionMenu';
import { OptionMenu } from './components/OptionMenu';
import type { OptionPanel } from './engine/gamepad';
import { useArenaMatch } from './app/useArenaMatch';
import { useBestRun } from './app/useBestRun';
import { usePlayback } from './app/usePlayback';
import { useOwnSetup } from './app/useOwnSetup';

/** 1080p の画面での、ハイスピードの目盛りの幅と、判定ラインから上端までの高さ */
const HS_LIST_W = 146;
const HS_LIST_UP = 423;
const TAB_NAMES: Record<ControlTab, string> = { generator: '譜面・16段階Lv', display: '判定・表示・詳細', sound: 'サウンド・校正', share: '保存・共有コード' };

/** 挑戦中の段位。own は、始める前に選んでいた配置 */
interface CourseRun {
  course: Course;
  charts: ChartData[];
  at: number;
  stages: StageScore[];
  own: PlacementOption;
}

/** リザルトが出てから、鍵盤での移動を受け付けるまでの時間。打ち終わりの連打で閉じてしまうのを防ぐ */
const RESULT_GUARD_MS = 1000;

export default function App() {
  const [view, setView] = useState<'home' | 'play'>('home');
  const [homeInitialTab, setHomeInitialTab] = useState<HomeTab>('hub');
  const [activeTab, setActiveTab] = useState<ControlTab>('display');
  const [menuOpen, setMenuOpen] = useState(false);
  /** コントローラーで、ホームの中の画面を1つ戻った回数 */
  const [homeBack, setHomeBack] = useState(0);
  const [menu] = useState(() => new SettingsMenu(setMenuOpen));
  /** E1（START）を押している間 */
  const startHeldStore = useLiveStore(() => false);
  const enterHeldRef = useRef(false);
  /** 挑戦中の段位と、終わった段位の結果 */
  const [courseRun, setCourseRun] = useState<CourseRun | null>(null);
  const [courseResultShown, setCourseResult] = useState<CourseResult | null>(null);
  /** 曲を途中で終わらせた直後の「STAGE FAILED」 */
  const [stageFailed, setStageFailed] = useState(false);
  /** 選曲から始めた BMS。null なら、下の設定から生成した譜面を流す */
  const [bmsChart, setBmsChart] = useState<ChartData | null>(null);
  const { genConfig, changeKeySettings, targetTags, selectedPresetId, setGenConfig, setTargetTags, setSelectedPresetId, pendingChangesRef, rerollChart, isGenerating, wantSlope, changeRensaraStyles, toggleTargetTag, changeSlope, handleSelectCnRange, handleSelectLevel, handleSelectPreset, toggleMixMode } = useGeneratorSettings({ setBmsChart, bmsChart });
  /** 選曲した画面。「選曲に戻る」で開く */
  const [pickedFrom, setPickedFrom] = useState<HomeTab>('bms');
  const [attempt, setAttempt] = useState<TournamentAttempt | null>(null);
  const [matchNotice, setMatchNotice] = useState<string | null>(null);
  const [settings, setSettings] = useState<PlaySettings>(() => loadPlaySettings());
  const runHistory = useRunHistory();
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const viewRef = useRef(view);
  viewRef.current = view;

  const [isPlaying, setIsPlaying] = useState(false);
  const measureStore = useLiveStore(() => 0);
  const setCurrentMeasure = measureStore.set;
  const [liveRate, setLiveRate] = useState(settings.playbackRate);
  const [infiniteTick, setInfiniteTick] = useState(0);

  const [loopSelectMode, setLoopSelectMode] = useState(false);
  const [loopStartMeasure, setLoopStartMeasure] = useState<number | null>(null);
  const [loopEndMeasure, setLoopEndMeasure] = useState<number | null>(null);

  const [showControllerModal, setShowControllerModal] = useState(false);
  const [showCalibrationModal, setShowCalibrationModal] = useState(false);
  /** リザルトを出した時刻。直後の打鍵で閉じてしまわないように使う */
  const resultShownAtRef = useRef(0);
  const [playResult, setPlayResult] = useState<PlayResultPayload | null>(null);
  /** 直前に保存した打鍵と、開いているリザルトの打鍵 */
  const lastRunRef = useRef<RunBundle | null>(null);
  const [resultRun, setResultRun] = useState<RunBundle | null>(null);
  const [replayBundle, setReplayBundle] = useState<RunBundle | null>(null);
  /** 履歴から開いた、保存済みの記録 */
  const [savedRun, setSavedRun] = useState<RunRecord | null>(null);
  const [savedTab, setSavedTab] = useState<ResultTab>('result');
  const { bumpDailyPress, dailyStore, continuousStore, setContinuousPlaySec } = usePracticeTime({ isPlaying, view });

  /** 直前のプレイのコマの乱れ */
  const [frameLog] = useState(() => new FrameLog());
  const [frameReports, setFrameReports] = useState(loadFrameReports);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HandclapEngine | null>(null);
  if (!audioRef.current) audioRef.current = new HandclapEngine();

  const { controllerRef, handleCaptureComplete, setConnectedGamepad, connectedGamepad, mapping, debugSnapshot, captureTarget, setCaptureTarget, setMapping } = useController({ showControllerModal });

  const calibrationTapRef = useRef<CalibrationTapHandler | null>(null);
  const arena = useArena();
  const { client: arenaClient, state: arenaState } = arena;
  /** 今の対戦。null なら対戦中ではない */
  const matchRef = useRef<LiveMatch | null>(null);
  /** 対戦中に画面が裏へ回っている間だけ、元のタブの題名を持つ */
  const titleRef = useRef<string | null>(null);
  const finishMatchRef = useRef<(bundle: RunBundle) => void>(() => {});
  const sessionRef = useRef<PlaySession | null>(null);
  if (!sessionRef.current) {
    sessionRef.current = new PlaySession(
      () => ({
        settings: settingsRef.current,
        rate: liveRateRef.current,
        gamepadId: controllerRef.current?.getDebugSnapshot().name ?? null,
        estimatedHz: frameMonitorRef.current.getStats().estimatedHz,
        appVersion: __APP_VERSION__,
      }),
      (bundle) => {
        lastRunRef.current = bundle;
        runHistory.record(bundle);
        finishMatchRef.current(bundle);
      }
    );
  }
  const session = sessionRef.current;
  const judgeStore = useLiveStore<JudgeLiveSnapshot>(() => session.judge.getSnapshot());
  const setLiveJudge = judgeStore.set;

  const generatedChart = useMemo(() => generateChart(genConfig), [genConfig]);
  const baseChart = bmsChart ?? generatedChart;
  /** 大会の挑戦中に、次の配置を引く。挑戦中でないか、並びが決まっている配置なら null */
  const drawPlacement = attempt !== null && attempt.target === bmsChart && RANDOM_PLACEMENTS.includes(settings.placement) ? attempt.draw : null;

  const { chart, placementProcessor, placement, placementSeed } = useMemo(() => {
    const built = buildPlayChart(baseChart, settings.placement, settings.placementSeed);
    return {
      chart: built.chart,
      placementProcessor: built.processor,
      placement: settings.placement,
      placementSeed: settings.placementSeed,
    };
  }, [baseChart, settings.placement, settings.placementSeed]);

  // 選んである難易度表の足りないものを読み、古い表を更新する。選ぶ前は何も読まない
  useEffect(startSeedingTables, []);
  useEffect(() => void loadStoredSongs(), []);
  useEffect(() => void loadEdits(), []);
  useEffect(() => void keepStorage(), []);

  const { judgeSkins, suddenMediaRef, liftMediaRef, judgeSkinsRef, suddenMedia, liftMedia, mediaError, handleUploadCoverMedia, handleClearCoverMedia, handleUploadJudgeSkin, handleClearJudgeSkin, customKeyFileName, handleImportAudio, handleDeleteCustomAudio, customScratchFileName, audioError } = useSkins({ audioRef, setSettings });

  const { isResizing, fit, handleResizeStart, resetLane } = useLaneResize({ settings, setSettings, locked: isPlaying });
  /** 1P は左から、2P は右から測る */
  const [laneSide, freeSide] = settings.side === '2P' ? (['right', 'left'] as const) : (['left', 'right'] as const);
  useWarmUp({ settings, settingsRef, judgeSkins, audioRef });

  const bmsSoundStatus = useLiveStore(() => '');
  const bmsSoundPendingRef = useRef(false);
  useEffect(() => {
    // リプレイの音と、曲の余韻が重ならないようにする
    if (replayBundle && !audioRef.current?.isPlaying()) audioRef.current?.pause();
  }, [replayBundle]);
  useBmsSound(audioRef, soundOf(bmsChart?.source), settings, bmsSoundStatus, bmsSoundPendingRef);

  useEffect(() => {
    session.setGaugeType(settings.gaugeType, audioRef.current?.getCurrentTimeMs() ?? 0);
    setLiveJudge(session.judge.getSnapshot());
  }, [session, settings.gaugeType, setLiveJudge]);

  useEffect(() => {
    session.setJudgeTiming(settings.judgeTiming);
    setLiveJudge(session.judge.getSnapshot());
  }, [session, settings.judgeTiming, setLiveJudge]);

  useEffect(() => {
    session.setGaugeShift(settings.gaugeShift);
    setLiveJudge(session.judge.getSnapshot());
  }, [session, settings.gaugeShift, setLiveJudge]);

  useSoundSettings({ audioRef, settings });

  const chartRef = useRef(chart);
  chartRef.current = chart;
  const processorRef = useRef<PlacementProcessor>(placementProcessor);
  processorRef.current = placementProcessor;
  const [keyboardMapping, setKeyboardMapping] = useState(loadKeyboard);
  const keyboardMappingRef = useRef(keyboardMapping);
  keyboardMappingRef.current = keyboardMapping;
  useEffect(() => {
    const { keys, scratch } = keyboardMapping.sides[settings.side];
    const resting = connectedGamepad !== null && !keyboardMapping.always;
    input.setLanes({
      codes: resting ? [] : [...keys.map((code, i) => [code, i + 1] as const), ...scratch.map((code) => [code, 0] as const)],
      buttons: mapping.keys.map((button, i) => [button, i + 1] as const).filter(([button]) => button >= 0),
      axis: mapping.scratchAxis >= 0 ? mapping.scratchAxis : null,
      muteButtons: [mapping.e1, mapping.e2, mapping.e4].filter((button) => button >= 0),
    });
  }, [keyboardMapping, settings.side, connectedGamepad, mapping]);
  const updateKeyboard = useCallback((next: KeyboardMapping) => {
    setKeyboardMapping(next);
    saveKeyboard(next);
  }, []);
  const showControllerModalRef = useRef(showControllerModal);
  showControllerModalRef.current = showControllerModal;
  const showCalibrationModalRef = useRef(showCalibrationModal);
  showCalibrationModalRef.current = showCalibrationModal;
  /** 譜面の上に、リザルトやリプレイを開いている */
  const overlayOpen = playResult !== null || replayBundle !== null || savedRun !== null || courseResultShown !== null;
  const overlayRef = useRef(overlayOpen);
  overlayRef.current = overlayOpen;
  const loopRangeRef = useRef<{ start: number | null; end: number | null }>({
    start: loopStartMeasure,
    end: loopEndMeasure,
  });
  const loopSourceRef = useRef('');
  loopRangeRef.current = { start: loopStartMeasure, end: loopEndMeasure };

  const liveRateRef = useRef(liveRate);
  const lastStepUpBlockRef = useRef(0);

  const { frameMonitorRef, clockMapRef, diagnosticsStore, toJudgeMs, getAudibleChartMs } = usePlayClock({ audioRef, settingsRef });

  useEffect(() => {
    liveRateRef.current = settings.playbackRate;
    setLiveRate(settings.playbackRate);
    audioRef.current?.setPlaybackRate(settings.playbackRate);
    session.setRate(settings.playbackRate, audioRef.current?.getCurrentTimeMs() ?? 0);
    lastStepUpBlockRef.current = 0;
  }, [session, settings.playbackRate]);

  const { takeStartGreen, liveHiSpeedRef, setLiveHiSpeed, liveBpmRef, setLiveBpm, setLiveGreen, updateWhiteCover, adjustHiSpeedByStep, toggleFhsMode, resetHiSpeed, playedGreenRef, liveHiSpeed, bpmStore, greenStore, setFhsMode, handleTargetGreenChange } = useHiSpeed({ settings, settingsRef, setSettings, chartRef, liveRateRef, audioRef });

  useEffect(() => {
    audioRef.current?.reset();
    audioRef.current?.setChartTiming(chart.bpmTimeline);
    session.loadChart(chart, placement, placementSeed, settingsRef.current.gaugeType);
    setLiveJudge(session.judge.getSnapshot());
    setIsPlaying(false);
    setCurrentMeasure(0);
    setInfiniteTick(0);
    // 分解・変形や配置を変えただけなら、小節の並びは同じなので、選んだ区間を残す
    const source = JSON.stringify({ ...chart.config, arrange: undefined, md5: chart.source?.md5 });
    if (loopSourceRef.current !== source) {
      loopSourceRef.current = source;
      setLoopStartMeasure(null);
      setLoopEndMeasure(null);
    }
    lastStepUpBlockRef.current = 0;

    const rate = settingsRef.current.playbackRate;
    liveRateRef.current = rate;
    setLiveRate(rate);

    const effW = computeEffectiveWhite(settingsRef.current);
    const initialHs = startHiSpeed(chart, rate, takeStartGreen(), effW);
    liveHiSpeedRef.current = initialHs;
    setLiveHiSpeed(initialHs);

    const startEffBpm = Math.max(
      1,
      Math.round((chart.bpmTimeline[0]?.bpm ?? chart.referenceBpm) * rate)
    );
    liveBpmRef.current = startEffBpm;
    setLiveBpm(startEffBpm);
    setLiveGreen(computeGreenFromHiSpeed(startEffBpm, initialHs, effW));
  }, [session, chart, placement, placementSeed, takeStartGreen, setLiveJudge, setCurrentMeasure, setLiveBpm, setLiveGreen, liveHiSpeedRef, liveBpmRef, setLiveHiSpeed]);

  /** stopped は、曲の途中で終わらせたとき。記録は中断のまま、画面には FAILED と出す */
  const openResultModal = (outcome: RunOutcome, stopped = false) => {
    const curChart = chartRef.current;
    if (courseRun) {
      const s = session.judge.getSnapshot();
      const notes = curChart.notes.reduce((n, x) => n + (x.type === 1 ? 2 : 1), 0);
      setCourseRun({ ...courseRun, stages: [...courseRun.stages, {
        title: curChart.source?.title ?? '', exScore: s.exScore, maxEx: notes * 2,
        bp: s.counts.BAD + s.counts.POOR + (notes - s.judgedCount), gauge: s.gauge, maxCombo: session.judge.linked.longest, passed: outcome === 'full' && !s.gaugeDead,
      }] });
    }
    const { estimatedHz, isLowRefreshWarning } = frameMonitorRef.current.getStats();
    setResultRun(lastRunRef.current);
    setPlayResult(
      buildPlayResult({
        outcome,
        stopped,
        chart: curChart,
        placement: settingsRef.current.placement,
        placementSeed: settingsRef.current.placementSeed,
        playbackRate: liveRateRef.current,
        records: session.judge.getRecords(),
        snapshot: session.judge.getSnapshot(),
        gaugeHistory: session.judge.getGaugeHistory(),
        refresh: { estimatedHz, isLowRefreshWarning },
        best: bestRunRef.current,
      })
    );
  };

  const switchSide = () => {
    setSettings((s) => ({ ...s, side: s.side === '1P' ? '2P' : '1P' }));
    // 皿の左右が入れ替わるので、「皿に近い側」が近いままになるように選び直す
    const flipped = { left: 'right', right: 'left' } as const;
    const { scratchKeys } = genConfig;
    if (scratchKeys === 'left' || scratchKeys === 'right') {
      changeKeySettings({ scratchKeys: flipped[scratchKeys], scratchOverlap: genConfig.scratchOverlap });
    }
  };

  const { giveBackSetup, borrowSetup, borrowed } = useOwnSetup({ isPlaying, playedGreenRef, settings, genConfig, bmsChart, targetTags, selectedPresetId, setSettings, setGenConfig, setBmsChart, setTargetTags, setSelectedPresetId, setAttempt });

  const retireMatch = () => {
    if (!matchRef.current) return;
    matchRef.current = null;
    giveBackSetup();
    arenaClient.send({ type: 'retire' });
  };

  const { pausable, endSong, pausePlayback, startPlayback, cancelStartRef, togglePlay, holdCountdown, endStartPause, startPoint, startPauseRef, cancelWaitingStart, isPreparing, isPausing } = usePlayback({ retireMatch, audioRef, session, setIsPlaying, menu, matchRef, chartRef, pendingChangesRef, bmsSoundPendingRef, loopRangeRef, setLiveJudge, settingsRef, liveRateRef, clockMapRef, lastRunRef, frameLog });

  // 開始の合図が届いたら、部屋の譜面と設定に切り替える。実際に始めるのは、譜面ができてから
  const { room, myId } = arenaState;
  const { startAt } = useArenaMatch({ matchRef, retireMatch, arenaClient, room, myId, pausePlayback, borrowSetup, setAttempt, setMatchNotice, setPlayResult, setShowCalibrationModal, setLoopStartMeasure, setLoopEndMeasure, setTargetTags, setSelectedPresetId, setGenConfig, setBmsChart, setSettings, setView, session, chart, startPlayback, finishMatchRef });

  const { bestRunRef, bestRun, bestOfSong } = useBestRun({ runHistory, settings, baseChart });

  /** 配置を引き直したあと、新しい譜面ができたらすぐに始める */
  const quickStartRef = useRef(false);
  /** 譜面創作モードから、途中の小節を試すときの時刻 */
  const testFromRef = useRef(0);
  const retrySame = () => {
    if (drawPlacement) return retryShuffled();
    setPlayResult(null);
    handleReset();
    // 始まる前の空白から
    togglePlay();
  };
  const retryShuffled = () => {
    setPlayResult(null);
    quickStartRef.current = true;
    const placementSeed = drawPlacement?.() ?? randomSeed();
    setSettings((s) => ({ ...s, placementSeed }));
  };
  useEffect(() => {
    if (!quickStartRef.current) return;
    quickStartRef.current = false;
    if (testFromRef.current > 0) {
      audioRef.current?.seek(testFromRef.current, chart.notes);
      session.restart('seek', testFromRef.current);
      testFromRef.current = 0;
    }
    actionsRef.current.togglePlay();
  }, [chart]);

  // 再生が止まるたびに、その回のコマの乱れをまとめる
  useEffect(() => {
    if (!isPlaying) return;
    const played = chartRef.current;
    return () => {
      const report = frameLog.report();
      if (report) setFrameReports(saveFrameReport(report, played));
    };
  }, [isPlaying, frameLog]);

  /** 曲を途中で終わらせる（E1＋E2 の長押し、ゲージが0になったとき）。判定を切っているときは、曲が終わったときと同じく先頭へ戻るだけ */
  const stopSong = () => {
    const { isFailed } = session;
    const outcome = endSong();
    if (!outcome) return;
    if (settingsRef.current.judgeEnabled) {
      const stopped = outcome === 'interrupted';
      openResultModal(outcome, stopped);
      // 最後のノーツでゲージが0になったときも、STAGE FAILED を出す
      setStageFailed(stopped || isFailed);
    }
    resetHiSpeed();
  };
  /** 窓を切り替えたら、曲を終わらせる。一時停止の代わりにさせない（AID-008） */
  const leaveWindow = () => {
    if (audioRef.current?.isPlaying()) stopSong();
    else pausePlayback();
  };
  useEffect(() => {
    if (!stageFailed) return;
    const timer = window.setTimeout(() => setStageFailed(false), stageFailedMs(settingsRef.current));
    return () => window.clearTimeout(timer);
  }, [stageFailed]);
  const stageShown = stageFailed && playResult !== null && replayBundle === null;
  const stageShownRef = useRef(stageShown);
  stageShownRef.current = stageShown;
  const quickRetry = (kind: Retry) => {
    // 段位は、やり直しができない（beatoraja と同じ）
    if (courseRun) return nextStage();
    setStageFailed(false);
    if (kind === 'shuffled' && RANDOM_PLACEMENTS.includes(settings.placement)) retryShuffled();
    else retrySame();
  };

  const [resultRetry] = useState(() => new ResultRetry());
  useEffect(() => {
    if (playResult && !stageFailed) resultShownAtRef.current = performance.now();
    return () => resultRetry.cancel();
  }, [playResult, stageFailed, replayBundle, resultRetry]);
  /** リザルトから、難しさや譜面を選ぶ画面へ戻る。生成した譜面なら、設定を開いたプレイ画面 */
  const chooseAgain = () => {
    if (bmsChart && !room && !attempt) return handleLeaveToHome(pickedFrom);
    closeResult();
    setActiveTab('generator');
    menu.set(true);
  };
  /** リザルトを閉じて、始める前の画面に戻る */
  const backToReady = () => {
    closeResult();
    handleReset();
  };
  /** BMS は選曲の同じ位置へ、生成した譜面は始める前の画面へ */
  const leaveResult = () => (bmsChart && !room && !attempt ? handleLeaveToHome(pickedFrom) : backToReady());
  /** リザルトで鍵盤が押されたとき。皿で選んだボタンがあれば、それを押す。5鍵と7鍵は、押し続けるとやり直し。打ち終わりの連打では動かさない */
  const pressResult = (lane: number) => {
    if (lane === 0 || stageFailed) return;
    if (replayBundle || savedRun) return pressFocus(lane, leaveOverlay);
    if (courseResultShown) return setCourseResult(null);
    if (!playResult || performance.now() - resultShownAtRef.current < RESULT_GUARD_MS) return;
    if (courseRun) nextStage();
    else if (isRetryLane(lane)) resultRetry.press(lane, (kind) => actionsRef.current.quickRetry(kind));
    else if (lane % 2 === 0) chooseAgain();
    else if (!pressMarked()) leaveResult();
  };
  const releaseResult = (lane: number) => {
    if (resultRetry.release(lane)) leaveResult();
  };
  /** 始める前のプレイ画面で鍵盤が押されたとき。白鍵で始め、2鍵で選ぶ画面へ戻り、4鍵で詳しい設定を開き、6鍵で譜面を引き直す。途中で止めているときは何もしない */
  const pressReady = (lane: number) => {
    const engine = audioRef.current;
    if (!engine || engine.isPlaying() || cancelStartRef.current || matchRef.current || lane === 0) return;
    const at = engine.getCurrentTimeMs();
    if (at > 0 && at < chart.totalDurationMs) return;
    if (lane % 2 === 1) togglePlay();
    else if (lane === 4) menu.set(true);
    else if (lane === 6 && !bmsChart) rerollChart();
    else if (lane === 2 && !room && !attempt) handleLeaveToHome(bmsChart ? pickedFrom : 'hub');
  };

  /** 大会は続けて挑戦するので、戻すのは画面を離れるとき */
  const closeResult = () => {
    setPlayResult(null);
    if (!attempt && room) giveBackSetup();
  };

  /** いちばん手前に開いているものから、1つ戻る */
  const leaveOverlay = () => {
    if (replayBundle) return setReplayBundle(null);
    if (savedRun) return setSavedRun(null);
    if (courseResultShown) return setCourseResult(null);
    pressResult(2);
  };

  const menuTabs = (Object.keys(TAB_NAMES) as ControlTab[]).filter((t) => !bmsChart || (t !== 'generator' && t !== 'share'));
  const shownTab = menuTabs.includes(activeTab) ? activeTab : menuTabs[0];
  const inArenaMatch = arena.state.room?.phase === 'playing';
  const placementLocked = drawPlacement !== null || inArenaMatch;
  const option = useOptionMenu({
    settings, setSettings, setFhsMode, switchSide,
    onGreen: handleTargetGreenChange,
    locked: { placement: placementLocked || courseRun !== null, gauge: inArenaMatch || courseRun !== null || (borrowed && attempt !== null), shift: courseRun !== null || (borrowed && isMatchShift(settings.gaugeShift)) },
  });
  /** コントローラーとキーボードの、どちらかが出していれば出す */
  const heldPanels = useRef({ pad: 0, keys: 0 });
  const holdOption = (from: 'pad' | 'keys', panel: OptionPanel) => {
    heldPanels.current[from] = panel;
    option.hold((heldPanels.current.pad | heldPanels.current.keys) as OptionPanel);
  };
  /** 今の画面を1つ戻る */
  const back = () => {
    if (showControllerModal) return setShowControllerModal(false);
    if (overlayRef.current) return leaveOverlay();
    if (menu.visible) return menu.set(false);
    if (view === 'play') return handleLeaveToHome(bmsChart ? pickedFrom : 'hub');
    setHomeBack((n) => n + 1);
  };

  const fixedSpeed = courseRun?.course.constraints.includes('no_speed') ?? false;
  const actions: PlayActions = {
    togglePlay,
    stopSong,
    quickRetry,
    // ハイスピード変更なしの段位では、動かさない
    toggleFhsMode: fixedSpeed ? () => undefined : toggleFhsMode,
    updateWhiteCover,
    adjustHiSpeedByStep: fixedSpeed ? () => undefined : adjustHiSpeedByStep,
    handleCaptureComplete,
    openResultModal,
    bumpDailyPress,
    pausePlayback,
    leaveWindow,
    rerollChart,
    leaveOverlay,
    pressResult,
    releaseResult,
    pressReady,
    holdOption,
    pressOption: option.press,
    turnOption: option.turn,
    leaveReady: () => handleLeaveToHome(bmsChart ? pickedFrom : 'hub'),
    back,
    resetHiSpeed,
    holdCountdown,
    endStartPause,
    startPoint,
  };
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  useEffect(() => onClosing(() => actionsRef.current.pausePlayback()), []);
  // 音の出力先が変わるときは、時計が途切れる
  useEffect(() => soundDevice()?.onInterrupt(() => actionsRef.current.pausePlayback()), []);

  const pad: PadContext = { viewRef, overlayRef, showCalibrationModalRef, showControllerModalRef, settingsRef, actionsRef, menu, session, toJudgeMs, getAudibleChartMs, calibrationTapRef, setConnectedGamepad, matchRef, cancelStartRef };
  usePlayLoop({ pad, audioRef, controllerRef, frameMonitorRef, clockMapRef, diagnosticsStore, canvasRef, chartRef, loopRangeRef, liveRateRef, frameLog, setLiveJudge, setIsPlaying, startPauseRef, pendingChangesRef, bmsSoundPendingRef, liveHiSpeedRef, suddenMediaRef, liftMediaRef, judgeSkinsRef, liveBpmRef, playedGreenRef, processorRef, setInfiniteTick, lastStepUpBlockRef, setLiveRate, setCurrentMeasure, setLiveBpm, setLiveGreen, enterHeldRef, setStartHeld: startHeldStore.set, stageShownRef });

  usePlayKeys({ audioRef, controllerRef, showCalibrationModalRef, showControllerModalRef, overlayRef, actionsRef, viewRef, session, toJudgeMs, getAudibleChartMs, settingsRef, matchRef, frameLog, titleRef, setMatchNotice, keyboardMappingRef, menu, enterHeldRef, setSettings });

  const handleReset = () => {
    retireMatch();
    cancelWaitingStart();
    // 大会では、始めた後にやり直すと次の配置になる
    if (drawPlacement && session.judge.getSnapshot().judgedCount > 0) {
      const placementSeed = drawPlacement();
      setSettings((s) => ({ ...s, placementSeed }));
    }
    audioRef.current?.reset();
    session.restart('start', 0);
    setLiveJudge(session.judge.getSnapshot());
    setIsPlaying(false);
    setCurrentMeasure(0);
    lastStepUpBlockRef.current = 0;
    const baseRate = settingsRef.current.playbackRate;
    liveRateRef.current = baseRate;
    setLiveRate(baseRate);
    audioRef.current?.setPlaybackRate(baseRate);
    resetHiSpeed();
  };

  const handleLeaveToHome = (targetTab: HomeTab = 'hub') => {
    pausePlayback();
    endCourse();
    giveBackSetup();
    setPlayResult(null);
    menu.set(false);
    setHomeInitialTab(targetTab);
    setView('home');
  };

  /** ホームからプレイ画面へ。譜面を選んでいなければ、まず譜面の設定を出す */
  const openTraining = () => {
    setView('play');
    if (bmsChart) return;
    setActiveTab('generator');
    menu.set(true);
  };

  const handleLaunchSpec = (spec: CountermeasureLaunchSpec) => {
    setSelectedPresetId(spec.presetId ?? '');
    setTargetTags(spec.targetTags ?? []);
    setGenConfig(spec.targetTags ? spec.config : { ...spec.config, seed: randomSeed() });
    setSettings((s) => ({
      ...s,
      placement: spec.placement,
      placementSeed: RANDOM_PLACEMENTS.includes(spec.placement)
        ? randomSeed()
        : s.placementSeed,
      playbackRate: spec.playbackRate,
    }));
    setView('play');
  };

  const handlePlayBms = (next: ChartData, from: HomeTab = 'bms') => {
    setPickedFrom(from);
    pausePlayback();
    setPlayResult(null);
    // 選んだら、そのまま始まる。大会は、ルールを確かめてから始める
    quickStartRef.current = from !== 'tournament';
    setBmsChart(next);
    setView('play');
  };

  /** 段位を始める。1曲目の譜面ができたら、そのまま始まる */
  const startStage = (next: CourseRun, gauge: number, combo: number) => {
    setCourseRun(next);
    session.setCourse({ name: next.course.name, stage: next.at, stages: next.charts.length, gauge, combo, constraints: next.course.constraints });
    setSettings((s) => {
      const placement = allowedPlacement(next.course, s.placement);
      return { ...s, placement, placementSeed: RANDOM_PLACEMENTS.includes(placement) ? randomSeed() : s.placementSeed };
    });
    setPlayResult(null);
    quickStartRef.current = true;
    // 同じ曲が2度入っているコースでも、譜面を変えたことにする
    setBmsChart({ ...next.charts[next.at] });
    setView('play');
  };
  const handleCourse = (course: Course, charts: ChartData[], from: HomeTab) => {
    setPickedFrom(from);
    pausePlayback();
    setCourseResult(null);
    startStage({ course, charts, at: 0, stages: [], own: settings.placement }, 100, 0);
  };
  const endCourse = () => {
    if (!courseRun) return;
    setSettings((s) => ({ ...s, placement: courseRun.own }));
    session.setCourse(null);
    setCourseRun(null);
  };
  /** 1曲が終わった後。残っていれば次の曲へ、終わりか不合格なら、コースの結果を出す */
  const nextStage = () => {
    if (!courseRun) return;
    const last = courseRun.stages.at(-1);
    if (last?.passed && courseRun.at + 1 < courseRun.charts.length) return startStage({ ...courseRun, at: courseRun.at + 1 }, last.gauge, session.judge.linked.combo);
    const rest = courseRun.charts.slice(courseRun.stages.length).reduce((n, c) => n + c.notes.reduce((m, note) => m + (note.type === 1 ? 4 : 2), 0), 0);
    const result = courseResult(courseRun.course, courseRun.stages, rest, Date.now());
    recordCourse(courseRun.course, result);
    setCourseResult(result);
    endCourse();
    handleLeaveToHome(pickedFrom);
  };

  const handleOpenCalibration = () => {
    pausePlayback();
    setShowCalibrationModal(true);
  };

  const handleLoadSavedChart = (item: SavedChartItem) => {
    setGenConfig(item.config);
    setTargetTags([]);
    setSelectedPresetId('');
    if (
      item.placement !== undefined ||
      item.placementSeed !== undefined ||
      item.playbackRate !== undefined
    ) {
      setSettings((s) => ({
        ...s,
        placement: item.placement ?? s.placement,
        placementSeed: item.placementSeed ?? s.placementSeed,
        playbackRate: item.playbackRate ?? s.playbackRate,
      }));
    }
    setView('play');
  };

  const handleLoadSharedChart = (decoded: DecodedShareResult) => {
    if (decoded.generatorVersion !== GENERATOR_VERSION) {
      window.alert('このコードは前の版で作られたものです。設定は引き継ぎますが、元とは別の譜面になります。');
    }
    setGenConfig(decoded.config);
    setTargetTags([]);
    setSelectedPresetId('');
    if (
      decoded.placement !== undefined ||
      decoded.placementSeed !== undefined ||
      decoded.playbackRate !== undefined
    ) {
      setSettings((s) => ({
        ...s,
        placement: decoded.placement ?? s.placement,
        placementSeed: decoded.placementSeed ?? s.placementSeed,
        playbackRate: decoded.playbackRate ?? s.playbackRate,
      }));
    }
    setView('play');
  };

  const handleBarClick = (measureNumberOneBased: number) => {
    if (loopSelectMode) {
      if (loopStartMeasure === null || (loopStartMeasure !== null && loopEndMeasure !== null)) {
        setLoopStartMeasure(measureNumberOneBased);
        setLoopEndMeasure(null);
      } else {
        setLoopStartMeasure(Math.min(loopStartMeasure, measureNumberOneBased));
        setLoopEndMeasure(Math.max(loopStartMeasure, measureNumberOneBased));
      }
      return;
    }
    const targetMs = beatToTimeMs(
      chart.bpmTimeline,
      chart.leadInBeats + (measureNumberOneBased - 1) * 4
    );
    audioRef.current?.seek(targetMs, chart.notes);
    session.restart('seek', targetMs);
    if (audioRef.current?.isPlaying()) session.resume(targetMs);
    setLiveJudge(session.judge.getSnapshot());
    setCurrentMeasure(measureNumberOneBased);
  };

  void infiniteTick;
  const displayedStats = chart.config.infinite
    ? chart.measureStats.slice(Math.max(0, chart.measureStats.length - 64))
    : chart.measureStats;
  const actualDensity = useMemo(
    () =>
      computeActualDensityStats(
        chart.notes,
        chart.bpmTimeline,
        chart.leadInBeats,
        chart.totalMeasures,
        liveRate
      ),
    [chart, liveRate, infiniteTick]
  );

  // 実際に流れる譜面（配置・倍率・無限モードの追記を反映）の特徴
  const traits = useMemo(() => analyzeGenerated(chart, liveRate), [chart, liveRate, infiniteTick]);
  const { savedCharts, setSavedCharts, saveTitle, setSaveTitle, saveComment, setSaveComment, handleSaveCurrentChart, handleCopyShareCode, shareFeedback, generatedShareCode } = useShareCode({ genConfig, traits, settings });

  const scratchStats = useMemo(
    () => measureScratchKeys(chart.notes, scratchKeyGroup(chart.config)),
    [chart, infiniteTick]
  );

  const effectiveWhite = computeEffectiveWhite(settings);
  const currentLevelMeta = getLevelMeta(genConfig.level);
  const currentBand = configBandLabel(genConfig);
  /** 再生中で、一時停止を使えないモード */
  const noPause = isPlaying && !pausable();
  const hsScale = fit.canvas.height * fit.lane.px;
  const speedGreens = greenRange(chart, liveRate, liveHiSpeed, effectiveWhite);
  const isTheaterActive = settings.theaterMode || (settings.theaterAutoOnPlay && isPlaying);
  const activePlacementInfo = PLACEMENT_OPTIONS.find((p) => p.id === settings.placement);

  const measureText = (
    <Live store={measureStore}>
      {(measure) => `${measure} / ${chart.config.infinite ? '∞' : chart.totalMeasures}`}
    </Live>
  );
  return (
    <div
      className={`app-shell ${isResizing ? 'resizing' : ''} ${view === 'play' ? `playing ${fit.tall ? 'tall' : ''} ${fit.show.info ? '' : 'narrow'} ${fit.show.graph || fit.tall ? '' : 'short'} ${settings.side === '2P' ? 'side-2p' : ''}` : ''}`}
      style={view === 'play' ? (fit.tall
        ? { paddingTop: fit.canvas.top + fit.canvas.height }
        : { [`padding-${laneSide}`]: fit.canvas.left + fit.canvas.width, [`padding-${freeSide}`]: fit.side }) : undefined}
    >
      <header className="topbar">
        <div className="topbar-title">
          {view === 'play' && (
            <button className="btn btn-sm" onClick={() => handleLeaveToHome('hub')}>
              ← ホーム
            </button>
          )}
          <span>{view === 'play' && fit.tall ? (chart.source?.title ?? currentLevelMeta.shortLabel) : APP_NAME}</span>
        </div>
        <div className="topbar-actions">
          {view === 'play' ? (
            <>
              <button
                className="btn extra"
                onClick={() => handleLeaveToHome('analytics')}
              >
                系統別分析
              </button>
              <button className={`btn ${menuOpen ? 'btn-primary' : ''}`} aria-expanded={menuOpen} onClick={() => menu.set(!menuOpen)}>
                詳しい設定
              </button>
              <button
                className={`btn extra ${isTheaterActive ? 'btn-primary' : ''}`}
                onClick={() => setSettings((s) => ({ ...s, theaterMode: !s.theaterMode }))}
              >
                {isTheaterActive ? '集中モード解除' : '集中モード'}
              </button>
              <button
                className="btn extra"
                onClick={switchSide}
              >
                サイド: {settings.side}
              </button>
              <button className="btn extra" disabled={noPause} onClick={handleOpenCalibration}>
                オフセット校正
              </button>
              <button className="btn extra" onClick={() => setShowControllerModal(true)}>
                フェニワン設定
              </button>
              {settings.judgeEnabled && !noPause && (
                <Live store={judgeStore} pick={(j) => j.judgedCount > 0}>
                  {(hasResult) => hasResult && (
                <button
                  className="btn"
                  onClick={() => {
                    pausePlayback();
                    openResultModal('interrupted');
                  }}
                >
                  リザルト表示
                </button>
                  )}
                </Live>
              )}
              <button className="btn btn-primary" disabled={noPause && matchRef.current !== null} onClick={noPause ? stopSong : togglePlay}>
                {noPause ? (matchRef.current ? '対戦中' : '曲を終わらせる (E1+E2 長押し)') : isPreparing ? '準備中…' : isPausing ? '開始を取りやめる (E3 / Space)' : isPlaying ? '一時停止 (Space)' : '再生スタート (E3 / Space)'}
              </button>
              <button className="btn btn-danger" onClick={handleReset}>
                先頭へ戻す
              </button>
            </>
          ) : (
            <button className="btn btn-primary" onClick={openTraining}>
              トレーニング画面へ →
            </button>
          )}
        </div>
      </header>

      {view === 'home' ? (
        <HomeView
          initialTab={homeInitialTab}
          back={homeBack}
          settings={settings}
          currentLevel={genConfig.level}
          savedCharts={savedCharts}
          runHistory={runHistory}
          onOpenRun={setSavedRun}
          onPlayBms={handlePlayBms}
          onCourse={handleCourse}
          onTestChart={(next, startMs) => {
            testFromRef.current = startMs;
            handlePlayBms(next, 'editor');
          }}
          connectedGamepad={connectedGamepad}
          suddenMedia={suddenMedia}
          liftMedia={liftMedia}
          judgeSkins={judgeSkins}
          mediaError={mediaError}
          arena={arena}
          arenaSpec={{ source: { kind: 'generated', config: genConfig }, judgeTiming: settings.judgeTiming }}
          onStartTraining={openTraining}
          onLaunchSpec={handleLaunchSpec}
          onLoadSavedChart={handleLoadSavedChart}
          onLoadSharedChart={handleLoadSharedChart}
          onDeleteSavedChart={(id) =>
            setSavedCharts((prev) => prev.filter((item) => item.id !== id))
          }
          onUpdateSettings={(updater) => setSettings(updater)}
          onTournamentAttempt={setAttempt}
          onBorrowSetup={borrowSetup}
          onOpenControllerModal={() => setShowControllerModal(true)}
          onUploadCoverMedia={(slot, file) => void handleUploadCoverMedia(slot, file)}
          onClearCoverMedia={(slot) => void handleClearCoverMedia(slot)}
          onUploadJudgeSkin={(kind, file) => void handleUploadJudgeSkin(kind, file)}
          onClearJudgeSkin={(kind) => void handleClearJudgeSkin(kind)}
        />
      ) : (
        <main
          className={`workspace ${settings.side === '2P' ? 'side-2p' : ''} ${
            isTheaterActive ? 'theater' : ''
          }`}
        >
          <ArenaStandings arena={arena} notice={matchNotice} onRetire={pausePlayback} onReturn={() => handleLeaveToHome('arena')} />
          <section className="play-section">
            <PlayHud
              show={fit.show}
              bpmStore={bpmStore}
              liveRate={liveRate}
              settings={settings}
              activePlacementInfo={activePlacementInfo}
              greenStore={greenStore}
              speedGreens={speedGreens}
              effectiveWhite={effectiveWhite}
              liveHiSpeed={liveHiSpeed}
              judgeStore={judgeStore}
              chart={chart}
              currentLevelMeta={currentLevelMeta}
              currentBand={currentBand}
              traits={traits}
              measureText={measureText}
              actualDensity={actualDensity}
              loopStartMeasure={loopStartMeasure}
              loopEndMeasure={loopEndMeasure}
            />

            <div className="canvas-frame" style={{ [laneSide]: fit.canvas.left, top: fit.canvas.top, width: fit.canvas.width, height: fit.canvas.height }}>
              <canvas ref={canvasRef} className="playfield-canvas" />
              {(isGenerating || isPreparing) && (
                <div className="chart-busy" role="status">{isGenerating ? '譜面を生成中…' : '準備中…'}</div>
              )}
            </div>
            <Live store={startHeldStore}>
              {(held) => held && (
                <HiSpeedList
                  hiSpeed={liveHiSpeed}
                  numbers={settings.numbersAlways || numbersOnCover(settings, fit.canvas.height * fit.lane.bottom) ? null : { white: effectiveWhite, greenStore, range: speedGreens }}
                  side={laneSide}
                  offset={fit.canvas.left + fit.canvas.width - (fit.tall ? HS_LIST_W * hsScale : 0)}
                  top={fit.canvas.top + (fit.canvas.height * fit.lane.bottom) - HS_LIST_UP * hsScale}
                  scale={hsScale}
                />
              )}
            </Live>
            {settings.judgeEnabled && !fit.tall && (
              <div className="gauge-below" style={{ [laneSide]: fit.canvas.left + fit.canvas.width * fit.lane.outer, top: fit.canvas.height, width: fit.canvas.width * (1 - fit.lane.outer - fit.lane.inner) }}>
                <GaugeBox judgeStore={judgeStore} />
              </div>
            )}
            {settings.judgeEnabled && fit.tall && <div className="hud-box gauge-tall"><GaugeBox judgeStore={judgeStore} /></div>}
            {settings.judgeEnabled && settings.scoreGraphEnabled && fit.show.graph && !chart.config.infinite && (
              <ScorePace store={judgeStore} best={bestRun} target={settings.scoreTarget} nowMs={() => audioRef.current?.getCurrentTimeMs() ?? 0} />
            )}

            {!fit.tall && !isPlaying && (
              <div
                className={`resize-handle ${isResizing ? 'active' : ''}`}
                style={{ [laneSide]: fit.canvas.left + fit.canvas.width - 5 }}
                title="左右にドラッグしてレーンの幅を調整（ダブルクリックで、本家の幅に戻す）"
                onPointerDown={handleResizeStart}
                onDoubleClick={resetLane}
              />
            )}
          </section>

          {/* 右パネルと同じ場所に出す。レーンの上に挿入するとレーンが動いてしまう */}
          {isTheaterActive && (
            <TheaterStrip
              chart={chart}
              currentLevelMeta={currentLevelMeta}
              currentBand={currentBand}
              traits={traits}
              measureText={measureText}
              loopStartMeasure={loopStartMeasure}
              loopEndMeasure={loopEndMeasure}
              settings={settings}
              judgeStore={judgeStore}
              measureStore={measureStore}
            />
          )}
          {settings.bestLaneEnabled && !fit.tall && startAt === null && <BestLane record={bestOfSong} settings={settings} nowMs={() => audioRef.current?.getCurrentTimeMs() ?? 0} />}
          {!fit.tall && <OpponentLane arena={arena} settings={settings} nowMs={() => audioRef.current?.getCurrentTimeMs() ?? 0} />}
          <section className="control-section">
            <MeasurePanel
              actualDensity={actualDensity}
              liveRate={liveRate}
              displayedStats={displayedStats}
              bpm={genConfig.bpm}
              loopStartMeasure={loopStartMeasure}
              loopEndMeasure={loopEndMeasure}
              measureStore={measureStore}
              handleBarClick={handleBarClick}
              loopSelectMode={loopSelectMode}
              setLoopSelectMode={setLoopSelectMode}
              setLoopStartMeasure={setLoopStartMeasure}
              setLoopEndMeasure={setLoopEndMeasure}
            />

            {bmsChart?.source && (
              <div className="panel-sub">
                <strong>{bmsChart.source.title}</strong>　{bmsChart.source.artist}
              </div>
            )}
            {isPausing && <p className="panel-sub ready-hint"><strong>まもなく始まります。</strong><span className="kbd">START</span> を押している間は待ちます。押しながら、鍵盤でハイスピード、皿でカバーを変えられます</p>}
            {!isPlaying && !isPausing && (
              <p className="panel-sub ready-hint">
                <span className="kbd">START</span> を押している間 オプション　<span className="kbd">白鍵</span> 始める　<span className="kbd">2鍵</span> 戻る　<span className="kbd">4鍵</span> 詳しい設定{!bmsChart && <>　<span className="kbd">6鍵</span> 別の譜面にする</>}
              </p>
            )}
          </section>
          {menuOpen && (
          <aside className="settings-overlay" aria-label="設定">
            <div className="overlay-head">
              <div className="panel-tabs" role="tablist" aria-label="設定のカテゴリ">
                {menuTabs.map((t) => (
                  <button key={t} role="tab" aria-selected={shownTab === t} className={`panel-tab ${shownTab === t ? 'active' : ''}`} onClick={() => setActiveTab(t)}>{TAB_NAMES[t]}</button>
                ))}
              </div>
              <div className="inline-row">
                <span className="panel-sub"><span className="kbd">皿</span> 選ぶ　<span className="kbd">白鍵</span> 押す　<span className="kbd">4鍵</span> <span className="kbd">6鍵</span> 値を変える　<span className="kbd">2鍵</span> <span className="kbd">Esc</span> 閉じる</span>
                <button className="btn btn-sm" onClick={() => setShowControllerModal(true)}>ボタンを確かめる・変える</button>
                <button className="btn btn-sm" onClick={() => menu.set(false)}>閉じる</button>
              </div>
            </div>
            {bmsChart?.source && (
              <BmsNow
                source={bmsChart.source}
                bmsSoundStatus={bmsSoundStatus}
                settings={settings}
                setSettings={setSettings}
                arena={arena}
                drawPlacement={drawPlacement}
                chart={chart}
                handleLeaveToHome={handleLeaveToHome}
                pickedFrom={pickedFrom}
                setBmsChart={setBmsChart}
              />
            )}

            {shownTab === 'generator' && !bmsChart && (
              <GeneratorPanel
                genConfig={genConfig}
                setGenConfig={setGenConfig}
                rerollChart={rerollChart}
                targetTags={targetTags}
                wantSlope={wantSlope}
                traits={traits}
                settings={settings}
                scratchStats={scratchStats}
                changeKeySettings={changeKeySettings}
                changeRensaraStyles={changeRensaraStyles}
                toggleTargetTag={toggleTargetTag}
                changeSlope={changeSlope}
                chart={chart}
                handleSelectCnRange={handleSelectCnRange}
                handleSelectLevel={handleSelectLevel}
                setSettings={setSettings}
                drawPlacement={drawPlacement}
                liveRate={liveRate}
                loopStartMeasure={loopStartMeasure}
                loopEndMeasure={loopEndMeasure}
                setLoopStartMeasure={setLoopStartMeasure}
                setLoopEndMeasure={setLoopEndMeasure}
                selectedPresetId={selectedPresetId}
                handleSelectPreset={handleSelectPreset}
                setSelectedPresetId={setSelectedPresetId}
                setTargetTags={setTargetTags}
                toggleMixMode={toggleMixMode}
              />
            )}

            {shownTab === 'display' && (
              <div className="home-stack">
                <JudgePanel
                  gaugeLocked={inArenaMatch}
                  inMatch={borrowed && isMatchShift(settings.gaugeShift)}
                  settings={settings}
                  setSettings={setSettings}
                  dailyStore={dailyStore}
                  continuousStore={continuousStore}
                  setContinuousPlaySec={setContinuousPlaySec}
                />

                <LanePanel settings={settings} setSettings={setSettings} locked={isPlaying} />

                <NoteLookPanel
                  settings={settings}
                  setSettings={setSettings}
                />

                <SpeedPanel
                  greenStore={greenStore}
                  settings={settings}
                  setFhsMode={setFhsMode}
                  setSettings={setSettings}
                  handleTargetGreenChange={handleTargetGreenChange}
                  updateWhiteCover={updateWhiteCover}
                />

                <BalancePanel
                  genConfig={genConfig}
                  setGenConfig={setGenConfig}
                />
              </div>
            )}

            {shownTab === 'sound' && (
              <div className="home-stack">
                <SoundPanel
                  settings={settings}
                  setSettings={setSettings}
                  customKeyFileName={customKeyFileName}
                  handleImportAudio={handleImportAudio}
                  audioRef={audioRef}
                  handleDeleteCustomAudio={handleDeleteCustomAudio}
                  customScratchFileName={customScratchFileName}
                  audioError={audioError}
                />

                <GuidePanel
                  settings={settings}
                  setSettings={setSettings}
                />

                <SyncPanel
                  handleOpenCalibration={handleOpenCalibration}
                  settings={settings}
                  setSettings={setSettings}
                  diagnosticsStore={diagnosticsStore}
                />
              </div>
            )}

            {shownTab === 'share' && !bmsChart && (
              <SharePanel
                genConfig={genConfig}
                settings={settings}
                saveTitle={saveTitle}
                setSaveTitle={setSaveTitle}
                saveComment={saveComment}
                setSaveComment={setSaveComment}
                handleSaveCurrentChart={handleSaveCurrentChart}
                handleCopyShareCode={handleCopyShareCode}
                shareFeedback={shareFeedback}
                generatedShareCode={generatedShareCode}
              />
            )}
          </aside>
          )}
        </main>
      )}

      <ControllerBar
        connectedGamepad={connectedGamepad}
        setShowControllerModal={setShowControllerModal}
        diagnosticsStore={diagnosticsStore}
        settings={settings}
        frameReports={frameReports}
        isPlaying={isPlaying}
        keyboardMapping={keyboardMapping}
      />

      {showControllerModal && (
        <ControllerModal
          mapping={mapping}
          snapshot={debugSnapshot}
          captureTarget={captureTarget}
          keyboard={keyboardMapping}
          side={settings.side}
          onUpdateKeyboard={updateKeyboard}
          onStartCapture={(target) => {
            setCaptureTarget(target);
            controllerRef.current?.startCapture(target);
          }}
          onCancelCapture={() => {
            setCaptureTarget(null);
            controllerRef.current?.startCapture(null);
          }}
          onUpdateMapping={(next) => setMapping(next)}
          onResetDefault={() =>
            setMapping({
              ...DEFAULT_CONTROLLER_MAPPING,
              keys: [...DEFAULT_CONTROLLER_MAPPING.keys],
            })
          }
          onClose={() => {
            setCaptureTarget(null);
            controllerRef.current?.startCapture(null);
            setShowControllerModal(false);
          }}
        />
      )}

      {showCalibrationModal && audioRef.current && (
        <Live store={diagnosticsStore}>{(timingDiagnostics) => (
        <CalibrationModal
          audioEngine={audioRef.current!}
          currentJudgeOffsetMs={settings.judgeOffsetMs}
          diagnostics={timingDiagnostics}
          tapHandlerRef={calibrationTapRef}
          onApplyOffset={(nextOffsetMs) =>
            setSettings((s) => ({
              ...s,
              judgeOffsetMs: Math.max(JUDGE_OFFSET_MIN, Math.min(JUDGE_OFFSET_MAX, nextOffsetMs)),
            }))
          }
          onClose={() => setShowCalibrationModal(false)}
        />
        )}</Live>
      )}

      {option.page && option.panel !== 0 && <OptionMenu panel={option.panel} page={option.page} />}
      {stageShown && <div className="stage-failed" role="status">STAGE FAILED</div>}
      {courseResultShown && view === 'home' && <CourseResultView result={courseResultShown} onClose={() => setCourseResult(null)} />}
      {!stageFailed && playResult && (
        <ResultView
          result={playResult}
          dailyPlaySec={dailyStore.get().playSec}
          dailyPressCount={dailyStore.get().presses}
          continuousPlaySec={continuousStore.get()}
          breakReminderMinutes={settings.breakReminderMinutes}
          onOpenAnalytics={() => handleLeaveToHome('analytics')}
          side={settings.side}
          onRetrySame={retrySame}
          onRetryShuffled={RANDOM_PLACEMENTS.includes(settings.placement) ? retryShuffled : null}
          run={resultRun}
          onReplay={resultRun && (() => setReplayBundle(resultRun))}
          onNextNewSeed={() => {
            setPlayResult(null);
            rerollChart();
          }}
          onResetBreakTimer={() => setContinuousPlaySec(0)}
          onClose={courseRun ? nextStage : leaveResult}
          course={courseRun && { name: courseRun.course.name, stage: courseRun.stages.length, stages: courseRun.charts.length }}
          onChooseAgain={courseRun ? nextStage : chooseAgain}
          chooseLabel={courseRun ? '次へ' : bmsChart && !room && !attempt ? (pickedFrom === 'songs' ? '選曲へ戻って、難しさを選び直す' : '選曲へ戻る') : '譜面の設定に戻る'}
        />
      )}
      {savedRun && (
        <SavedRunResult key={savedRun.id} record={savedRun} runs={savedRun.source ? runHistory.bmsRuns : runHistory.completeRuns} side={settings.side} onReplay={setReplayBundle} onSelect={setSavedRun} startTab={savedTab} onTab={setSavedTab} onClose={() => {
          setSavedRun(null);
          setSavedTab('result');
        }} />
      )}
      {replayBundle && (
        <ReplayView
          key={replayBundle.record.id}
          bundle={replayBundle}
          settings={settings}
          suddenMedia={suddenMedia}
          liftMedia={liftMedia}
          judgeSkins={judgeSkins}
          onClose={() => setReplayBundle(null)}
        />
      )}
    </div>
  );
}
