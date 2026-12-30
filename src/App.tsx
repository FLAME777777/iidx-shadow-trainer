import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import './App.css';
import { CalibrationModal } from './components/CalibrationModal';
import type { CalibrationTapHandler } from './components/CalibrationModal';
import { ControllerModal } from './components/ControllerModal';
import { formatTags } from './components/ChartTraits';
import { PLACEMENT_OPTIONS } from './components/placementOptions';
import { QuickOptions } from './components/QuickOptions';
import type { QuickItem } from './components/QuickOptions';
import { keyMenu, pressMenu, turnMenu } from './menuInput';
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
import type { ScratchKeysSetting } from './components/ScratchKeysPicker';
import { HandclapEngine } from './engine/audio';
import { showingFullCombo } from './engine/fullCombo';
import type { TraitTag } from './engine/chartTraits';
import {
  ClockMap,
  FrameRateMonitor,
  normalizeEventTimestamp,
} from './engine/clock';
import {
  ControllerManager,
  DEFAULT_CONTROLLER_MAPPING,
  loadControllerMapping,
  saveControllerMapping,
} from './engine/gamepad';
import type { GamepadDebugSnapshot } from './engine/gamepad';
import {
  appendInfiniteMeasures,
  applyLevelScaling,
  beatToTimeMs,
  computeActualDensityStats,
  generateChart,
  rescaleLevelKeepingEdits,
} from './engine/generator';
import type { PlacementProcessor } from './engine/generator';
import { ArenaStandings } from './components/ArenaStandings';
import { PROGRESS_MS } from './engine/arena/protocol';
import { computeChartHash } from './engine/chartHash';
import { useArena } from './useArena';
import { FrameLog } from './engine/frameLog';
import { HoldMenu } from './engine/holdMenu';
import { StartPause } from './engine/startPause';
import { KeyboardInput, laneOfCode, loadKeyboard, saveKeyboard } from './engine/keyboard';
import type { KeyboardActions, KeyboardMapping } from './engine/keyboard';
import { loadFrameReports, saveFrameReport } from './engine/frameReports';
import { buildPlayChart } from './engine/playChart';
import { APP_NAME, SHARE_PREFIX } from './engine/identity';
import { startSeedingTables } from './engine/bms/tableLoader';
import { configBandLabel, configLevelLabel, getLevelMeta } from './engine/levels';
import { whenSteady } from './engine/steadyFrames';
import { clampGreen, GENERATOR_VERSION } from './engine/limits';
import { measureScratchKeys, scratchKeyGroup } from './engine/scratchKeys';
import { JUDGE_OFFSET_MAX, JUDGE_OFFSET_MIN, STEP_UP_MAX } from './engine/limits';
import {
  deleteCoverMedia,
  deleteCustomSoundFile,
  deleteJudgeSkinImage,
  disposeCoverMedia,
  disposeJudgeSkinAsset,
  loadAllJudgeSkins,
  loadCoverMedia,
  loadCustomSoundFile,
  saveCoverMedia,
  saveCustomSoundFile,
  saveJudgeSkinImage,
} from './engine/mediaStore';
import { PlaySession } from './engine/playSession';
import { randomSeed } from './engine/prng';
import {
  computeEffectiveWhite,
  computeGreenFromHiSpeed,
  computeHiSpeed,
  greenRange,
  startHiSpeed,
  renderPlayfield,
} from './engine/renderer';
import type { RunBundle, RunOutcome, RunRecord } from './engine/runTypes';
import type { BestRun } from './engine/playAnalysis';
import { pickBorrowed } from './ownSetup';
import type { OwnSetup } from './ownSetup';
import { songKeyOfChart } from './engine/runIndex';
import { buildPlayResult, findBestOfSong, loadBestRun } from './playResult';
import {
  DEFAULT_GENERATOR_CONFIG,
  encodeShareCode,
  loadPlaySettings,
  loadSavedCharts,
  savePlaySettings,
  saveSavedCharts,
} from './engine/share';
import { tallied } from './engine/refitStats';
import { analyzeGenerated, configForTraits, reseedForTraits } from './engine/traitGenerator';
import { createWarmUpSteps } from './engine/warmUp';
import { Live, useLiveStore } from './liveStore';
import { baseHeightAt, fitFrame, playContext, useFrameFit } from './frameFit';
import { useRunHistory } from './useRunHistory';
import type { DecodedShareResult } from './engine/share';
import type {
  CaptureTarget,
  ChartData,
  ControllerMapping,
  CountermeasureLaunchSpec,
  CoverMediaAsset,
  DifficultyLevel,
  GaugeType,
  GeneratorConfig,
  JudgeKind,
  JudgeLiveSnapshot,
  JudgeSkinAsset,
  MixableMode,
  PlayResultPayload,
  PlaySettings,
  SavedChartItem,
  RensaraStyle,
  TimingDiagnosticsSnapshot,
} from './engine/types';
import { copyText } from './platform/files';
import { input } from './platform/input';
import type { KeyPress } from './platform/input';
import { LONG_CHART_MEASURES, RANDOM_PLACEMENTS } from './components/settings/choices';
import { todayKey, useDailyPractice } from './useDailyPractice';
import { JudgePanel } from './components/settings/JudgePanel';
import { NoteLookPanel } from './components/settings/NoteLookPanel';
import { SpeedPanel } from './components/settings/SpeedPanel';
import { BalancePanel } from './components/settings/BalancePanel';
import { SoundPanel } from './components/settings/SoundPanel';
import { GuidePanel } from './components/settings/GuidePanel';
import { SyncPanel } from './components/settings/SyncPanel';
import { SharePanel } from './components/settings/SharePanel';
import { GeneratorPanel } from './components/settings/GeneratorPanel';
import { PlayHud } from './components/play/PlayHud';
import { MeasurePanel } from './components/play/MeasurePanel';
import { TheaterStrip } from './components/play/TheaterStrip';
import { ControllerBar } from './components/play/ControllerBar';
import { BmsNow } from './components/settings/BmsNow';

type ControlTab = 'basic' | 'generator' | 'display' | 'sound' | 'share';
const TAB_NAMES: Record<ControlTab, string> = { basic: '基本', generator: '譜面・16段階Lv', display: '判定・表示・詳細', sound: 'サウンド・校正', share: '保存・共有コード' };
const GAUGE_ORDER: { id: GaugeType; label: string }[] = [{ id: 'normal', label: 'NORMAL' }, { id: 'hard', label: 'HARD' }, { id: 'ex-hard', label: 'EX-HARD' }];

/** リザルトが出てから、鍵盤での移動を受け付けるまでの時間。打ち終わりの連打で閉じてしまうのを防ぐ */
const RESULT_GUARD_MS = 1000;

export default function App() {
  const [view, setView] = useState<'home' | 'play'>('home');
  const [homeInitialTab, setHomeInitialTab] = useState<HomeTab>('hub');
  const [activeTab, setActiveTab] = useState<ControlTab>('basic');
  const [menuOpen, setMenuOpen] = useState(false);
  const [menu] = useState(() => new HoldMenu(setMenuOpen));
  const menuRef = useRef<HTMLElement | null>(null);
  /** 選曲から始めた BMS。null なら、下の設定から生成した譜面を流す */
  const [bmsChart, setBmsChart] = useState<ChartData | null>(null);
  /** 選曲した画面。「選曲に戻る」で開く */
  const [pickedFrom, setPickedFrom] = useState<HomeTab>('bms');
  const [attempt, setAttempt] = useState<TournamentAttempt | null>(null);
  /** アリーナ・大会の設定に切り替える前の、自分の設定。終わったら戻す */
  const [ownSetup, setOwnSetup] = useState<OwnSetup | null>(null);
  const [matchNotice, setMatchNotice] = useState<string | null>(null);
  const [genConfig, setGenConfigOnly] = useState<GeneratorConfig>(() => ({
    ...DEFAULT_GENERATOR_CONFIG,
  }));
  /** 生成の設定を触ったら、生成した譜面に戻る */
  const setGenConfig = useCallback((next: GeneratorConfig | ((prev: GeneratorConfig) => GeneratorConfig)) => {
    setBmsChart(null);
    setGenConfigOnly(next);
  }, []);
  const [selectedPresetId, setSelectedPresetId] = useState<string>('');
  /** 利用者が「鍛えたい」と選んだ傾向。実際に出た傾向は traits.tags */
  const [targetTags, setTargetTags] = useState<TraitTag[]>([]);
  const [wantSlope, setWantSlope] = useState(false);
  const [settings, setSettings] = useState<PlaySettings>(() => loadPlaySettings());
  const [savedCharts, setSavedCharts] = useState<SavedChartItem[]>(() => loadSavedCharts());
  const runHistory = useRunHistory();

  const [isPlaying, setIsPlaying] = useState(false);
  const measureStore = useLiveStore(() => 0);
  const setCurrentMeasure = measureStore.set;
  const bpmStore = useLiveStore(() => 180);
  const setLiveBpm = bpmStore.set;
  const greenStore = useLiveStore(() => settings.greenNumber);
  const setLiveGreen = greenStore.set;
  const [liveRate, setLiveRate] = useState(settings.playbackRate);
  const [liveHiSpeed, setLiveHiSpeed] = useState(() =>
    computeHiSpeed(
      DEFAULT_GENERATOR_CONFIG.bpm * settings.playbackRate,
      settings.greenNumber,
      computeEffectiveWhite(settings)
    )
  );
  const [infiniteTick, setInfiniteTick] = useState(0);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isPreparing, setIsPreparing] = useState(false);
  const pendingChangesRef = useRef(0);
  const cancelStartRef = useRef<(() => void) | null>(null);
  const startedChartRef = useRef<ChartData | null>(null);
  const [isResizing, setIsResizing] = useState(false);

  const [loopSelectMode, setLoopSelectMode] = useState(false);
  const [loopStartMeasure, setLoopStartMeasure] = useState<number | null>(null);
  const [loopEndMeasure, setLoopEndMeasure] = useState<number | null>(null);

  const [saveTitle, setSaveTitle] = useState('');
  const [saveComment, setSaveComment] = useState('');
  const [generatedShareCode, setGeneratedShareCode] = useState('');
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);

  const [customKeyFileName, setCustomKeyFileName] = useState<string | null>(null);
  const [customScratchFileName, setCustomScratchFileName] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);

  const [suddenMedia, setSuddenMedia] = useState<CoverMediaAsset | null>(null);
  const [liftMedia, setLiftMedia] = useState<CoverMediaAsset | null>(null);
  const [judgeSkins, setJudgeSkins] = useState<Partial<Record<JudgeKind, JudgeSkinAsset>>>({});
  const [mediaError, setMediaError] = useState<string | null>(null);

  const [mapping, setMapping] = useState<ControllerMapping>(() => loadControllerMapping());
  const [connectedGamepad, setConnectedGamepad] = useState<string | null>(null);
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
  /** 今の譜面の自己ベスト */
  const [bestRun, setBestRun] = useState<BestRun | null>(null);
  const bestRunRef = useRef(bestRun);
  bestRunRef.current = bestRun;
  const dailyStore = useDailyPractice();
  const setDailyPractice = dailyStore.set;
  const continuousStore = useLiveStore(() => 0);
  const setContinuousPlaySec = continuousStore.set;

  const [captureTarget, setCaptureTarget] = useState<CaptureTarget>(null);
  const [debugSnapshot, setDebugSnapshot] = useState<GamepadDebugSnapshot>({
    name: null,
    pressedButtons: [],
    axes: [],
  });
  const diagnosticsStore = useLiveStore<TimingDiagnosticsSnapshot>(() => ({
    estimatedHz: 60,
    medianFrameMs: 16.67,
    isLowRefreshWarning: true,
    outputLatencyMs: 0,
    clockMode: 'uninitialized',
    recordedPressCount: 0,
  }));

  /** 直前のプレイのコマの乱れ */
  const [frameLog] = useState(() => new FrameLog());
  const [frameReports, setFrameReports] = useState(loadFrameReports);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controlSectionRef = useRef<HTMLElement | null>(null);
  const audioRef = useRef<HandclapEngine | null>(null);
  if (!audioRef.current) audioRef.current = new HandclapEngine();

  const controllerRef = useRef<ControllerManager | null>(null);
  if (!controllerRef.current) controllerRef.current = new ControllerManager(mapping);

  const clockMapRef = useRef<ClockMap | null>(null);
  const frameMonitorRef = useRef<FrameRateMonitor>(new FrameRateMonitor(30));
  const calibrationTapRef = useRef<CalibrationTapHandler | null>(null);
  const arena = useArena();
  const { client: arenaClient, state: arenaState } = arena;
  /** 今の対戦。null なら対戦中ではない */
  const matchRef = useRef<{ chartHash: string; started: boolean; hiddenAt?: number } | null>(null);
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
  const drawPlacement = attempt?.target === (bmsChart ?? genConfig) && RANDOM_PLACEMENTS.includes(settings.placement) ? attempt.draw : null;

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

  useEffect(() => {
    let mounted = true;
    void Promise.all([
      loadCoverMedia('sudden'),
      loadCoverMedia('lift'),
      loadCustomSoundFile('key'),
      loadCustomSoundFile('scratch'),
      loadAllJudgeSkins(),
    ]).then(async ([s, l, keySound, scratchSound, loadedSkins]) => {
      if (!mounted) {
        disposeCoverMedia(s);
        disposeCoverMedia(l);
        Object.values(loadedSkins).forEach((a) => disposeJudgeSkinAsset(a));
        return;
      }
      setSuddenMedia(s);
      setLiftMedia(l);
      setJudgeSkins(loadedSkins);

      let keyRestored = false;
      if (keySound && audioRef.current) {
        try {
          await audioRef.current.loadCustomAudioBuffer('key', keySound.buffer);
          if (mounted) {
            setCustomKeyFileName(keySound.name);
            keyRestored = true;
          }
        } catch {
          keyRestored = false;
        }
      }

      let scratchRestored = false;
      if (scratchSound && audioRef.current) {
        try {
          await audioRef.current.loadCustomAudioBuffer('scratch', scratchSound.buffer);
          if (mounted) {
            setCustomScratchFileName(scratchSound.name);
            scratchRestored = true;
          }
        } catch {
          scratchRestored = false;
        }
      }

      if (mounted && (!keyRestored || !scratchRestored)) {
        setSettings((prev) => {
          const nextKey =
            !keyRestored && prev.keySoundPreset === 'custom'
              ? 'light-click'
              : prev.keySoundPreset;
          const nextScratch =
            !scratchRestored && prev.scratchSoundPreset === 'custom'
              ? 'deep-perc'
              : prev.scratchSoundPreset;
          if (nextKey === prev.keySoundPreset && nextScratch === prev.scratchSoundPreset) {
            return prev;
          }
          return { ...prev, keySoundPreset: nextKey, scratchSoundPreset: nextScratch };
        });
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    // 部屋や大会の設定で遊んでいる間に閉じても、次に開いたときは自分の設定に戻る
    savePlaySettings(ownSetup ? { ...settings, ...ownSetup.settings } : settings);
  }, [settings, ownSetup]);

  useEffect(() => {
    saveSavedCharts(savedCharts);
  }, [savedCharts]);

  // 音声の初期化は 40ms ほどかかり、直後は時計も安定しない。再生より前の、最初の操作で済ませる
  useEffect(() => {
    const prepare = () => {
      audioRef.current?.ensureOutput();
      stop();
    };
    const stopKeys = input.listenKeys({ down: prepare });
    const stop = () => {
      window.removeEventListener('pointerdown', prepare);
      stopKeys();
    };
    window.addEventListener('pointerdown', prepare);
    return stop;
  }, []);

  const fit = useFrameFit();
  const laneWidth = settings.laneAuto ? fit.laneWidth : settings.laneWidth;
  const usesJudgeImage = settings.judgeStyle === 'custom-image';
  // 判定文字やボムを、プレイ前の手の空いた時間に一度描いておく。ホームにいるうちから始める
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const steps = createWarmUpSteps(
        settingsRef.current.laneAuto ? fitFrame(window.innerWidth, window.innerHeight).laneWidth : settingsRef.current.laneWidth,
        window.innerHeight,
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
  }, [judgeSkins, usesJudgeImage]);

  useEffect(() => {
    if (!isPlaying || view !== 'play') return;
    const id = window.setInterval(() => {
      const today = todayKey();
      setDailyPractice((prev) =>
        prev.date === today
          ? { ...prev, playSec: prev.playSec + 1 }
          : { date: today, playSec: 1, presses: 0 }
      );
      setContinuousPlaySec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isPlaying, view, setDailyPractice, setContinuousPlaySec]);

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
    audioRef.current?.updateAudioConfig(
      settings.keySoundEnabled,
      settings.scratchSoundEnabled,
      settings.keySoundPreset,
      settings.scratchSoundPreset,
      settings.handclapVolume,
      settings.audioOffsetMs
    );
  }, [
    settings.keySoundEnabled,
    settings.scratchSoundEnabled,
    settings.keySoundPreset,
    settings.scratchSoundPreset,
    settings.handclapVolume,
    settings.audioOffsetMs,
  ]);

  useEffect(() => {
    audioRef.current?.updateMetronomeConfig(
      settings.metronomeEnabled,
      settings.metronomeQuarterVolume,
      settings.metronomeEighthVolume,
      settings.metronomeOffbeatVolume
    );
  }, [
    settings.metronomeEnabled,
    settings.metronomeQuarterVolume,
    settings.metronomeEighthVolume,
    settings.metronomeOffbeatVolume,
  ]);

  useEffect(() => {
    controllerRef.current?.setMapping(mapping);
    saveControllerMapping(mapping);
  }, [mapping]);

  const chartRef = useRef(chart);
  chartRef.current = chart;
  const processorRef = useRef<PlacementProcessor>(placementProcessor);
  processorRef.current = placementProcessor;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const viewRef = useRef(view);
  viewRef.current = view;
  const [keyboardMapping, setKeyboardMapping] = useState(loadKeyboard);
  const keyboardMappingRef = useRef(keyboardMapping);
  keyboardMappingRef.current = keyboardMapping;
  const updateKeyboard = useCallback((next: KeyboardMapping) => {
    setKeyboardMapping(next);
    saveKeyboard(next);
  }, []);
  const showControllerModalRef = useRef(showControllerModal);
  showControllerModalRef.current = showControllerModal;
  const showCalibrationModalRef = useRef(showCalibrationModal);
  showCalibrationModalRef.current = showCalibrationModal;
  /** 譜面の上に、リザルトやリプレイを開いている */
  const overlayOpen = playResult !== null || replayBundle !== null || savedRun !== null;
  const overlayRef = useRef(overlayOpen);
  overlayRef.current = overlayOpen;
  const suddenMediaRef = useRef(suddenMedia);
  suddenMediaRef.current = suddenMedia;
  const liftMediaRef = useRef(liftMedia);
  liftMediaRef.current = liftMedia;
  const judgeSkinsRef = useRef(judgeSkins);
  judgeSkinsRef.current = judgeSkins;
  const loopRangeRef = useRef<{ start: number | null; end: number | null }>({
    start: loopStartMeasure,
    end: loopEndMeasure,
  });
  const loopSourceRef = useRef('');
  loopRangeRef.current = { start: loopStartMeasure, end: loopEndMeasure };

  const liveHiSpeedRef = useRef(liveHiSpeed);
  const liveBpmRef = useRef(bpmStore.get());
  const liveRateRef = useRef(liveRate);
  const lastStepUpBlockRef = useRef(0);
  /** プレイ中の、いちばん新しい緑数字。次の始まりへ引き継いだら null */
  const playedGreenRef = useRef<number | null>(null);
  const startPauseRef = useRef(new StartPause());
  const [isPausing, setIsPausing] = useState(false);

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

  useEffect(() => {
    liveRateRef.current = settings.playbackRate;
    setLiveRate(settings.playbackRate);
    audioRef.current?.setPlaybackRate(settings.playbackRate);
    session.setRate(settings.playbackRate, audioRef.current?.getCurrentTimeMs() ?? 0);
    lastStepUpBlockRef.current = 0;
  }, [session, settings.playbackRate]);

  /** 本家と同じく、始まりの緑数字は、前のプレイの終わりの値にする。以後の皿チョンも、この値に戻す */
  const takeStartGreen = useCallback((): number => {
    if (playedGreenRef.current === null) return settingsRef.current.greenNumber;
    const greenNumber = clampGreen(playedGreenRef.current);
    playedGreenRef.current = null;
    setSettings((s) => ({ ...s, greenNumber }));
    return greenNumber;
  }, []);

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
  }, [session, chart, placement, placementSeed, takeStartGreen, setLiveJudge, setCurrentMeasure, setLiveBpm, setLiveGreen]);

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

  const bumpDailyPress = () => {
    const today = todayKey();
    setDailyPractice((prev) =>
      prev.date === today
        ? { ...prev, presses: prev.presses + 1 }
        : { date: today, playSec: 0, presses: 1 }
    );
  };

  const openResultModal = (outcome: RunOutcome) => {
    const curChart = chartRef.current;
    const { estimatedHz, isLowRefreshWarning } = frameMonitorRef.current.getStats();
    setResultRun(lastRunRef.current);
    setPlayResult(
      buildPlayResult({
        outcome,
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

  /** 生成に時間がかかる長い譜面では、先に「生成中」を画面に出してから変える */
  const changeChart = (apply: () => void) => {
    if (genConfig.infinite || genConfig.measures <= LONG_CHART_MEASURES) return apply();
    pendingChangesRef.current++;
    setIsGenerating(true);
    requestAnimationFrame(() =>
      setTimeout(() => {
        pendingChangesRef.current--;
        apply();
        if (pendingChangesRef.current === 0) setIsGenerating(false);
      })
    );
  };

  const rerollChart = () => {
    // BMS を選んでいる間に E4 に触れても、生成した譜面に変えない
    if (bmsChart) return;
    const seed = randomSeed();
    changeChart(() => setGenConfig((c) => tallied(reseedForTraits(c, targetTags, seed, wantSlope), targetTags).config));
  };

  const toggleTargetTag = (tag: TraitTag) => changeChart(() => applyTargetTag(tag));
  const applyTargetTag = (tag: TraitTag) => {
    const next = targetTags.includes(tag)
      ? targetTags.filter((t) => t !== tag)
      : [...targetTags, tag];
    // 階段を選び直したら「おまかせ」に戻す
    const slope = tag === 'stairs' ? false : wantSlope;
    setTargetTags(next);
    setWantSlope(slope);
    setSelectedPresetId('');
    // 皿の傾向を外したら、皿絡みの指定も外す
    const dropsScratch =
      (tag === 'scratch' || tag === 'rensara') &&
      !next.includes('scratch') &&
      !next.includes('rensara');
    setGenConfig((c) => {
      const base = dropsScratch ? { ...c, scratchKeys: undefined, scratchOverlap: undefined } : c;
      return next.length > 0 ? tallied(configForTraits(base, base.level, next, slope), next).config : base;
    });
  };

  const changeSlope = (slope: boolean) => {
    setWantSlope(slope);
    setSelectedPresetId('');
    setGenConfig((c) => tallied(configForTraits(c, c.level, targetTags, slope), targetTags).config);
  };

  /** 鍵盤や皿絡みの指定を変える。傾向を選んでいれば、その傾向が出るように作り直す */
  const changeKeySettings = (patch: Pick<GeneratorConfig, 'keyLanes'> | ScratchKeysSetting) => {
    setGenConfig((c) => {
      const next = { ...c, ...patch };
      return targetTags.length > 0
        ? tallied(configForTraits(next, next.level, targetTags, wantSlope), targetTags).config
        : next;
    });
  };

  /** 連皿の型を変える。型によって合う BPM と密度が違うので、設定を決め直す */
  const changeRensaraStyles = (rensaraStyles: RensaraStyle[] | undefined) => {
    setGenConfig((c) => {
      const next = { ...c, rensaraStyles };
      return targetTags.length > 0
        ? tallied(configForTraits(next, next.level, targetTags, wantSlope), targetTags).config
        : applyLevelScaling(next, next.level, selectedPresetId || undefined);
    });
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

  /** いまの設定を取っておく。続けて遊ぶときは、最初に取っておいたものを使う */
  const borrowSetup = () => setOwnSetup((own) => own ?? { settings: pickBorrowed(settings), genConfig, bmsChart, targetTags, presetId: selectedPresetId });
  const giveBackSetup = () => {
    if (!ownSetup) return;
    setOwnSetup(null);
    setSettings((s) => ({ ...s, ...ownSetup.settings }));
    setGenConfig(ownSetup.genConfig);
    setBmsChart(ownSetup.bmsChart);
    setTargetTags(ownSetup.targetTags);
    setSelectedPresetId(ownSetup.presetId);
    setAttempt(null);
  };

  const retireMatch = () => {
    if (!matchRef.current) return;
    matchRef.current = null;
    giveBackSetup();
    arenaClient.send({ type: 'retire' });
  };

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

  const togglePlay = () => {
    const engine = audioRef.current;
    if (!engine) return;
    // 打鍵の途中で触れてしまっても、対戦は止めない。やめるときは「棄権」を押す
    if (matchRef.current) return;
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

  const finishMatch = (bundle: RunBundle) => {
    const match = matchRef.current;
    if (!match?.started) return;
    if (bundle.record.outcome !== 'full' || bundle.record.chartHash !== match.chartHash) return retireMatch();
    matchRef.current = null;
    arenaClient.result(bundle);
  };

  // 開始の合図が届いたら、部屋の譜面と設定に切り替える。実際に始めるのは、譜面ができてから
  const { room, myId } = arenaState;
  const startAt = room?.phase === 'playing' ? room.startAt : null;
  const enterMatch = () => {
    const spec = room?.chart;
    const me = room?.players.find((p) => p.id === myId);
    const base = arenaClient.baseChart();
    if (!spec || !base || me?.state !== 'playing' || !me.chartHash || !me.placement) return;
    const { chartHash, placement: myPlacement } = me;
    matchRef.current = null;
    pausePlayback();
    borrowSetup();
    setAttempt(null);
    setMatchNotice(null);
    matchRef.current = { chartHash, started: false };
    setPlayResult(null);
    setShowCalibrationModal(false);
    setLoopStartMeasure(null);
    setLoopEndMeasure(null);
    setTargetTags([]);
    setSelectedPresetId('');
    if (spec.source.kind === 'generated') setGenConfig(structuredClone(spec.source.config));
    else setBmsChart(base);
    setSettings((s) => ({
      ...s,
      placement: myPlacement,
      placementSeed: spec.placementSeed,
      gaugeType: spec.gaugeType,
      judgeTiming: spec.judgeTiming,
      playbackRate: 1,
      judgeEnabled: true,
      autoStepUpEnabled: false,
    }));
    setView('play');
  };
  const enterMatchRef = useRef(enterMatch);
  useEffect(() => {
    session.onInput = ({ lane, kind, chartMs }) => {
      if (matchRef.current?.started) arenaClient.input(lane, kind === 'press', chartMs);
    };
  }, [session, arenaClient]);
  const beginMatch = () => {
    const match = matchRef.current;
    if (!match || match.started || computeChartHash(chart) !== match.chartHash) return;
    match.started = true;
    startPlayback(Math.max(0, arenaClient.msUntilStart()));
  };
  const beginMatchRef = useRef(beginMatch);

  // 下の2つより先に、毎回の描画の最新の中身へ入れ替える
  useEffect(() => {
    finishMatchRef.current = finishMatch;
    enterMatchRef.current = enterMatch;
    beginMatchRef.current = beginMatch;
  });
  useEffect(() => {
    if (startAt === null) matchRef.current = null;
    else enterMatchRef.current();
  }, [startAt]);

  useEffect(() => beginMatchRef.current(), [chart]);

  // スコアグラフで比べる自己ベスト。結果が出たあとは、開いている間のリザルトには影響しない
  const { completeRuns, bmsRuns: playedBms } = runHistory;
  useEffect(() => {
    let alive = true;
    const terms = { timing: settings.judgeTiming, rate: settings.playbackRate, placement: settings.placement };
    const found = baseChart.config.infinite ? Promise.resolve(null) : loadBestRun(baseChart.source ? playedBms : completeRuns, songKeyOfChart(baseChart, GENERATOR_VERSION), terms);
    void found.catch(() => null).then((best) => {
      if (alive) setBestRun(best);
    });
    return () => {
      alive = false;
    };
  }, [baseChart, completeRuns, playedBms, settings.judgeTiming, settings.playbackRate, settings.placement]);

  // 配置が違っても、同じ曲の中でいちばん良いプレイを並べる
  const bestOfSong = useMemo(
    () => (settings.bestLaneEnabled ? findBestOfSong(baseChart.source ? playedBms : completeRuns, baseChart) : null),
    [settings.bestLaneEnabled, baseChart, playedBms, completeRuns]
  );

  /** 配置を引き直したあと、新しい譜面ができたらすぐに始める */
  const quickStartRef = useRef(false);
  const retrySame = () => {
    if (drawPlacement) return retryShuffled();
    setPlayResult(null);
    handleReset();
    startPlayback();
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
    actionsRef.current.togglePlay();
  }, [chart]);

  useEffect(() => {
    if (startAt === null) return;
    const id = setInterval(() => {
      if (!matchRef.current?.started) return;
      const s = session.judge.getSnapshot();
      arenaClient.progress({ exScore: s.exScore, judged: s.judgedCount, combo: s.combo, bp: s.counts.BAD + s.counts.POOR, gauge: s.gauge, dead: s.gaugeDeadAtMs !== null });
    }, PROGRESS_MS);
    return () => clearInterval(id);
  }, [arenaClient, session, startAt]);

  // 再生が止まるたびに、その回のコマの乱れをまとめる
  useEffect(() => {
    if (!isPlaying) return;
    const played = chartRef.current;
    return () => {
      const report = frameLog.report();
      if (report) setFrameReports(saveFrameReport(report, played));
    };
  }, [isPlaying, frameLog]);

  const handleCaptureComplete = (target: Exclude<CaptureTarget, null>, index: number) => {
    setCaptureTarget(null);
    setMapping((prev) => {
      if (target === 'scratchAxis') return { ...prev, scratchAxis: index };
      if (target === 'e1' || target === 'e2' || target === 'e3' || target === 'e4') {
        return { ...prev, [target]: index };
      }
      const keyIdx = Number(target.replace('key', '')) - 1;
      const nextKeys = [...prev.keys] as ControllerMapping['keys'];
      if (keyIdx >= 0 && keyIdx < 7) nextKeys[keyIdx] = index;
      return { ...prev, keys: nextKeys };
    });
  };

  /** リザルトを開いているときの E3（同じ配置）と E4（違う配置）。リプレイを見ている間は効かせない */
  const retryFromResult = (kind: 'same' | 'shuffled') => {
    if (!playResult || replayBundle) return;
    if (kind === 'same') retrySame();
    else if (RANDOM_PLACEMENTS.includes(settings.placement)) retryShuffled();
  };

  useEffect(() => {
    if (playResult) resultShownAtRef.current = performance.now();
  }, [playResult]);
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
  /** リザルトで鍵盤が押されたとき。黒鍵は選び直し、白鍵はプレイ前の画面。打ち終わりの連打では動かさない */
  const pressResult = (lane: number) => {
    if (!playResult || replayBundle || lane === 0 || performance.now() - resultShownAtRef.current < RESULT_GUARD_MS) return;
    if (lane % 2 === 0) chooseAgain();
    else backToReady();
  };
  /** 始める前のプレイ画面で鍵盤が押されたとき。白鍵で始め、黒鍵で選ぶ画面へ戻る。途中で止めているときは何もしない */
  const pressReady = (lane: number) => {
    const engine = audioRef.current;
    if (!engine || engine.isPlaying() || cancelStartRef.current || matchRef.current || lane === 0) return;
    const at = engine.getCurrentTimeMs();
    if (at > 0 && at < chart.totalDurationMs) return;
    if (lane % 2 === 1) togglePlay();
    else if (bmsChart && !room && !attempt) handleLeaveToHome(pickedFrom);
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
    pressResult(2);
  };

  /** 止まっているときの設定。カテゴリの並びと、「基本」で鍵盤ごとに変えるもの */
  const menuTabs = (Object.keys(TAB_NAMES) as ControlTab[]).filter((t) => !bmsChart || (t !== 'generator' && t !== 'share'));
  const shownTab = menuTabs.includes(activeTab) ? activeTab : 'basic';
  const nextMenuTab = () => {
    if (!menu.visible) return;
    menu.use();
    setActiveTab(menuTabs[(menuTabs.indexOf(shownTab) + 1) % menuTabs.length]);
    menuRef.current?.scrollTo(0, 0);
  };
  const after = <T extends { id: unknown }>(list: readonly T[], id: unknown): T => list[(list.findIndex((x) => x.id === id) + 1) % list.length];
  const placementLocked = drawPlacement !== null || arena.state.room?.phase === 'playing';
  const quickItems: QuickItem[] = [
    { name: '配置', value: PLACEMENT_OPTIONS.find((o) => o.id === settings.placement)?.label ?? '', disabled: placementLocked, run: () => setSettings((s) => {
      const { id } = after(PLACEMENT_OPTIONS, s.placement);
      return { ...s, placement: id, placementSeed: RANDOM_PLACEMENTS.includes(id) ? randomSeed() : s.placementSeed };
    }) },
    { name: 'ゲージ', value: GAUGE_ORDER.find((g) => g.id === settings.gaugeType)?.label ?? '', disabled: !settings.judgeEnabled, run: () => setSettings((s) => ({ ...s, gaugeType: after(GAUGE_ORDER, s.gaugeType).id })) },
    { name: 'SUDDEN+', value: settings.suddenEnabled ? '入' : '切', run: () => updateWhiteCover({ suddenEnabled: !settingsRef.current.suddenEnabled }) },
    { name: '集中モード', value: settings.theaterMode ? '入' : '切', run: () => setSettings((s) => ({ ...s, theaterMode: !s.theaterMode })) },
    { name: 'ハイスピード', value: '下げる', run: () => adjustHiSpeedByStep(-1) },
    { name: 'FHS（緑数字を固定）', value: settings.fhs ? '入' : '切', run: toggleFhsMode },
    { name: 'ハイスピード', value: '上げる', run: () => adjustHiSpeedByStep(1) },
  ];
  /** 設定を出している間の鍵盤。始める操作には渡さない。ほかのカテゴリで E1 を押したままなら、ハイスピードに使う */
  const pressMenuKey = (lane: number, held: boolean): boolean => {
    if (!menu.visible) return false;
    if (shownTab !== 'basic') return !held;
    menu.use();
    const item = quickItems[lane - 1];
    if (item && !item.disabled) item.run();
    return true;
  };

  const actionsRef = useRef({
    togglePlay,
    toggleFhsMode,
    updateWhiteCover,
    adjustHiSpeedByStep,
    handleCaptureComplete,
    openResultModal,
    bumpDailyPress,
    pausePlayback,
    rerollChart,
    retryFromResult,
    leaveOverlay,
    pressResult,
    pressReady,
    nextMenuTab,
    pressMenuKey,
    resetHiSpeed,
    holdCountdown,
    endStartPause,
    startPoint,
  });
  actionsRef.current = {
    togglePlay,
    toggleFhsMode,
    updateWhiteCover,
    adjustHiSpeedByStep,
    handleCaptureComplete,
    openResultModal,
    bumpDailyPress,
    pausePlayback,
    rerollChart,
    retryFromResult,
    leaveOverlay,
    pressResult,
    pressReady,
    nextMenuTab,
    pressMenuKey,
    resetHiSpeed,
    holdCountdown,
    endStartPause,
    startPoint,
  };

  useEffect(() => {
    let rafId = 0;
    let lastShownMeasure = -1;
    let lastShownBpm = -1;
    let lastShownGreen = -1;
    let lastClockSampleMs = 0;
    let lastDiagUpdateMs = 0;
    let lastJudgeHudMs = 0;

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

      if (controller && engine) {
        controller.poll(nowMs, {
          isPlaying: () =>
            viewRef.current === 'play' &&
            !showCalibrationModalRef.current &&
            !overlayRef.current &&
            engine.isPlaying(),
          menu: () =>
            viewRef.current !== 'play' || showCalibrationModalRef.current || showControllerModalRef.current || overlayRef.current || engine.isPlaying()
              ? null
              : {
                  press: () => menu.press(nowMs),
                  release: () => menu.release(nowMs),
                  next: () => actionsRef.current.nextMenuTab(),
                  key: (lane) => actionsRef.current.pressMenuKey(lane, controller.isHeld('e1')),
                  scratch: () => menu.use(),
                },
          onTogglePlay: () => {
            if (viewRef.current === 'play' && !showCalibrationModalRef.current && overlayRef.current) {
              actionsRef.current.retryFromResult('same');
              return;
            }
            if (
              viewRef.current === 'play' &&
              !showCalibrationModalRef.current &&
              !overlayRef.current
            ) {
              actionsRef.current.togglePlay();
            }
          },
          onToggleSudden: () => {
            if (
              viewRef.current !== 'play' ||
              showCalibrationModalRef.current ||
              overlayRef.current
            ) {
              return;
            }
            actionsRef.current.updateWhiteCover(
              { suddenEnabled: !settingsRef.current.suddenEnabled });
          },
          onToggleFhs: () => {
            if (
              viewRef.current === 'play' &&
              !showCalibrationModalRef.current &&
              !overlayRef.current
            ) {
              actionsRef.current.toggleFhsMode();
            }
          },
          onAdjustCoverByScratch: (deltaSteps) => {
            if (
              viewRef.current !== 'play' ||
              showCalibrationModalRef.current ||
              overlayRef.current
            ) {
              return;
            }
            const moveDownSteps = deltaSteps * (settingsRef.current.side === '1P' ? -1 : 1);
            if (settingsRef.current.suddenEnabled) {
              actionsRef.current.updateWhiteCover(
                { suddenPlus: settingsRef.current.suddenPlus + moveDownSteps });
            } else {
              actionsRef.current.updateWhiteCover(
                { lift: settingsRef.current.lift - moveDownSteps });
            }
          },
          onScratchScroll: (scaledDelta) => {
            if (showCalibrationModalRef.current) return;
            const scrollPx = scaledDelta * (settingsRef.current.side === '1P' ? -1 : 1) * 4.5;
            if (showControllerModalRef.current || overlayRef.current) {
              const modal = document.querySelector('.modal-card');
              if (modal) modal.scrollTop += scrollPx;
              return;
            }
            if (viewRef.current === 'home') {
              if (turnMenu(scaledDelta * (settingsRef.current.side === '1P' ? -1 : 1))) return;
              const home = document.querySelector('.home-container');
              if (home) home.scrollTop += scrollPx;
              return;
            }
            if (menuRef.current) {
              menuRef.current.scrollTop += scrollPx;
              return;
            }
            if (controlSectionRef.current) controlSectionRef.current.scrollTop += scrollPx;
          },
          onAdjustHiSpeed: (direction) => {
            if (
              viewRef.current === 'play' &&
              !showCalibrationModalRef.current &&
              !overlayRef.current
            ) {
              actionsRef.current.adjustHiSpeedByStep(direction);
            }
          },
          onRerollChart: () => {
            if (viewRef.current === 'play' && !showCalibrationModalRef.current && overlayRef.current) {
              actionsRef.current.retryFromResult('shuffled');
              return;
            }
            if (
              viewRef.current === 'play' &&
              !showCalibrationModalRef.current &&
              !overlayRef.current
            ) {
              actionsRef.current.rerollChart();
            }
          },
          onConnectionChange: (name) => setConnectedGamepad(name),
          onCaptureComplete: (target, index) =>
            actionsRef.current.handleCaptureComplete(target, index),
          onLaneInput: (lane, kind, perfTimeMs, frameDeltaMs, deviceTimeMs) => {
            if (showCalibrationModalRef.current) {
              if (kind === 'press') {
                calibrationTapRef.current?.('gamepad', perfTimeMs, frameDeltaMs);
              }
              return;
            }
            if (overlayRef.current) {
              if (kind === 'press' && !showControllerModalRef.current) actionsRef.current.pressResult(lane);
              return;
            }
            if (viewRef.current === 'home') {
              if (kind === 'press' && !showControllerModalRef.current) pressMenu(lane);
              return;
            }
            if (viewRef.current === 'play' && engine.isPlaying() && engine.getCountdownMs() <= 0) {
              if (kind === 'press') actionsRef.current.bumpDailyPress();
              session.input(
                {
                  lane,
                  kind,
                  source: 'gamepad',
                  chartMs: toJudgeMs(getAudibleChartMs(perfTimeMs)),
                  perfMs: perfTimeMs,
                  deviceMs: deviceTimeMs,
                  quantMs: frameDeltaMs,
                },
                settingsRef.current.judgeEnabled
              );
              if (kind === 'press') engine.pressKeySound(lane, toJudgeMs(getAudibleChartMs(perfTimeMs)));
            } else if (viewRef.current === 'play' && kind === 'press' && !showControllerModalRef.current) actionsRef.current.pressReady(lane);
          },
        });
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
            const held = menu.visible || showCalibrationModalRef.current || showControllerModalRef.current || pendingChangesRef.current > 0 || bmsSoundPendingRef.current;
            if (pause.tick(perfNow, held)) {
              actionsRef.current.endStartPause();
              nowPlayMs = getAudibleChartMs(performance.now());
            } else nowPlayMs = actionsRef.current.startPoint().startMs - settingsRef.current.startDelaySec * 1000 * liveRateRef.current;
          }
          const countdownMs = engine.getCountdownMs();
          if (settingsRef.current.judgeEnabled && engine.isPlaying() && countdownMs <= 0) {
            session.frame(toJudgeMs(nowPlayMs), perfNow);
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
            baseHeightAt(rect.bottom, rect.height, window.innerHeight)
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
  }, [menu]);

  useEffect(() => {
    if (!showControllerModal) return;
    const id = window.setInterval(() => {
      if (controllerRef.current) setDebugSnapshot(controllerRef.current.getDebugSnapshot());
    }, 80);
    return () => window.clearInterval(id);
  }, [showControllerModal]);

  useEffect(() => {
    const keyboard = new KeyboardInput();
    /** 叩いた時刻。イベントの時刻を使うので、処理が遅れても判定はずれない */
    let perfMs = 0;
    const playingAny = () => Boolean(audioRef.current?.isPlaying());
    const isPlayingNow = () => Boolean(audioRef.current?.isPlaying()) && audioRef.current!.getCountdownMs() <= 0;
    const actions: KeyboardActions = {
      lane: (lane, kind) => {
        controllerRef.current?.setKeyboardLane(lane, kind === 'press');
        if (showCalibrationModalRef.current || showControllerModalRef.current) return;
        if (kind === 'press' && overlayRef.current) return actionsRef.current.pressResult(lane);
        if (kind === 'press' && viewRef.current === 'home') return void pressMenu(lane);
        if (viewRef.current !== 'play' || overlayRef.current) return;
        if (!isPlayingNow()) {
          if (kind === 'press' && !actionsRef.current.pressMenuKey(lane, false)) actionsRef.current.pressReady(lane);
          return;
        }
        if (kind === 'press') actionsRef.current.bumpDailyPress();
        session.input(
          { lane, kind, source: 'keyboard', chartMs: toJudgeMs(getAudibleChartMs(perfMs)), perfMs, quantMs: 0 },
          settingsRef.current.judgeEnabled
        );
        if (kind === 'press') audioRef.current?.pressKeySound(lane, toJudgeMs(getAudibleChartMs(perfMs)));
      },
      toggleSudden: () => actionsRef.current.updateWhiteCover({ suddenEnabled: !settingsRef.current.suddenEnabled }),
      toggleFhs: () => actionsRef.current.toggleFhsMode(),
      adjustHiSpeed: (direction) => actionsRef.current.adjustHiSpeedByStep(direction),
      moveCover: (steps) => {
        const { suddenEnabled, suddenPlus, lift } = settingsRef.current;
        actionsRef.current.updateWhiteCover(suddenEnabled ? { suddenPlus: suddenPlus + steps } : { lift: lift - steps });
      },
    };
    const releaseAllKeyboardLanes = () => {
      perfMs = performance.now();
      keyboard.releaseAll(actions);
    };
    /** 止まっているプレイ画面で、設定を開けるか */
    const canOpenMenu = () => viewRef.current === 'play' && !overlayRef.current && !showCalibrationModalRef.current && !showControllerModalRef.current && !audioRef.current?.isPlaying();
    const onVisibilityChange = () => {
      const match = matchRef.current;
      if (document.hidden) {
        releaseAllKeyboardLanes();
        if (!match) return actionsRef.current.pausePlayback();
        // 対戦は止めない。打てなかったノーツが見逃しになるだけで、得にはならない
        match.hiddenAt = performance.now();
        frameLog.pause();
        titleRef.current ??= document.title;
        document.title = '対戦中です。戻ってください';
      } else {
        if (titleRef.current !== null) document.title = titleRef.current;
        titleRef.current = null;
        if (!match?.hiddenAt) return;
        const seconds = Math.round((performance.now() - match.hiddenAt) / 1000);
        match.hiddenAt = undefined;
        if (match.started) setMatchNotice(`${seconds}秒間、画面が裏に回っていました。その間のノーツは見逃しになります。`);
      }
    };
    const onKeyDown = (e: KeyPress) => {
      if (e.defaultPrevented || showCalibrationModalRef.current || showControllerModalRef.current) return;
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
      const onButton = e.target instanceof HTMLElement && e.target.closest('button, a, summary') !== null;
      const lanes = keyboardMappingRef.current.sides[settingsRef.current.side];
      if (overlayRef.current) {
        if (e.code === 'Escape' || e.code === 'Backspace') actionsRef.current.leaveOverlay();
        else if (e.repeat || typing || e.ctrlKey || e.metaKey) return;
        else if (e.code === 'Enter' && !onButton) actionsRef.current.pressResult(1);
        else actionsRef.current.pressResult(laneOfCode(lanes, e.code) ?? 0);
        return;
      }
      if (typing) return;
      if (viewRef.current === 'home') {
        // 選んでいるボタンの Enter は、そのボタンを押すために残す
        if (e.ctrlKey || e.metaKey || (e.code === 'Enter' && onButton)) return;
        const lane = e.repeat ? null : laneOfCode(lanes, e.code);
        if (keyMenu(e.code) || (lane !== null && pressMenu(lane))) e.preventDefault();
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        actionsRef.current.togglePlay();
        return;
      }
      // Tab は E1、Backspace は E2 に当たる。Shift＋Tab は、ふつうの移動のまま
      if (e.code === 'Tab' && !e.shiftKey && !e.altKey && !e.ctrlKey && canOpenMenu()) {
        e.preventDefault();
        if (!e.repeat) menu.press(performance.now());
        return;
      }
      if (menu.visible && (e.code === 'Escape' || e.code === 'Backspace')) {
        if (e.code === 'Escape') menu.set(false);
        else if (!e.repeat) actionsRef.current.nextMenuTab();
        return;
      }
      if (e.code === 'Escape' && settingsRef.current.theaterMode) {
        setSettings((s) => ({ ...s, theaterMode: false }));
        return;
      }
      if ((e.code === 'Escape' || e.code === 'Backspace') && !e.repeat && !keyboard.modified()) return actionsRef.current.pressReady(2);
      const mapping = keyboardMappingRef.current;
      if (controllerRef.current?.isConnected() && !mapping.always) {
        // 鍵盤は休んでいても、始める・戻るの移動にはキーボードも使える
        const lane = laneOfCode(lanes, e.code);
        if (lane && !e.repeat && !e.ctrlKey && !e.metaKey && !playingAny() && !actionsRef.current.pressMenuKey(lane, false)) actionsRef.current.pressReady(lane);
        return;
      }
      // 止まっている間の Enter は、選んでいるボタンを押すために残す
      if (e.code === 'Enter' && !audioRef.current?.isPlaying() && e.target instanceof HTMLButtonElement) return;
      perfMs = normalizeEventTimestamp(e.timeStamp, performance.now());
      // Ctrl も皿に使う。Ctrl＋S や Ctrl＋D でブラウザの機能が出ないように止める
      const playing = audioRef.current?.isPlaying();
      if ((e.ctrlKey || e.metaKey) && !playing) return;
      if (keyboard.down(e.code, e.repeat, perfMs, mapping.sides[settingsRef.current.side], actions)) e.preventDefault();
    };
    const onKeyUp = (e: KeyPress) => {
      if (e.code === 'Tab') menu.release(performance.now());
      perfMs = normalizeEventTimestamp(e.timeStamp, performance.now());
      keyboard.up(e.code, actions);
    };
    const stopKeys = input.listenKeys({ down: onKeyDown, up: onKeyUp });
    window.addEventListener('blur', releaseAllKeyboardLanes);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      stopKeys();
      window.removeEventListener('blur', releaseAllKeyboardLanes);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [menu]);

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
    setBmsChart(next);
    setView('play');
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

  const handleSelectPreset = (presetId: string) => {
    setSelectedPresetId(presetId);
    if (!presetId) return;
    setTargetTags([]);
    setGenConfig((prev) => ({
      ...applyLevelScaling(prev, prev.level, presetId),
      seed: randomSeed(),
    }));
  };

  const changeLevel = (pick: (prev: GeneratorConfig) => GeneratorConfig) => changeChart(() => {
    const seed = randomSeed();
    setGenConfig((prev) => {
      const next = pick(prev);
      return targetTags.length > 0
        ? tallied(configForTraits({ ...next, seed }, next.level, targetTags, wantSlope), targetTags).config
        : { ...rescaleLevelKeepingEdits(next, next.level, selectedPresetId || undefined), seed };
    });
  });
  const handleSelectLevel = (level: DifficultyLevel) => changeLevel((prev) => ({ ...prev, level }));
  const handleSelectCnRange = (cnRange: GeneratorConfig['cnRange']) => changeLevel((prev) => ({ ...prev, cnRange }));

  const toggleMixMode = (mode: MixableMode) => {
    setGenConfig((prev) => {
      const exists = prev.mixModes.includes(mode);
      if (exists && prev.mixModes.length <= 1) return prev;
      return {
        ...prev,
        mixModes: exists ? prev.mixModes.filter((m) => m !== mode) : [...prev.mixModes, mode],
      };
    });
  };

  const handleResizeStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = laneWidth;
    const dir = settings.side === '1P' ? 1 : -1;
    setIsResizing(true);
    const onMove = (ev: PointerEvent) => {
      const nextW = Math.max(220, Math.min(720, Math.round(startW + (ev.clientX - startX) * dir)));
      setSettings((s) => ({ ...s, laneWidth: nextW, laneAuto: false }));
    };
    const onUp = () => {
      setIsResizing(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleImportAudio = async (kind: 'key' | 'scratch', file: File) => {
    if (!audioRef.current) return;
    setAudioError(null);
    try {
      await audioRef.current.loadCustomSound(kind, file);
      await saveCustomSoundFile(kind, file);
      if (kind === 'key') {
        setCustomKeyFileName(file.name);
        setSettings((s) => ({ ...s, keySoundPreset: 'custom', keySoundEnabled: true }));
      } else {
        setCustomScratchFileName(file.name);
        setSettings((s) => ({ ...s, scratchSoundPreset: 'custom', scratchSoundEnabled: true }));
      }
      audioRef.current.playPreview(kind);
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : '音声ファイルの読み込みに失敗しました。');
    }
  };

  const handleDeleteCustomAudio = async (kind: 'key' | 'scratch') => {
    await deleteCustomSoundFile(kind);
    audioRef.current?.clearCustomSound(kind);
    if (kind === 'key') {
      setCustomKeyFileName(null);
      setSettings((s) => ({
        ...s,
        keySoundPreset: s.keySoundPreset === 'custom' ? 'light-click' : s.keySoundPreset,
      }));
    } else {
      setCustomScratchFileName(null);
      setSettings((s) => ({
        ...s,
        scratchSoundPreset: s.scratchSoundPreset === 'custom' ? 'deep-perc' : s.scratchSoundPreset,
      }));
    }
  };

  const handleUploadCoverMedia = async (
    slot: 'sudden' | 'lift',
    file: File
  ) => {
    setMediaError(null);
    try {
      const nextAsset = await saveCoverMedia(slot, file);
      if (slot === 'sudden') {
        disposeCoverMedia(suddenMediaRef.current);
        setSuddenMedia(nextAsset);
      } else {
        disposeCoverMedia(liftMediaRef.current);
        setLiftMedia(nextAsset);
      }
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'メディアの保存に失敗しました。');
    }
  };

  const handleClearCoverMedia = async (slot: 'sudden' | 'lift') => {
    await deleteCoverMedia(slot);
    if (slot === 'sudden') {
      disposeCoverMedia(suddenMediaRef.current);
      setSuddenMedia(null);
    } else {
      disposeCoverMedia(liftMediaRef.current);
      setLiftMedia(null);
    }
  };

  const handleUploadJudgeSkin = async (kind: JudgeKind, file: File) => {
    setMediaError(null);
    try {
      const nextAsset = await saveJudgeSkinImage(kind, file);
      setJudgeSkins((prev) => {
        disposeJudgeSkinAsset(prev[kind]);
        return { ...prev, [kind]: nextAsset };
      });
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : '判定スキンの保存に失敗しました。');
    }
  };

  const handleClearJudgeSkin = async (kind: JudgeKind) => {
    await deleteJudgeSkinImage(kind);
    setJudgeSkins((prev) => {
      disposeJudgeSkinAsset(prev[kind]);
      const next = { ...prev };
      delete next[kind];
      return next;
    });
  };

  const handleSaveCurrentChart = () => {
    const title =
      saveTitle.trim() || `${configLevelLabel(genConfig)}(${configBandLabel(genConfig)}) ${formatTags(traits)} BPM${genConfig.bpm}`;
    const item: SavedChartItem = {
      id: `${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      title: title.slice(0, 60),
      comment: saveComment.trim().slice(0, 140),
      createdAt: new Date().toLocaleDateString('ja-JP'),
      config: { ...genConfig },
      placement: settings.placement,
      placementSeed: settings.placementSeed,
      playbackRate: settings.playbackRate,
    };
    setSavedCharts((prev) => [item, ...prev]);
    setShareFeedback(
      'マイ譜面リストへ保存しました！（配置・速度倍率も含めてホームから復元できます）'
    );
    window.setTimeout(() => setShareFeedback(null), 4000);
  };

  const handleCopyShareCode = async () => {
    const title =
      saveTitle.trim() || `${configLevelLabel(genConfig)}(${configBandLabel(genConfig)}) ${formatTags(traits)} BPM${genConfig.bpm}`;
    const code = encodeShareCode(genConfig, title, saveComment, {
      placement: settings.placement,
      placementSeed: settings.placementSeed,
      playbackRate: settings.playbackRate,
    });
    setGeneratedShareCode(code);
    try {
      await copyText(code);
      setShareFeedback(
        `共有コード（${SHARE_PREFIX}：配置・倍率同梱）を発行し、コピーしました！（${code.length}文字）`
      );
      window.setTimeout(() => setShareFeedback(null), 4000);
    } catch {
      setShareFeedback('下の枠に共有コードを発行しました。全選択してコピーしてください。');
    }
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

  const scratchStats = useMemo(
    () => measureScratchKeys(chart.notes, scratchKeyGroup(chart.config)),
    [chart, infiniteTick]
  );

  const effectiveWhite = computeEffectiveWhite(settings);
  const currentLevelMeta = getLevelMeta(genConfig.level);
  const currentBand = configBandLabel(genConfig);
  const speedGreens = greenRange(chart, liveRate, liveHiSpeed, effectiveWhite);
  const isTheaterActive = settings.theaterMode || (settings.theaterAutoOnPlay && isPlaying);
  const activePlacementInfo = PLACEMENT_OPTIONS.find((p) => p.id === settings.placement);

  const measureText = (
    <Live store={measureStore}>
      {(measure) => `${measure} / ${chart.config.infinite ? '∞' : chart.totalMeasures}`}
    </Live>
  );
  return (
    <div className={`app-shell ${isResizing ? 'resizing' : ''}`}>
      <header className="topbar">
        <div className="topbar-title">
          {view === 'play' && (
            <button className="btn btn-sm" onClick={() => handleLeaveToHome('hub')}>
              ← ホーム
            </button>
          )}
          <span>{APP_NAME}</span>
        </div>
        <div className="topbar-actions">
          {view === 'play' ? (
            <>
              <button
                className="btn"
                onClick={() => handleLeaveToHome('analytics')}
              >
                系統別分析
              </button>
              <button className={`btn ${menuOpen ? 'btn-primary' : ''}`} aria-expanded={menuOpen} onClick={() => menu.set(!menuOpen)}>
                設定 (E1 / Tab)
              </button>
              <button
                className={`btn ${isTheaterActive ? 'btn-primary' : ''}`}
                onClick={() => setSettings((s) => ({ ...s, theaterMode: !s.theaterMode }))}
              >
                {isTheaterActive ? '集中モード解除' : '集中モード'}
              </button>
              <button
                className="btn"
                onClick={switchSide}
              >
                サイド: {settings.side}
              </button>
              <button className="btn" onClick={handleOpenCalibration}>
                オフセット校正
              </button>
              <button className="btn" onClick={() => setShowControllerModal(true)}>
                フェニワン設定
              </button>
              {settings.judgeEnabled && (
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
              <button className="btn btn-primary" onClick={togglePlay}>
                {isPreparing ? '準備中…' : isPausing ? '開始を取りやめる (E3 / Space)' : isPlaying ? '一時停止 (E3 / Space)' : '再生スタート (E3 / Space)'}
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
          settings={settings}
          currentLevel={genConfig.level}
          savedCharts={savedCharts}
          runHistory={runHistory}
          onOpenRun={setSavedRun}
          onPlayBms={handlePlayBms}
          connectedGamepad={connectedGamepad}
          suddenMedia={suddenMedia}
          liftMedia={liftMedia}
          judgeSkins={judgeSkins}
          mediaError={mediaError}
          arena={arena}
          arenaSpec={{ source: { kind: 'generated', config: genConfig }, gaugeType: settings.gaugeType, judgeTiming: settings.judgeTiming }}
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
          <section className="play-section" style={{ [settings.side === '2P' ? 'paddingRight' : 'paddingLeft']: fit.edge }}>
            <PlayHud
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

            <div className="canvas-frame" style={{ width: laneWidth }}>
              <canvas ref={canvasRef} className="playfield-canvas" />
              {(isGenerating || isPreparing) && (
                <div className="chart-busy" role="status">{isGenerating ? '譜面を生成中…' : '準備中…'}</div>
              )}
            </div>
            {settings.judgeEnabled && settings.scoreGraphEnabled && !chart.config.infinite && (
              <ScorePace store={judgeStore} best={bestRun} target={settings.scoreTarget} nowMs={() => audioRef.current?.getCurrentTimeMs() ?? 0} />
            )}

            <div
              className={`resize-handle ${isResizing ? 'active' : ''}`}
              title="左右にドラッグしてレーン幅を調整（ダブルクリックで、画面に合わせた幅に戻す）"
              onPointerDown={handleResizeStart}
              onDoubleClick={() => setSettings((s) => ({ ...s, laneAuto: true }))}
            />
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
          {settings.bestLaneEnabled && startAt === null && <BestLane record={bestOfSong} settings={settings} nowMs={() => audioRef.current?.getCurrentTimeMs() ?? 0} />}
          <OpponentLane arena={arena} settings={settings} nowMs={() => audioRef.current?.getCurrentTimeMs() ?? 0} />
          <section className="control-section" ref={controlSectionRef}>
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
            {isPausing && <p className="panel-sub ready-hint"><strong>まもなく始まります。</strong><span className="kbd">E1</span> <span className="kbd">Tab</span> で設定を開くと、閉じるまで待ちます</p>}
            {!isPlaying && !isPausing && (
              <p className="panel-sub ready-hint">
                <span className="kbd">E1</span> <span className="kbd">Tab</span> 設定（短押しで固定、長押しは押している間だけ）　
                <span className="kbd">白鍵</span> 始める{bmsChart && <>　<span className="kbd">黒鍵</span> 選び直す</>}
              </p>
            )}
          </section>
          {menuOpen && (
          <aside className="settings-overlay" ref={menuRef} aria-label="設定">
            <div className="overlay-head">
              <div className="panel-tabs" role="tablist" aria-label="設定のカテゴリ">
                {menuTabs.map((t) => (
                  <button key={t} role="tab" aria-selected={shownTab === t} className={`panel-tab ${shownTab === t ? 'active' : ''}`} onClick={() => setActiveTab(t)}>{TAB_NAMES[t]}</button>
                ))}
              </div>
              <div className="inline-row">
                <span className="panel-sub"><span className="kbd">E1</span>（ボタン {mapping.e1}）か <span className="kbd">Tab</span>: 閉じる　<span className="kbd">E2</span>（ボタン {mapping.e2}）か <span className="kbd">BackSpace</span>: 次のカテゴリ　<span className="kbd">皿</span>: スクロール</span>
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

            {shownTab === 'basic' && <QuickOptions items={quickItems} speed={<><span className="green">緑 <Live store={greenStore}>{(green) => green}</Live></span>　白 {effectiveWhite}　HS {liveHiSpeed.toFixed(2)}</>} />}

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
                  settings={settings}
                  setSettings={setSettings}
                  dailyStore={dailyStore}
                  continuousStore={continuousStore}
                  setContinuousPlaySec={setContinuousPlaySec}
                />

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

      {playResult && (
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
          onClose={backToReady}
          onChooseAgain={chooseAgain}
          chooseLabel={bmsChart && !room && !attempt ? (pickedFrom === 'songs' ? '難しさを選び直す' : '譜面を選び直す') : '譜面の設定に戻る'}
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
