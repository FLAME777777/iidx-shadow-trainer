import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, PointerEvent as ReactPointerEvent } from 'react';
import './App.css';
import { CalibrationModal } from './components/CalibrationModal';
import type { CalibrationTapHandler } from './components/CalibrationModal';
import { ControllerModal } from './components/ControllerModal';
import { TraitPicker, TraitTagList, formatTags } from './components/ChartTraits';
import { PLACEMENT_OPTIONS } from './components/placementOptions';
import { QuickOptions } from './components/QuickOptions';
import type { QuickItem } from './components/QuickOptions';
import { keyMenu, pressMenu, turnMenu } from './menuInput';
import { HomeView } from './components/HomeView';
import type { HomeTab } from './components/HomeView';
import { InlineNumberInput } from './components/InlineNumberInput';
import { ArrangePanel } from './components/ArrangePanel';
import { KeyLanePicker } from './components/KeyLanePicker';
import { LongNotePicker } from './components/LongNotePicker';
import { NoteColorPanel } from './components/NoteColorPanel';
import { NoteDesignPanel } from './components/NoteDesignPanel';
import { RensaraGapField } from './components/RensaraGapField';
import { RensaraStylePicker } from './components/RensaraStylePicker';
import { BestLane } from './components/BestLane';
import { OpponentLane } from './components/OpponentLane';
import { RandomTrainer } from './components/RandomTrainer';
import type { TournamentAttempt } from './components/TournamentView';
import { ReplayView } from './components/ReplayView';
import { BmsSoundSettings } from './components/BmsSoundSettings';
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
  DRILL_PATTERN_LIST,
  MIXABLE_MODE_LABELS,
  TRAINING_PRESETS,
  appendInfiniteMeasures,
  applyLevelScaling,
  beatToTimeMs,
  computeActualDensityStats,
  generateChart,
  getGachiIntervalInfo,
  rescaleLevelKeepingEdits,
  resolveEffectiveJackGuardMs,
} from './engine/generator';
import type { PlacementProcessor } from './engine/generator';
import { ArenaStandings } from './components/ArenaStandings';
import { PROGRESS_MS } from './engine/arena/protocol';
import { computeChartHash } from './engine/chartHash';
import { useArena } from './useArena';
import { FrameLog } from './engine/frameLog';
import { HoldMenu } from './engine/holdMenu';
import { StartPause } from './engine/startPause';
import { KeyboardInput, codeName, laneOfCode, loadKeyboard, saveKeyboard } from './engine/keyboard';
import type { KeyboardActions, KeyboardMapping } from './engine/keyboard';
import { loadFrameReports, saveFrameReport } from './engine/frameReports';
import { FrameReportNote } from './components/FrameReportNote';
import { buildPlayChart } from './engine/playChart';
import { densestSection } from './engine/arrange';
import { APP_NAME, SHARE_PREFIX, storageKey } from './engine/identity';
import { laneDensityScale } from './engine/keyLanes';
import { startSeedingTables } from './engine/bms/tableLoader';
import { isBmsCn } from './engine/cnBms';
import { DIFFICULTY_LEVELS, configBandLabel, configLevelLabel, getLevelMeta } from './engine/levels';
import { whenSteady } from './engine/steadyFrames';
import { JUDGE_TIMINGS, JUDGE_TIMING_LABELS } from './engine/judge';
import { clampGreen, DENSITY_RANGE, GENERATOR_VERSION } from './engine/limits';
import { measureScratchKeys, scratchKeyGroup } from './engine/scratchKeys';
import {
  JUDGE_OFFSET_MAX,
  JUDGE_OFFSET_MIN,
  RATE_MAX,
  RATE_MIN,
  STEP_UP_MAX,
} from './engine/limits';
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
  ChartMode,
  CnStyle,
  ControllerMapping,
  CountermeasureLaunchSpec,
  CoverMediaAsset,
  DifficultyLevel,
  DrillPatternId,
  GachiDivision,
  GaugeType,
  GeneratorConfig,
  JackMode,
  JudgeKind,
  JudgeLiveSnapshot,
  JudgeSkinAsset,
  BombLevel,
  JudgeStyle,
  KeySoundPreset,
  MixableMode,
  PlacementOption,
  PlayResultPayload,
  PlaySettings,
  ReliefLevel,
  SavedChartItem,
  ScratchRhythmMode,
  ScratchSoundPreset,
  RensaraStyle,
  ScoreTarget,
  ScratchStyle,
  ScratchVisualMode,
  SoflanType,
  StairsDivision,
  TimingDiagnosticsSnapshot,
} from './engine/types';
import { storage } from './platform/storage';

/** 同時に狙える傾向の数。増やすほど1つあたりが薄まり、狙いが外れやすくなる。 */
const MAX_TARGET_TAGS = 3;

type ControlTab = 'basic' | 'generator' | 'display' | 'sound' | 'share';
const TAB_NAMES: Record<ControlTab, string> = { basic: '基本', generator: '譜面・16段階Lv', display: '判定・表示・詳細', sound: 'サウンド・校正', share: '保存・共有コード' };
const GAUGE_ORDER: { id: GaugeType; label: string }[] = [{ id: 'normal', label: 'NORMAL' }, { id: 'hard', label: 'HARD' }, { id: 'ex-hard', label: 'EX-HARD' }];

const MODE_LABELS: { id: ChartMode; label: string }[] = [
  { id: 'randa', label: '16分乱打' },
  { id: 'stairs', label: '階段' },
  { id: 'gachi', label: 'ガチ押し' },
  { id: 'chord', label: '同時押し' },
  { id: 'scratch', label: '皿曲' },
  { id: 'cn', label: 'CN特化' },
  { id: 'sran', label: 'S乱・縦連' },
  { id: 'zure', label: 'ズレ・認識難' },
  { id: 'soflan', label: 'ソフラン' },
  { id: 'axis', label: '軸・トリル' },
  { id: 'drill', label: 'パターン練習' },
  { id: 'mix', label: '総合Mix' },
];

const ALL_MIX_MODES: MixableMode[] = [
  'randa',
  'stairs',
  'gachi',
  'chord',
  'scratch',
  'cn',
  'sran',
  'zure',
  'soflan',
  'axis',
];

/** 選ぶたびに配置の Seed を引き直すもの */
const RANDOM_PLACEMENTS: PlacementOption[] = [
  'random',
  'r-random',
  's-random',
  'h-random',
  's-random-pure',
];

const RATE_PRESETS = [0.7, 0.8, 0.9, 1.0, 1.1, 1.25, 1.5, 2.0];
/** これより長い譜面は、生成の前に「生成中」を画面に出す（小節） */
const LONG_CHART_MEASURES = 128;
const MEASURE_PRESETS = [16, 32, 64, 128, 256, 512, 1024];

const DAILY_PRACTICE_KEY = storageKey('daily-practice-v1');

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function loadDailyPractice(): { date: string; playSec: number; presses: number } {
  const today = todayKey();
  try {
    const raw = storage.getItem(DAILY_PRACTICE_KEY);
    if (!raw) return { date: today, playSec: 0, presses: 0 };
    const parsed = JSON.parse(raw) as { date?: string; playSec?: number; presses?: number };
    if (parsed.date !== today) return { date: today, playSec: 0, presses: 0 };
    return {
      date: today,
      playSec:
        typeof parsed.playSec === 'number' && Number.isFinite(parsed.playSec)
          ? Math.max(0, parsed.playSec)
          : 0,
      presses:
        typeof parsed.presses === 'number' && Number.isFinite(parsed.presses)
          ? Math.max(0, Math.round(parsed.presses))
          : 0,
    };
  } catch {
    return { date: today, playSec: 0, presses: 0 };
  }
}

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
  const dailyStore = useLiveStore(loadDailyPractice);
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

  // 打鍵ごとに変わるので、保存は1秒に1回まで
  useEffect(() => {
    let timer: number | null = null;
    const save = () => {
      timer = null;
      try {
        storage.setItem(DAILY_PRACTICE_KEY, JSON.stringify(dailyStore.get()));
      } catch {
        // 無視
      }
    };
    const flush = () => {
      if (timer === null) return;
      window.clearTimeout(timer);
      save();
    };
    const unsubscribe = dailyStore.subscribe(() => {
      timer ??= window.setTimeout(save, 1000);
    });
    window.addEventListener('pagehide', flush);
    return () => {
      unsubscribe();
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [dailyStore]);

  // 音声の初期化は 40ms ほどかかり、直後は時計も安定しない。再生より前の、最初の操作で済ませる
  useEffect(() => {
    const prepare = () => {
      audioRef.current?.ensureAudioContext();
      window.removeEventListener('pointerdown', prepare);
      window.removeEventListener('keydown', prepare);
    };
    window.addEventListener('pointerdown', prepare);
    window.addEventListener('keydown', prepare);
    return () => {
      window.removeEventListener('pointerdown', prepare);
      window.removeEventListener('keydown', prepare);
    };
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
    const ctx = engine.getAudioContext();
    if (ctx) {
      if (!clockMapRef.current) {
        clockMapRef.current = new ClockMap(ctx, 9);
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
        const ctx = engine.getAudioContext();
        if (ctx) {
          if (!clockMapRef.current) {
            clockMapRef.current = new ClockMap(ctx, 9);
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
    const onKeyDown = (e: KeyboardEvent) => {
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
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Tab') menu.release(performance.now());
      perfMs = normalizeEventTimestamp(e.timeStamp, performance.now());
      keyboard.up(e.code, actions);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', releaseAllKeyboardLanes);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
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

  const handleImportAudio = async (kind: 'key' | 'scratch', e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !audioRef.current) return;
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
    e: ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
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

  const handleUploadJudgeSkin = async (kind: JudgeKind, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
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
      await navigator.clipboard.writeText(code);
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
  const maxMeasureNotes = Math.max(1, ...displayedStats.map((s) => s.total));
  const currentLevelMeta = getLevelMeta(genConfig.level);
  const currentBand = configBandLabel(genConfig);
  const gachiInfo = getGachiIntervalInfo(genConfig.bpm, genConfig.gachiDivision, genConfig.level);
  const speedGreens = greenRange(chart, liveRate, liveHiSpeed, effectiveWhite);
  const isTheaterActive = settings.theaterMode || (settings.theaterAutoOnPlay && isPlaying);
  const activePlacementInfo = PLACEMENT_OPTIONS.find((p) => p.id === settings.placement);

  const gaugeFillClass = (gauge: number, dead: boolean) => dead
    ? 'dead'
    : settings.gaugeType === 'ex-hard'
      ? 'ex-hard'
      : settings.gaugeType === 'hard'
        ? 'hard'
        : gauge >= 80
          ? 'normal-clear'
          : 'normal-low';

  const measureText = (
    <Live store={measureStore}>
      {(measure) => `${measure} / ${chart.config.infinite ? '∞' : chart.totalMeasures}`}
    </Live>
  );
  const loopLeftPct =
    !chart.config.infinite && loopStartMeasure !== null && loopEndMeasure !== null
      ? ((loopStartMeasure - 1) / Math.max(1, chart.totalMeasures)) * 100
      : 0;
  const loopWidthPct =
    !chart.config.infinite && loopStartMeasure !== null && loopEndMeasure !== null
      ? ((loopEndMeasure - loopStartMeasure + 1) / Math.max(1, chart.totalMeasures)) * 100
      : 0;

  const bpmValues = displayedStats.map((s) => s.bpm);
  const minChartBpm = bpmValues.length > 0 ? Math.min(...bpmValues) : genConfig.bpm;
  const maxChartBpm = bpmValues.length > 0 ? Math.max(...bpmValues) : genConfig.bpm;
  const bpmPoints = displayedStats
    .map((stat, idx) => {
      const x = displayedStats.length <= 1 ? 50 : ((idx + 0.5) / displayedStats.length) * 100;
      const ratio =
        maxChartBpm === minChartBpm
          ? 0.5
          : (stat.bpm - minChartBpm) / (maxChartBpm - minChartBpm);
      return `${x.toFixed(2)},${(88 - ratio * 74).toFixed(2)}`;
    })
    .join(' ');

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
          onUploadCoverMedia={(slot, e) => void handleUploadCoverMedia(slot, e)}
          onClearCoverMedia={(slot) => void handleClearCoverMedia(slot)}
          onUploadJudgeSkin={(kind, e) => void handleUploadJudgeSkin(kind, e)}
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
            <div className="hud-column">
              <div className="hud-box">
                <div className="hud-label">BPM / RATE</div>
                <div className="hud-value bpm"><Live store={bpmStore}>{(bpm) => bpm}</Live></div>
                <div className="rate-badge">
                  {liveRate.toFixed(2)}x{' '}
                  {settings.placement !== 'regular' ? `[${activePlacementInfo?.label}]` : ''}
                </div>
              </div>
              <div className="hud-box">
                <div className="hud-label">
                  GREEN {settings.fhs ? `(固定:${settings.greenNumber})` : '(調整中)'}
                </div>
                <div className="hud-value green"><Live store={greenStore}>{(green) => green}</Live></div>
                {speedGreens && <div className="green-range" title="今のハイスピードのまま、いちばん遅い所と、いちばん速い所での緑数字">{speedGreens.min}-{speedGreens.max}</div>}
              </div>
              <div className="hud-box">
                <div className="hud-label">WHITE / HS</div>
                <div className="hud-value white" style={{ fontSize: 19 }}>
                  {effectiveWhite}{' '}
                  <span style={{ color: '#fbbf24', fontSize: 14 }}>
                    ({liveHiSpeed.toFixed(2)})
                  </span>
                </div>
              </div>

              {settings.judgeEnabled && (
                <Live store={judgeStore}>{(liveJudge) => (
                <div className="hud-box">
                  <div className="hud-label">
                    {settings.gaugeType.toUpperCase()} {liveJudge.gaugeDead ? '(DEAD)' : ''}
                  </div>
                  <div
                    className="hud-value small"
                    style={{ color: liveJudge.gaugeDead ? '#f87171' : '#f8fafc' }}
                  >
                    {liveJudge.gauge.toFixed(0)}%{' '}
                    <span style={{ color: '#38bdf8', fontSize: 12 }}>[{liveJudge.djLevel}]</span>
                  </div>
                  <div className="gauge-track">
                    <div
                      className={`gauge-fill ${gaugeFillClass(liveJudge.gauge, liveJudge.gaugeDead)}`}
                      style={{ width: `${liveJudge.gauge}%` }}
                    />
                  </div>
                  <div className="hud-label" style={{ marginTop: 6 }}>
                    EX {liveJudge.exScore} ({(liveJudge.scoreRate * 100).toFixed(1)}%)
                  </div>
                  <div className="judge-mini-grid">
                    <span style={{ color: '#e3eceb' }}>PG:{liveJudge.counts.PGREAT}</span>
                    <span style={{ color: '#e0bd5a' }}>GR:{liveJudge.counts.GREAT}</span>
                    <span style={{ color: '#d8a04c' }}>GD:{liveJudge.counts.GOOD}</span>
                    <span style={{ color: '#c46a4a' }}>
                      BP:{liveJudge.counts.BAD + liveJudge.counts.POOR}
                    </span>
                    <span className="fs-fast">F:{liveJudge.fastCount}</span>
                    <span className="fs-slow">S:{liveJudge.slowCount}</span>
                  </div>
                </div>
                )}</Live>
              )}

              <div className="hud-box">
                <div className="hud-label">
                  {chart.source ? `BMS ${chart.source.level}` : `${currentLevelMeta.shortLabel} (${currentBand})`}
                </div>
                {chart.source && <div className="hud-title">{chart.source.title}</div>}
                <TraitTagList traits={traits} />
                <div className="hud-label" style={{ marginTop: 6 }}>
                  MEASURE
                </div>
                <div className="hud-value small">
                  {measureText}
                </div>
                <div className="hud-label" style={{ marginTop: 6 }}>
                  AVG / PEAK
                </div>
                <div className="hud-value small">
                  {actualDensity.avgDensity} / {actualDensity.peakDensity}
                </div>
                {loopStartMeasure !== null && loopEndMeasure !== null && (
                  <div className="rate-badge" style={{ color: '#38bdf8', marginTop: 4 }}>
                    LOOP #{loopStartMeasure}–#{loopEndMeasure}
                  </div>
                )}
              </div>
            </div>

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
            <div className="theater-mini-strip">
              <div className="theater-mini-row">
                <span>
                  <strong>
                    {chart.source ? chart.source.title : `${currentLevelMeta.shortLabel} (${currentBand})`} / {formatTags(traits)}
                  </strong>{' '}
                  — MEASURE{' '}
                  <span className="mono-accent">
                    {measureText}
                  </span>
                  {loopStartMeasure !== null && loopEndMeasure !== null && (
                    <span className="rate-badge" style={{ marginLeft: 10 }}>
                      LOOP #{loopStartMeasure}–#{loopEndMeasure}
                    </span>
                  )}
                </span>
                {settings.judgeEnabled && (
                  <Live store={judgeStore}>{(liveJudge) => (
                  <span className="mono-accent">
                    {settings.gaugeType.toUpperCase()} {liveJudge.gauge.toFixed(0)}%
                    {liveJudge.gaugeDead ? ' [DEAD・完走継続]' : ''} ／ EX {liveJudge.exScore} (
                    {liveJudge.djLevel}) ／{' '}
                    <span className="fs-fast">F:{liveJudge.fastCount}</span>{' '}
                    <span className="fs-slow">S:{liveJudge.slowCount}</span>
                  </span>
                  )}</Live>
                )}
              </div>
              {!chart.config.infinite && (
                <div className="theater-progress-track">
                  {loopWidthPct > 0 && (
                    <div
                      className="theater-loop-mark"
                      style={{ left: `${loopLeftPct}%`, width: `${loopWidthPct}%` }}
                    />
                  )}
                  <Live store={measureStore}>
                    {(measure) => (
                      <div
                        className="theater-progress-fill"
                        style={{ width: `${Math.min(100, (measure / Math.max(1, chart.totalMeasures)) * 100)}%` }}
                      />
                    )}
                  </Live>
                </div>
              )}
            </div>
          )}
          {settings.bestLaneEnabled && startAt === null && <BestLane record={bestOfSong} settings={settings} nowMs={() => audioRef.current?.getCurrentTimeMs() ?? 0} />}
          <OpponentLane arena={arena} settings={settings} nowMs={() => audioRef.current?.getCurrentTimeMs() ?? 0} />
          <section className="control-section" ref={controlSectionRef}>
            <div className="panel" style={{ padding: '10px 14px' }}>
              <div className="panel-header" style={{ marginBottom: 6 }}>
                <h2 className="panel-title">
                  小節別ノーツ分布 ＆ BPM推移
                  <span className="panel-sub" style={{ marginLeft: 10 }}>
                    実測 平均 {actualDensity.avgDensity} n/s ／ 瞬間最大 {actualDensity.peakDensity} n/s
                  </span>
                </h2>
                <div className="legend">
                  <span>
                    <i className="legend-dot" style={{ background: '#f1f5f9' }} />
                    通常
                  </span>
                  <span>
                    <i className="legend-dot" style={{ background: '#3b82f6' }} />
                    CN
                  </span>
                  <span>
                    <i className="legend-dot" style={{ background: '#ef4444' }} />
                    皿
                  </span>
                  <span style={{ color: '#4ade80' }}>
                    ━ BPM ({Math.round(minChartBpm * liveRate)}
                    {maxChartBpm !== minChartBpm ? `–${Math.round(maxChartBpm * liveRate)}` : ''})
                  </span>
                </div>
              </div>

              <div className="histogram-wrap">
                <div className="histogram-stage">
                  <div className="histogram-bars">
                    {displayedStats.map((stat) => {
                      const totalPct = (stat.total / maxMeasureNotes) * 100;
                      const normalPct = stat.total ? (stat.normal / stat.total) * totalPct : 0;
                      const cnPct = stat.total ? (stat.cn / stat.total) * totalPct : 0;
                      const scratchPct = stat.total ? (stat.scratch / stat.total) * totalPct : 0;
                      const inLoop =
                        loopStartMeasure !== null &&
                        (loopEndMeasure !== null
                          ? stat.measure >= loopStartMeasure && stat.measure <= loopEndMeasure
                          : stat.measure === loopStartMeasure);
                      return (
                        <Live key={stat.measure} store={measureStore} pick={(m) => m === stat.measure}>{(isCurrent) => (
                        <div
                          className={`hist-bar-col ${isCurrent ? 'current' : ''} ${
                            inLoop ? 'in-loop' : ''
                          }`}
                          title={`#${stat.measure}小節 [BPM${stat.bpm}]: 計${stat.total} (通常${stat.normal} / CN${stat.cn} / 皿${stat.scratch})`}
                          onClick={() => handleBarClick(stat.measure)}
                        >
                          {scratchPct > 0 && (
                            <div className="hist-seg scratch" style={{ height: `${scratchPct}%` }} />
                          )}
                          {cnPct > 0 && (
                            <div className="hist-seg cn" style={{ height: `${cnPct}%` }} />
                          )}
                          {normalPct > 0 && (
                            <div className="hist-seg normal" style={{ height: `${normalPct}%` }} />
                          )}
                        </div>
                        )}</Live>
                      );
                    })}
                  </div>
                  {displayedStats.length > 0 && (
                    <svg className="bpm-overlay" viewBox="0 0 100 100" preserveAspectRatio="none">
                      <polyline
                        fill="none"
                        stroke="#4ade80"
                        strokeWidth="2.2"
                        vectorEffect="non-scaling-stroke"
                        points={bpmPoints}
                      />
                    </svg>
                  )}
                </div>
              </div>

              <div className="loop-bar">
                <div className="inline-row">
                  <button
                    className={`pill ${!loopSelectMode ? 'active' : ''}`}
                    style={{ padding: '2px 8px', fontSize: 11 }}
                    onClick={() => setLoopSelectMode(false)}
                  >
                    クリック: ジャンプ
                  </button>
                  <button
                    className={`pill ${loopSelectMode ? 'active' : ''}`}
                    style={{ padding: '2px 8px', fontSize: 11 }}
                    onClick={() => setLoopSelectMode(true)}
                  >
                    クリック: A-Bループ指定
                  </button>
                  {(loopStartMeasure !== null || loopEndMeasure !== null) && (
                    <button
                      className="btn btn-sm"
                      style={{ padding: '2px 8px', fontSize: 11 }}
                      onClick={() => {
                        setLoopStartMeasure(null);
                        setLoopEndMeasure(null);
                      }}
                    >
                      ループ解除
                    </button>
                  )}
                </div>
                <span>
                  {loopStartMeasure !== null && loopEndMeasure !== null
                    ? `A-Bループ有効: #${loopStartMeasure} 〜 #${loopEndMeasure} 小節を反復`
                    : loopStartMeasure !== null
                      ? `始点 #${loopStartMeasure} を選択中 → 終点の小節をクリック`
                      : loopSelectMode
                        ? '棒グラフ上の2小節をクリックして区間ループ指定'
                        : '棒をクリックで再生位置を移動'}
                </span>
              </div>
            </div>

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
              <div className="bms-now">
                <span>
                  <strong>{bmsChart.source.title}</strong> <span className="panel-sub">{bmsChart.source.artist}</span>
                </span>
                {bmsChart.source.practiceOf && <span className="panel-sub">元の譜面のノーツは使わず、傾向と統計の値だけから新しく合成した練習譜面です。手拍子と皿の音で流れます。</span>}
                <Live store={bmsSoundStatus}>{(text) => <span className="panel-sub" role="status">{text}</span>}</Live>
                {!bmsChart.source.practiceOf && <BmsSoundSettings settings={settings} onChange={(patch) => setSettings((s) => ({ ...s, ...patch }))} />}
                <div className="inline-row">
                  {PLACEMENT_OPTIONS.map((o) => (
                    <button
                      key={o.id}
                      className={`pill ${settings.placement === o.id ? 'active' : ''}`}
                      disabled={arena.state.room?.phase === 'playing'}
                      onClick={() => setSettings((s) => ({ ...s, placement: o.id, placementSeed: RANDOM_PLACEMENTS.includes(o.id) ? randomSeed() : s.placementSeed }))}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
                {drawPlacement && <div className="panel-sub">大会の挑戦中です。並びは自動で決まり、やり直すたびに次の配置になります。</div>}
                {settings.placement === 'random' && !drawPlacement && arena.state.room?.phase !== 'playing' && (
                  <RandomTrainer config={chart.config} seed={settings.placementSeed} onSeed={(seed) => setSettings((s) => ({ ...s, placementSeed: seed }))} />
                )}
                <div className="inline-row">
                  <button className="btn btn-sm" onClick={() => handleLeaveToHome(pickedFrom)}>選曲に戻る</button>
                  <button className="btn btn-sm" onClick={() => setBmsChart(null)}>生成した譜面に戻る</button>
                </div>
              </div>
            )}

            {shownTab === 'basic' && <QuickOptions items={quickItems} speed={<><span className="green">緑 <Live store={greenStore}>{(green) => green}</Live></span>　白 {effectiveWhite}　HS {liveHiSpeed.toFixed(2)}</>} />}

            {shownTab === 'generator' && !bmsChart && (
              <div className="panel">
                <div className="panel-header">
                  <h2 className="panel-title">鍛えたい傾向 × 16段階練習強度（参考帯域）</h2>
                  <div className="inline-row">
                    <span className="panel-sub">Seed:</span>
                    <input
                      type="number"
                      className="num-input"
                      value={genConfig.seed}
                      onChange={(e) =>
                        setGenConfig((c) => ({ ...c, seed: Number(e.target.value) || 0 }))
                      }
                    />
                    <button
                      className="btn btn-primary"
                      onClick={rerollChart}
                    >
                      新譜面生成
                    </button>
                  </div>
                </div>

                <TraitPicker
                  targets={targetTags}
                  wantSlope={wantSlope}
                  traits={traits}
                  config={genConfig}
                  side={settings.side}
                  scratchStats={scratchStats}
                  onScratchKeysChange={changeKeySettings}
                  onRensaraStylesChange={changeRensaraStyles}
                  maxTargets={MAX_TARGET_TAGS}
                  onToggle={toggleTargetTag}
                  onSlopeChange={changeSlope}
                />

                <KeyLanePicker
                  config={genConfig}
                  side={settings.side}
                  onLanesChange={(keyLanes) => changeKeySettings({ keyLanes })}
                  onEvenChange={(even) =>
                    setGenConfig((c) => ({ ...c, evenKeys: even ? true : undefined }))
                  }
                />

                {(genConfig.cnEnabled ||
                  genConfig.rensaraOverlay ||
                  [genConfig.mode, ...(genConfig.mode === 'mix' ? genConfig.mixModes : [])].some(
                    (m) => m === 'cn' || m === 'scratch'
                  )) && (
                  <LongNotePicker config={genConfig} notes={chart.notes} onChange={setGenConfig} />
                )}

                {[genConfig.mode, ...(genConfig.mode === 'mix' ? genConfig.mixModes : [])].includes('sran') && (
                  <div className="sub-options">
                    <span className="inline-row" style={{ gap: 6 }}>
                      <span className="panel-sub">縦連の長さ:</span>
                      {([undefined, 'long'] as const).map((jackRun) => (
                        <button
                          key={jackRun ?? 'normal'}
                          className={`pill ${genConfig.jackRun === jackRun ? 'active' : ''}`}
                          style={{ padding: '4px 10px', fontSize: 12 }}
                          onClick={() => {
                            const next = { ...genConfig, jackRun };
                            if (!jackRun) delete next.jackRun;
                            setGenConfig(next);
                          }}
                        >
                          {jackRun ? '長い縦連も出す（8連まで）' : '4連まで'}
                        </button>
                      ))}
                    </span>
                  </div>
                )}

                <div className="info-hint" style={{ marginBottom: 6, color: '#cbd5e1' }}>
                  選択中: <strong>{configLevelLabel(genConfig)}（{currentBand} 前後の実譜面を参考にした独自の強度）</strong>
                </div>

                {genConfig.mode === 'cn' && (
                  <div className="inline-row" style={{ gap: 6, marginBottom: 6 }} role="group" aria-label="CN のレベルの範囲">
                    <span className="panel-sub">CN のレベルの範囲:</span>
                    {([undefined, 'bms'] as const).map((range) => (
                      <button
                        key={range ?? 'iidx'}
                        className={`pill ${genConfig.cnRange === range ? 'active' : ''}`}
                        aria-pressed={genConfig.cnRange === range}
                        style={{ padding: '4px 10px', fontSize: 12 }}
                        onClick={() => handleSelectCnRange(range)}
                      >
                        {range ? 'BMS（LN ◆10〜25）' : 'IIDX（☆5〜12）'}
                      </button>
                    ))}
                  </div>
                )}

                <div className="level-strip-16">
                  {DIFFICULTY_LEVELS.map((meta) => (
                    <button
                      key={meta.level}
                      title={`${meta.shortLabel}（参考: ${configBandLabel(genConfig, meta.level)}）`}
                      className={`level-btn-rich tier-${meta.tier} ${
                        genConfig.level === meta.level ? 'active' : ''
                      }`}
                      onClick={() => handleSelectLevel(meta.level)}
                    >
                      <span className="lv-num">{meta.shortLabel}</span>
                      <span className="lv-tag">{configBandLabel(genConfig, meta.level)}</span>
                    </button>
                  ))}
                </div>

                <div
                  className="sub-options"
                  style={{
                    marginTop: 0,
                    marginBottom: 12,
                    paddingTop: 8,
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: 8,
                  }}
                >
                  <div className="inline-row">
                    <span className="panel-sub">配置オプション:</span>
                    {PLACEMENT_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        title={opt.desc}
                        className={`pill ${settings.placement === opt.id ? 'active' : ''}`}
                        style={{ padding: '3px 8px', fontSize: 11 }}
                        onClick={() =>
                          setSettings((s) => ({
                            ...s,
                            placement: opt.id,
                            placementSeed: RANDOM_PLACEMENTS.includes(opt.id)
                              ? randomSeed()
                              : s.placementSeed,
                          }))
                        }
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  {drawPlacement && <div className="panel-sub">大会の挑戦中です。並びは自動で決まり、やり直すたびに次の配置になります。</div>}
                  {settings.placement === 'random' && !drawPlacement && <RandomTrainer config={chart.config} seed={settings.placementSeed} onSeed={(seed) => setSettings((s) => ({ ...s, placementSeed: seed }))} />}
                  <div className="inline-row">
                    <span className="panel-sub">速度倍率:</span>
                    {RATE_PRESETS.map((r) => (
                      <button
                        key={r}
                        className={`pill ${Math.abs(settings.playbackRate - r) < 0.01 ? 'active' : ''}`}
                        style={{ padding: '3px 7px', fontSize: 11 }}
                        onClick={() => setSettings((s) => ({ ...s, playbackRate: r }))}
                      >
                        {r.toFixed(2)}x
                      </button>
                    ))}
                    <span className="info-hint" style={{ marginLeft: 6 }}>
                      {activePlacementInfo?.desc}
                    </span>
                  </div>
                </div>

                <div className="controls-grid">
                  {genConfig.mode !== 'soflan' ? (
                    <div className="field">
                      <div className="field-head">
                        <span>基準BPM（実効 {Math.round(genConfig.bpm * liveRate)}）</span>
                        <InlineNumberInput
                          value={genConfig.bpm}
                          min={60}
                          max={360}
                          step={1}
                          onChange={(v) => setGenConfig((c) => ({ ...c, bpm: v }))}
                        />
                      </div>
                      <input
                        type="range"
                        min={80}
                        max={340}
                        step={1}
                        value={Math.max(80, Math.min(340, genConfig.bpm))}
                        onChange={(e) =>
                          setGenConfig((c) => ({ ...c, bpm: Number(e.target.value) }))
                        }
                      />
                    </div>
                  ) : (
                    <div className="field">
                      <div className="field-head">
                        <span>ソフラン BPM範囲（最小 → 最大）</span>
                        <span className="field-val">
                          {genConfig.soflanMinBpm} → {genConfig.soflanMaxBpm}
                        </span>
                      </div>
                      <div className="inline-row">
                        <InlineNumberInput
                          value={genConfig.soflanMinBpm}
                          min={60}
                          max={300}
                          step={1}
                          width={74}
                          onChange={(v) => setGenConfig((c) => ({ ...c, soflanMinBpm: v }))}
                        />
                        <span className="panel-sub">→</span>
                        <InlineNumberInput
                          value={genConfig.soflanMaxBpm}
                          min={60}
                          max={340}
                          step={1}
                          width={74}
                          onChange={(v) => setGenConfig((c) => ({ ...c, soflanMaxBpm: v }))}
                        />
                      </div>
                    </div>
                  )}

                  {genConfig.mode === 'chord' ? (
                    <div className="field">
                      <div className="field-head">
                        <span>平均同時押し数（8分主体）</span>
                        <InlineNumberInput
                          value={genConfig.chordAvgCount}
                          min={2.0}
                          max={6.0}
                          step={0.1}
                          decimals={1}
                          unit="個"
                          onChange={(v) => setGenConfig((c) => ({ ...c, chordAvgCount: v }))}
                        />
                      </div>
                      <input
                        type="range"
                        min={2.0}
                        max={6.0}
                        step={0.1}
                        value={genConfig.chordAvgCount}
                        onChange={(e) =>
                          setGenConfig((c) => ({ ...c, chordAvgCount: Number(e.target.value) }))
                        }
                      />
                    </div>
                  ) : (
                    <div className="field">
                      <div className="field-head">
                        <span>
                          目標平均密度（緩急ウェーブ付き）
                          {genConfig.keyLanes &&
                            `※鍵盤の数に合わせ約${Math.round(laneDensityScale(genConfig) * 100)}%に調整`}
                        </span>
                        <InlineNumberInput
                          value={genConfig.density}
                          min={DENSITY_RANGE.min}
                          max={DENSITY_RANGE.max}
                          step={0.5}
                          decimals={1}
                          unit="n/s"
                          onChange={(v) => setGenConfig((c) => ({ ...c, density: v }))}
                        />
                      </div>
                      <input
                        type="range"
                        min={DENSITY_RANGE.min}
                        max={DENSITY_RANGE.max}
                        step={0.5}
                        value={genConfig.density}
                        onChange={(e) =>
                          setGenConfig((c) => ({ ...c, density: Number(e.target.value) }))
                        }
                      />
                    </div>
                  )}

                  <div className="field" style={{ gridColumn: '1 / -1' }}>
                    <div className="field-head">
                      <span>生成小節数（上限1024 ／ 無限対応）</span>
                      <span className="field-val">
                        {genConfig.infinite ? '無限モード ON' : `${genConfig.measures} 小節`}
                      </span>
                    </div>
                    <div className="inline-row">
                      <label className="toggle-chip">
                        <input
                          type="checkbox"
                          checked={genConfig.infinite}
                          onChange={(e) =>
                            setGenConfig((c) => ({ ...c, infinite: e.target.checked }))
                          }
                        />
                        無限モード
                      </label>
                      <InlineNumberInput
                        value={genConfig.measures}
                        min={4}
                        max={1024}
                        step={1}
                        width={76}
                        unit="小節"
                        disabled={genConfig.infinite}
                        onChange={(v) => setGenConfig((c) => ({ ...c, measures: v }))}
                      />
                      {MEASURE_PRESETS.map((m) => (
                        <button
                          key={m}
                          className="btn"
                          disabled={genConfig.infinite}
                          style={{ padding: '4px 8px', fontSize: 11 }}
                          onClick={() => setGenConfig((c) => ({ ...c, measures: m }))}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <ArrangePanel
                  config={genConfig}
                  side={settings.side}
                  section={
                    loopStartMeasure !== null && loopEndMeasure !== null
                      ? { start: loopStartMeasure, end: loopEndMeasure }
                      : null
                  }
                  onChange={(arrange) => setGenConfig((c) => ({ ...c, arrange }))}
                  onSelectSection={() => {
                    const section = densestSection(chart.measureStats);
                    setLoopStartMeasure(section?.start ?? null);
                    setLoopEndMeasure(section?.end ?? null);
                  }}
                  onClearSection={() => {
                    setLoopStartMeasure(null);
                    setLoopEndMeasure(null);
                  }}
                  onReplace={() =>
                    setSettings((s) => ({
                      ...s,
                      placement: RANDOM_PLACEMENTS.includes(s.placement) ? s.placement : 'random',
                      placementSeed: randomSeed(),
                    }))
                  }
                />

                <details className="recipe-details">
                  <summary>詳細設定（プリセット・生成部品を直接選ぶ）</summary>
                  <div className="preset-bar">
                    <span className="panel-sub" style={{ fontWeight: 700, color: '#38bdf8' }}>
                      練習プリセット:
                    </span>
                    <select
                      className="preset-select"
                      value={selectedPresetId}
                      onChange={(e) => handleSelectPreset(e.target.value)}
                    >
                      <option value="">-- プリセットを選んでレベルと連動 --</option>
                      {TRAINING_PRESETS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="mode-pills">
                    {MODE_LABELS.map((m) => (
                      <button
                        key={m.id}
                        className={`pill ${genConfig.mode === m.id ? 'active' : ''}`}
                        onClick={() => {
                          setSelectedPresetId('');
                          setTargetTags([]);
                          setGenConfig((c) => ({ ...c, mode: m.id }));
                        }}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {genConfig.mode === 'gachi' && (
                    <div
                      className="sub-options"
                      style={{ flexDirection: 'column', alignItems: 'flex-start' }}
                    >
                      <div className="inline-row">
                        <span className="panel-sub">腕押し間隔:</span>
                        {(
                          [
                            { id: 'auto', label: '自動（4分〜16分・安全下限付き）' },
                            { id: 8, label: '8分' },
                            { id: 12, label: '12分' },
                            { id: 16, label: '16分' },
                          ] as { id: GachiDivision; label: string }[]
                        ).map((gd) => (
                          <button
                            key={String(gd.id)}
                            className={`pill ${genConfig.gachiDivision === gd.id ? 'active' : ''}`}
                            style={{ padding: '4px 10px', fontSize: 12 }}
                            onClick={() => setGenConfig((c) => ({ ...c, gachiDivision: gd.id }))}
                          >
                            {gd.label}
                          </button>
                        ))}
                        <label className="toggle-chip">
                          <input
                            type="checkbox"
                            checked={genConfig.gachiSran}
                            onChange={(e) =>
                              setGenConfig((c) => ({ ...c, gachiSran: e.target.checked }))
                            }
                          />
                          縦連混入（腕押し標準）ON
                        </label>
                      </div>
                      <div className="info-hint">
                        実効間隔: <strong>{gachiInfo.div}分音符</strong>（
                        <strong>{(gachiInfo.intervalMs / liveRate).toFixed(1)} ms</strong> ≒ BPM{' '}
                        <strong>{Math.round(gachiInfo.equiv16thBpm * liveRate)}</strong> の16分 ／
                        BPM <strong>{Math.round(gachiInfo.equiv8thBpm * liveRate)}</strong> の8分・1打平均{' '}
                        <strong>
                          {Math.min(
                            currentLevelMeta.gachiMaxSimul,
                            (genConfig.density * gachiInfo.intervalMs) / 1000
                          ).toFixed(1)}
                          個
                        </strong>
                        ）
                      </div>
                      {gachiInfo.belowMinWarning && (
                        <div className="error-text" style={{ marginTop: 2 }}>
                          ※ 現在の分割設定は Lv.{genConfig.level} の推奨下限（{gachiInfo.minAllowedMs}ms）より短い間隔です。BPMを下げるか「自動」を推奨します。
                        </div>
                      )}
                    </div>
                  )}

                  {genConfig.mode === 'drill' && (
                    <div
                      className="sub-options"
                      style={{ flexDirection: 'column', alignItems: 'flex-start' }}
                    >
                      <div className="inline-row">
                        <span className="panel-sub">反復パターン:</span>
                        <label className="toggle-chip" style={{ marginLeft: 8 }}>
                          <input
                            type="checkbox"
                            checked={genConfig.drillMirrorAlternate}
                            onChange={(e) =>
                              setGenConfig((c) => ({
                                ...c,
                                drillMirrorAlternate: e.target.checked,
                              }))
                            }
                          />
                          2小節ごとに自動で左右反転（両手均等練習）
                        </label>
                      </div>
                      <div className="mix-chip-grid">
                        {DRILL_PATTERN_LIST.map((d) => (
                          <button
                            key={d.id}
                            title={d.desc}
                            className={`mix-chip ${genConfig.drillPattern === d.id ? 'selected' : ''}`}
                            onClick={() =>
                              setGenConfig((c) => ({ ...c, drillPattern: d.id as DrillPatternId }))
                            }
                          >
                            {d.label}
                          </button>
                        ))}
                      </div>
                      <div className="info-hint">
                        {DRILL_PATTERN_LIST.find((d) => d.id === genConfig.drillPattern)?.desc}
                      </div>
                    </div>
                  )}

                  {genConfig.mode === 'cn' && (
                    <div
                      className="sub-options"
                      style={{ flexDirection: 'column', alignItems: 'flex-start' }}
                    >
                      <div className="inline-row">
                        <span className="panel-sub">CNタイプ:</span>
                        {(
                          [
                            { id: 'hold-and-tap', label: '拘束＋鍵盤処理' },
                            { id: 'complex-swap', label: '複雑入れ替え' },
                            { id: 'mixed', label: '混合（2小節切替）' },
                          ] as { id: CnStyle; label: string }[]
                        ).map((cs) => (
                          <button
                            key={cs.id}
                            className={`pill ${genConfig.cnStyle === cs.id ? 'active' : ''}`}
                            style={{ padding: '4px 10px', fontSize: 12 }}
                            onClick={() => setGenConfig((c) => ({ ...c, cnStyle: cs.id }))}
                          >
                            {cs.label}
                          </button>
                        ))}
                        <span className="panel-sub" style={{ marginLeft: 6 }}>
                          最大本数:
                        </span>
                        {([1, 2, 3] as const).map((cnt) => (
                          <button
                            key={cnt}
                            className={`pill ${genConfig.cnMaxHolds === cnt ? 'active' : ''}`}
                            style={{ padding: '4px 9px', fontSize: 12 }}
                            onClick={() => setGenConfig((c) => ({ ...c, cnMaxHolds: cnt }))}
                          >
                            {cnt}本
                          </button>
                        ))}
                      </div>
                      <div className="info-hint">
                        {isBmsCn(genConfig)
                          ? 'BMS の範囲では、3本を選ぶと Lv.8 までは4本、Lv.9 からは5本まで同時に押さえます。'
                          : 'Lv.1〜4 は1本、Lv.5〜13 は2本、Lv.14 以上は3本まで同時に押さえます。'}
                      </div>
                    </div>
                  )}

                  {genConfig.mode === 'scratch' && (
                    <div
                      className="sub-options"
                      style={{ flexDirection: 'column', alignItems: 'flex-start' }}
                    >
                      <div className="inline-row">
                        <span className="panel-sub">皿タイプ:</span>
                        {(
                          [
                            { id: 'complex', label: '散らした皿（裏皿・2〜3枚皿）' },
                            { id: 'rensara', label: '連皿特化' },
                          ] as { id: ScratchStyle; label: string }[]
                        ).map((st) => (
                          <button
                            key={st.id}
                            className={`pill ${genConfig.scratchStyle === st.id ? 'active' : ''}`}
                            style={{ padding: '4px 10px', fontSize: 12 }}
                            onClick={() => setGenConfig((c) => ({ ...c, scratchStyle: st.id }))}
                          >
                            {st.label}
                          </button>
                        ))}
                      </div>
                      <div className="inline-row">
                        <span className="panel-sub">皿リズム地帯:</span>
                        {(
                          [
                            { id: '16', label: '16分地帯' },
                            { id: '12', label: '12分地帯' },
                            { id: '24', label: '24分地帯' },
                            { id: 'musical-mix', label: 'おまかせ' },
                          ] as { id: ScratchRhythmMode; label: string }[]
                        ).map((rh) => (
                          <button
                            key={rh.id}
                            className={`pill ${genConfig.scratchRhythm === rh.id ? 'active' : ''}`}
                            style={{ padding: '4px 10px', fontSize: 12 }}
                            onClick={() => setGenConfig((c) => ({ ...c, scratchRhythm: rh.id }))}
                          >
                            {rh.label}
                          </button>
                        ))}
                      </div>
                      {genConfig.scratchStyle === 'rensara' && targetTags.length === 0 && (
                        <RensaraStylePicker config={genConfig} onChange={changeRensaraStyles} />
                      )}
                      {genConfig.scratchStyle === 'rensara' && (
                        <RensaraGapField
                          config={genConfig}
                          rate={liveRate}
                          onChange={(scratchMinGapMs) =>
                            setGenConfig((c) => ({ ...c, scratchMinGapMs }))
                          }
                        />
                      )}
                    </div>
                  )}

                  {genConfig.mode === 'stairs' && (
                    <div className="sub-options">
                      <span className="panel-sub">階段間隔:</span>
                      {(
                        [
                          { id: 12, label: '12分' },
                          { id: 16, label: '16分' },
                          { id: 24, label: '24分' },
                          { id: 32, label: '32分' },
                          { id: 'mix', label: '16/24分混合' },
                        ] as { id: StairsDivision; label: string }[]
                      ).map((div) => (
                        <button
                          key={String(div.id)}
                          className={`pill ${genConfig.stairsDivision === div.id ? 'active' : ''}`}
                          style={{ padding: '4px 10px', fontSize: 12 }}
                          onClick={() => setGenConfig((c) => ({ ...c, stairsDivision: div.id }))}
                        >
                          {div.label}
                        </button>
                      ))}
                      <label className="toggle-chip">
                        <input
                          type="checkbox"
                          checked={genConfig.stairsTurn}
                          onChange={(e) =>
                            setGenConfig((c) => ({ ...c, stairsTurn: e.target.checked }))
                          }
                        />
                        折り返し
                      </label>
                      <label className="toggle-chip">
                        <input
                          type="checkbox"
                          checked={genConfig.stairsRandomize}
                          onChange={(e) =>
                            setGenConfig((c) => ({ ...c, stairsRandomize: e.target.checked }))
                          }
                        />
                        ランダム崩し
                      </label>
                    </div>
                  )}

                  {genConfig.mode === 'zure' && (
                    <div className="sub-options">
                      <span className="panel-sub">微ズレ間隔:</span>
                      {([24, 32, 48] as const).map((div) => (
                        <button
                          key={div}
                          className={`pill ${genConfig.zureDivision === div ? 'active' : ''}`}
                          style={{ padding: '4px 10px', fontSize: 12 }}
                          onClick={() => setGenConfig((c) => ({ ...c, zureDivision: div }))}
                        >
                          {div}分
                        </button>
                      ))}
                      <span className="panel-sub">混入率:</span>
                      <InlineNumberInput
                        value={Math.round(genConfig.zureRate * 100)}
                        min={5}
                        max={50}
                        step={2}
                        width={54}
                        unit="%"
                        onChange={(v) =>
                          setGenConfig((c) => ({ ...c, zureRate: Number((v / 100).toFixed(2)) }))
                        }
                      />
                      <input
                        type="range"
                        min={0.05}
                        max={0.5}
                        step={0.02}
                        value={genConfig.zureRate}
                        onChange={(e) =>
                          setGenConfig((c) => ({ ...c, zureRate: Number(e.target.value) }))
                        }
                      />
                    </div>
                  )}

                  {genConfig.mode === 'soflan' && (
                    <div className="sub-options">
                      <span className="panel-sub">加速タイプ:</span>
                      {(
                        [
                          { id: 'step-up', label: '段階加速' },
                          { id: 'rapid-ramp', label: '急勾配加速' },
                          { id: 'sudden-shift', label: '急加減速' },
                        ] as { id: SoflanType; label: string }[]
                      ).map((t) => (
                        <button
                          key={t.id}
                          className={`pill ${genConfig.soflanType === t.id ? 'active' : ''}`}
                          style={{ padding: '4px 10px', fontSize: 12 }}
                          onClick={() => setGenConfig((c) => ({ ...c, soflanType: t.id }))}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {genConfig.mode === 'axis' && (
                    <div className="sub-options">
                      <span className="panel-sub">軸本数:</span>
                      {([1, 2] as const).map((cnt) => (
                        <button
                          key={cnt}
                          className={`pill ${genConfig.axisCount === cnt ? 'active' : ''}`}
                          style={{ padding: '4px 10px', fontSize: 12 }}
                          onClick={() => setGenConfig((c) => ({ ...c, axisCount: cnt }))}
                        >
                          {cnt}本
                        </button>
                      ))}
                      <span className="panel-sub">軸間隔:</span>
                      {([8, 16] as const).map((div) => (
                        <button
                          key={div}
                          className={`pill ${genConfig.axisDivision === div ? 'active' : ''}`}
                          style={{ padding: '4px 10px', fontSize: 12 }}
                          onClick={() => setGenConfig((c) => ({ ...c, axisDivision: div }))}
                        >
                          {div}分
                        </button>
                      ))}
                      <span className="panel-sub">トリル/デニム率:</span>
                      <InlineNumberInput
                        value={Math.round(genConfig.axisTrillRate * 100)}
                        min={0}
                        max={80}
                        step={5}
                        width={54}
                        unit="%"
                        onChange={(v) =>
                          setGenConfig((c) => ({ ...c, axisTrillRate: Number((v / 100).toFixed(2)) }))
                        }
                      />
                      <input
                        type="range"
                        min={0}
                        max={0.8}
                        step={0.05}
                        value={genConfig.axisTrillRate}
                        onChange={(e) =>
                          setGenConfig((c) => ({ ...c, axisTrillRate: Number(e.target.value) }))
                        }
                      />
                    </div>
                  )}

                  {genConfig.mode === 'mix' && (
                    <div
                      className="sub-options"
                      style={{ flexDirection: 'column', alignItems: 'flex-start' }}
                    >
                      <div className="inline-row">
                        <span className="panel-sub">切替区間:</span>
                        {([2, 4, 8] as const).map((blk) => (
                          <button
                            key={blk}
                            className={`pill ${genConfig.mixBlockMeasures === blk ? 'active' : ''}`}
                            style={{ padding: '4px 10px', fontSize: 12 }}
                            onClick={() => setGenConfig((c) => ({ ...c, mixBlockMeasures: blk }))}
                          >
                            {blk}小節ごと
                          </button>
                        ))}
                      </div>
                      <div className="mix-chip-grid">
                        {ALL_MIX_MODES.map((m) => (
                          <button
                            key={m}
                            className={`mix-chip ${genConfig.mixModes.includes(m) ? 'selected' : ''}`}
                            onClick={() => toggleMixMode(m)}
                          >
                            {MIXABLE_MODE_LABELS[m]}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </details>
              </div>
            )}

            {shownTab === 'display' && (
              <div className="home-stack">
                <div className="panel">
                  <div className="panel-header">
                    <h2 className="panel-title">打鍵判定・仮想ゲージ（完走保証）・判定文字スキン</h2>
                    <label className="toggle-chip">
                      <input
                        type="checkbox"
                        checked={settings.judgeEnabled}
                        onChange={(e) =>
                          setSettings((s) => ({ ...s, judgeEnabled: e.target.checked }))
                        }
                      />
                      打鍵判定 ON
                    </label>
                  </div>

                  <div className="inline-row" style={{ marginBottom: 10 }}>
                    <span className="panel-sub">仮想ゲージ:</span>
                    {(
                      [
                        { id: 'normal', label: 'NORMAL (80%)' },
                        { id: 'hard', label: 'HARD (完走保証)' },
                        { id: 'ex-hard', label: 'EX-HARD (完走保証)' },
                      ] as { id: GaugeType; label: string }[]
                    ).map((g) => (
                      <button
                        key={g.id}
                        className={`pill ${settings.gaugeType === g.id ? 'active' : ''}`}
                        style={{ padding: '3px 9px', fontSize: 12 }}
                        disabled={!settings.judgeEnabled}
                        onClick={() => setSettings((s) => ({ ...s, gaugeType: g.id }))}
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>

                  <div className="inline-row" style={{ marginBottom: 10 }}>
                    <span className="panel-sub">判定幅:</span>
                    {(['easy', 'normal', 'hard'] as const).map((t) => (
                      <button
                        key={t}
                        className={`pill ${settings.judgeTiming === t ? 'active' : ''}`}
                        style={{ padding: '3px 9px', fontSize: 12 }}
                        disabled={!settings.judgeEnabled}
                        onClick={() => setSettings((s) => ({ ...s, judgeTiming: t }))}
                      >
                        {JUDGE_TIMING_LABELS[t]}
                      </button>
                    ))}
                    <span className="panel-sub">
                      PGREAT ±{Math.round(JUDGE_TIMINGS[settings.judgeTiming].tap.PGREAT)}ms・GREAT ±
                      {Math.round(JUDGE_TIMINGS[settings.judgeTiming].tap.GREAT)}ms・GOOD ±
                      {JUDGE_TIMINGS[settings.judgeTiming].tap.GOOD}ms。途中で変えると、次に始めるプレイから効きます
                    </span>
                  </div>

                  <div className="inline-row" style={{ marginBottom: 10 }}>
                    <span className="panel-sub">判定文字スタイル:</span>
                    {(
                      [
                        { id: 'fixed-color', label: '固定色（チカチカ防止）' },
                        { id: 'arcade-flash', label: '標準点滅' },
                        { id: 'monochrome', label: '単色モノクロ' },
                        { id: 'custom-image', label: '自作画像スキン' },
                      ] as { id: JudgeStyle; label: string }[]
                    ).map((st) => (
                      <button
                        key={st.id}
                        className={`pill ${settings.judgeStyle === st.id ? 'active' : ''}`}
                        style={{ padding: '3px 9px', fontSize: 12 }}
                        disabled={!settings.judgeEnabled}
                        onClick={() => setSettings((s) => ({ ...s, judgeStyle: st.id }))}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>

                  <div className="inline-row" style={{ marginBottom: 10 }}>
                    <span className="panel-sub">ボム（叩いた所の光）:</span>
                    {(
                      [
                        { id: 'off', label: 'なし' },
                        { id: 'weak', label: '弱め' },
                        { id: 'strong', label: '標準' },
                      ] as { id: BombLevel; label: string }[]
                    ).map((b) => (
                      <button
                        key={b.id}
                        className={`pill ${settings.bombLevel === b.id ? 'active' : ''}`}
                        style={{ padding: '3px 9px', fontSize: 12 }}
                        disabled={!settings.judgeEnabled}
                        onClick={() => setSettings((s) => ({ ...s, bombLevel: b.id }))}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>

                  <div className="controls-grid">
                    <div className="field">
                      <div className="field-head">
                        <span>判定文字の高さ位置</span>
                        <InlineNumberInput
                          value={settings.judgePositionPct}
                          min={10}
                          max={85}
                          step={1}
                          unit="%"
                          disabled={!settings.judgeEnabled}
                          onChange={(v) => setSettings((s) => ({ ...s, judgePositionPct: v }))}
                        />
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={85}
                        step={1}
                        disabled={!settings.judgeEnabled}
                        value={settings.judgePositionPct}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            judgePositionPct: Number(e.target.value),
                          }))
                        }
                      />
                    </div>
                    <div className="field" style={{ justifyContent: 'center' }}>
                      <div className="inline-row">
                        <label className="toggle-chip">
                          <input
                            type="checkbox"
                            disabled={!settings.judgeEnabled}
                            checked={settings.showFastSlow}
                            onChange={(e) =>
                              setSettings((s) => ({ ...s, showFastSlow: e.target.checked }))
                            }
                          />
                          FAST / SLOW 表示
                        </label>
                        <label className="toggle-chip">
                          <input
                            type="checkbox"
                            disabled={!settings.judgeEnabled || !settings.showFastSlow}
                            checked={settings.showEarlyLateMs}
                            onChange={(e) =>
                              setSettings((s) => ({ ...s, showEarlyLateMs: e.target.checked }))
                            }
                          />
                          誤差(ms)併記
                        </label>
                        <label className="toggle-chip">
                          <input
                            type="checkbox"
                            disabled={!settings.judgeEnabled}
                            checked={settings.scoreGraphEnabled}
                            onChange={(e) => setSettings((s) => ({ ...s, scoreGraphEnabled: e.target.checked }))}
                          />
                          スコアグラフ
                        </label>
                        <label className="toggle-chip">
                          <input
                            type="checkbox"
                            checked={settings.bestLaneEnabled}
                            onChange={(e) => setSettings((s) => ({ ...s, bestLaneEnabled: e.target.checked }))}
                          />
                          自己ベストのレーンを並べる
                        </label>
                        <label className="toggle-chip">
                          目標
                          <select
                            className="select-input"
                            disabled={!settings.judgeEnabled || !settings.scoreGraphEnabled}
                            value={settings.scoreTarget}
                            onChange={(e) => setSettings((s) => ({ ...s, scoreTarget: e.target.value as ScoreTarget }))}
                          >
                            {(['AAA', 'AA', 'A'] as const).map((t) => <option key={t}>{t}</option>)}
                          </select>
                        </label>
                      </div>
                    </div>
                  </div>

                  <div className="sub-options">
                    <span className="panel-sub">皿レーン表示（視覚補助）:</span>
                    {(
                      [
                        { id: 'normal', label: '通常' },
                        { id: 'dim', label: '皿減光（鍵盤集中）' },
                        { id: 'scratch-only', label: '皿のみ強調' },
                      ] as { id: ScratchVisualMode; label: string }[]
                    ).map((sv) => (
                      <button
                        key={sv.id}
                        className={`pill ${settings.scratchVisualMode === sv.id ? 'active' : ''}`}
                        style={{ padding: '3px 9px', fontSize: 12 }}
                        onClick={() => setSettings((s) => ({ ...s, scratchVisualMode: sv.id }))}
                      >
                        {sv.label}
                      </button>
                    ))}
                  </div>

                  <div className="sub-options">
                    <span className="panel-sub">休憩リマインド目安（0分でOFF）:</span>
                    <InlineNumberInput
                      value={settings.breakReminderMinutes}
                      min={0}
                      max={120}
                      step={5}
                      width={56}
                      unit="分"
                      onChange={(v) => setSettings((s) => ({ ...s, breakReminderMinutes: v }))}
                    />
                    <span className="panel-sub">
                      <Live store={dailyStore}>
                        {(d) => `／ 本日 ${Math.floor(d.playSec / 60)}分・${d.presses.toLocaleString()}打`}
                      </Live>
                    </span>
                    <Live store={continuousStore} pick={(sec) => sec > 0}>{(running) => running && (
                      <button
                        className="btn btn-sm"
                        onClick={() => setContinuousPlaySec(0)}
                      >
                        連続タイマーリセット
                      </button>
                    )}</Live>
                  </div>
                </div>

                <div className="panel">
                  <div className="panel-header">
                    <h2 className="panel-title">ノーツのデザインと色</h2>
                  </div>
                  <NoteDesignPanel
                    settings={settings}
                    onChange={(patch) => setSettings((s) => ({ ...s, ...patch }))}
                  />
                  <NoteColorPanel
                    settings={settings}
                    onChange={(patch) => setSettings((s) => ({ ...s, ...patch }))}
                  />
                </div>

                <div className="panel">
                  <div className="panel-header">
                    <h2 className="panel-title">緑数字・白数字・HS・再生倍率・集中モード</h2>
                    <span className="panel-sub">FHS OFF→ON で現在緑数字(<Live store={greenStore}>{(green) => green}</Live>)固定</span>
                  </div>
                  <div className="inline-row" style={{ marginBottom: 12 }}>
                    <label className="toggle-chip">
                      <input
                        type="checkbox"
                        checked={settings.fhs}
                        onChange={(e) => setFhsMode(e.target.checked)}
                      />
                      FHS
                    </label>
                    <span className="panel-sub">FHS鍵盤刻み:</span>
                    {([0.5, 0.25] as const).map((step) => (
                      <button
                        key={step}
                        className={`pill ${settings.hsStep === step ? 'active' : ''}`}
                        style={{ padding: '3px 9px', fontSize: 12 }}
                        onClick={() => setSettings((s) => ({ ...s, hsStep: step }))}
                      >
                        ±{step.toFixed(2)}
                      </button>
                    ))}
                    <label className="toggle-chip" style={{ marginLeft: 8 }}>
                      <input
                        type="checkbox"
                        checked={settings.theaterAutoOnPlay}
                        onChange={(e) =>
                          setSettings((s) => ({ ...s, theaterAutoOnPlay: e.target.checked }))
                        }
                      />
                      再生中だけ自動で集中モード
                    </label>
                  </div>

                  <div className="controls-grid">
                    <div className="field">
                      <div className="field-head">
                        <span>目標緑数字 (GREEN)</span>
                        <InlineNumberInput
                          value={settings.greenNumber}
                          min={100}
                          max={800}
                          step={1}
                          onChange={(v) => handleTargetGreenChange(v)}
                        />
                      </div>
                      <input
                        type="range"
                        min={100}
                        max={800}
                        step={1}
                        value={settings.greenNumber}
                        onChange={(e) => handleTargetGreenChange(Number(e.target.value))}
                      />
                    </div>
                    <div className="field">
                      <div className="field-head">
                        <span>再生倍率（{RATE_MIN.toFixed(2)}x〜{RATE_MAX.toFixed(2)}x）</span>
                        <InlineNumberInput
                          value={settings.playbackRate}
                          min={RATE_MIN}
                          max={RATE_MAX}
                          step={0.05}
                          decimals={2}
                          unit="x"
                          onChange={(v) => setSettings((s) => ({ ...s, playbackRate: v }))}
                        />
                      </div>
                      <input
                        type="range"
                        min={RATE_MIN}
                        max={RATE_MAX}
                        step={0.05}
                        value={settings.playbackRate}
                        onChange={(e) =>
                          setSettings((s) => ({ ...s, playbackRate: Number(e.target.value) }))
                        }
                      />
                    </div>
                    <div className="field">
                      <div className="field-head">
                        <label className="toggle-chip">
                          <input
                            type="checkbox"
                            checked={settings.suddenEnabled}
                            onChange={(e) =>
                              updateWhiteCover({ suddenEnabled: e.target.checked })
                            }
                          />
                          SUDDEN+
                        </label>
                        <InlineNumberInput
                          value={settings.suddenPlus}
                          min={0}
                          max={850}
                          step={5}
                          onChange={(v) => updateWhiteCover({ suddenPlus: v })}
                        />
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={850}
                        step={5}
                        value={settings.suddenPlus}
                        onChange={(e) =>
                          updateWhiteCover({ suddenPlus: Number(e.target.value) })
                        }
                      />
                    </div>
                    <div className="field">
                      <div className="field-head">
                        <span>LIFT</span>
                        <InlineNumberInput
                          value={settings.lift}
                          min={0}
                          max={500}
                          step={5}
                          onChange={(v) => updateWhiteCover({ lift: v })}
                        />
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={500}
                        step={5}
                        value={settings.lift}
                        onChange={(e) => updateWhiteCover({ lift: Number(e.target.value) })}
                      />
                    </div>
                    <div className="field">
                      <div className="field-head">
                        <span>キービームの長さ</span>
                        <InlineNumberInput
                          value={settings.keyBeamLength}
                          min={0}
                          max={100}
                          step={5}
                          unit="%"
                          onChange={(v) => setSettings((s) => ({ ...s, keyBeamLength: v }))}
                        />
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={settings.keyBeamLength}
                        onChange={(e) =>
                          setSettings((s) => ({ ...s, keyBeamLength: Number(e.target.value) }))
                        }
                      />
                    </div>
                    <div className="field">
                      <div className="field-head">
                        <span>スタート準備時間（ワンテンポ）</span>
                        <InlineNumberInput
                          value={settings.startDelaySec}
                          min={0}
                          max={4}
                          step={0.5}
                          decimals={1}
                          unit="秒"
                          onChange={(v) => setSettings((s) => ({ ...s, startDelaySec: v }))}
                        />
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={4}
                        step={0.5}
                        value={settings.startDelaySec}
                        onChange={(e) =>
                          setSettings((s) => ({ ...s, startDelaySec: Number(e.target.value) }))
                        }
                      />
                    </div>
                  </div>

                  <div className="sub-options">
                    <label className="toggle-chip">
                      <input
                        type="checkbox"
                        checked={settings.autoStepUpEnabled}
                        onChange={(e) =>
                          setSettings((s) => ({ ...s, autoStepUpEnabled: e.target.checked }))
                        }
                      />
                      自動ステップアップ（限界突破ドリル）
                    </label>
                    {([8, 16] as const).map((m) => (
                      <button
                        key={m}
                        className={`pill ${settings.autoStepUpMeasures === m ? 'active' : ''}`}
                        style={{ padding: '3px 9px', fontSize: 12 }}
                        onClick={() => setSettings((s) => ({ ...s, autoStepUpMeasures: m }))}
                      >
                        {m}小節ごと
                      </button>
                    ))}
                    <span className="panel-sub">加速幅: +</span>
                    <InlineNumberInput
                      value={settings.autoStepUpDelta}
                      min={0.02}
                      max={0.15}
                      step={0.01}
                      decimals={2}
                      width={58}
                      unit="x"
                      onChange={(v) => setSettings((s) => ({ ...s, autoStepUpDelta: v }))}
                    />
                    <span className="panel-sub">（上限 {STEP_UP_MAX.toFixed(2)}x）</span>
                  </div>
                </div>

                <div className="panel">
                  <div className="panel-header">
                    <h2 className="panel-title">左右バランス・難所緩和・縦連制御・生成詳細パラメータ</h2>
                  </div>
                  <div
                    className="sub-options"
                    style={{ marginTop: 0, paddingTop: 0, borderTop: 'none', marginBottom: 10 }}
                  >
                    <span className="panel-sub">難所密度バランス:</span>
                    {(
                      [
                        { id: 'standard', label: '標準（自動緩和）' },
                        { id: 'hard', label: 'ハード（弱め）' },
                        { id: 'none', label: 'リミッター解除' },
                      ] as { id: ReliefLevel; label: string }[]
                    ).map((lv) => (
                      <button
                        key={lv.id}
                        className={`pill ${genConfig.reliefLevel === lv.id ? 'active' : ''}`}
                        style={{ padding: '4px 10px', fontSize: 12 }}
                        onClick={() => setGenConfig((c) => ({ ...c, reliefLevel: lv.id }))}
                      >
                        {lv.label}
                      </button>
                    ))}
                  </div>

                  <div
                    className="sub-options"
                    style={{ marginTop: 0, paddingTop: 8, marginBottom: 12 }}
                  >
                    <span className="panel-sub">縦連制御:</span>
                    {(
                      [
                        { id: 'standard', label: '標準 (Lv連動)' },
                        { id: 'strict', label: '打てる縦連のみ (≥75ms)' },
                        { id: 'wild', label: '理不尽許容 (wild)' },
                      ] as { id: JackMode; label: string }[]
                    ).map((jm) => (
                      <button
                        key={jm.id}
                        className={`pill ${genConfig.jackMode === jm.id ? 'active' : ''}`}
                        style={{ padding: '4px 10px', fontSize: 12 }}
                        onClick={() => setGenConfig((c) => ({ ...c, jackMode: jm.id }))}
                      >
                        {jm.label}
                      </button>
                    ))}
                  </div>

                  <div className="controls-grid">
                    <div className="field">
                      <div className="field-head">
                        <span>
                          左右バランス（
                          {genConfig.evenKeys
                            ? '「量をそろえる」が優先'
                            : genConfig.handBalance === 0
                            ? '均等'
                            : genConfig.handBalance < 0
                              ? '左寄り'
                              : '右寄り'}
                          ）
                        </span>
                        <InlineNumberInput
                          value={Math.round(genConfig.handBalance * 100)}
                          min={-100}
                          max={100}
                          step={10}
                          unit="%"
                          onChange={(v) =>
                            setGenConfig((c) => ({
                              ...c,
                              handBalance: Number((v / 100).toFixed(2)),
                            }))
                          }
                        />
                      </div>
                      <input
                        type="range"
                        min={-1}
                        max={1}
                        step={0.1}
                        value={genConfig.handBalance}
                        disabled={genConfig.evenKeys}
                        onChange={(e) =>
                          setGenConfig((c) => ({ ...c, handBalance: Number(e.target.value) }))
                        }
                      />
                    </div>
                    <div className="field">
                      <div className="field-head">
                        <span>
                          S乱ガード（実効{' '}
                          {resolveEffectiveJackGuardMs(genConfig.sranGuardMs, genConfig.jackMode)}
                          ms）
                        </span>
                        <InlineNumberInput
                          value={genConfig.sranGuardMs}
                          min={20}
                          max={120}
                          step={1}
                          unit="ms"
                          onChange={(v) => setGenConfig((c) => ({ ...c, sranGuardMs: v }))}
                        />
                      </div>
                      <input
                        type="range"
                        min={20}
                        max={120}
                        step={1}
                        value={genConfig.sranGuardMs}
                        onChange={(e) =>
                          setGenConfig((c) => ({ ...c, sranGuardMs: Number(e.target.value) }))
                        }
                      />
                    </div>
                    <div className="field">
                      <div className="field-head">
                        <span>スクラッチ混入率</span>
                        <InlineNumberInput
                          value={Math.round(genConfig.scratchRate * 100)}
                          min={0}
                          max={65}
                          step={2}
                          unit="%"
                          onChange={(v) =>
                            setGenConfig((c) => ({
                              ...c,
                              scratchRate: Number((v / 100).toFixed(2)),
                            }))
                          }
                        />
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={0.65}
                        step={0.02}
                        value={genConfig.scratchRate}
                        onChange={(e) =>
                          setGenConfig((c) => ({ ...c, scratchRate: Number(e.target.value) }))
                        }
                      />
                    </div>
                    <div className="field">
                      <div className="field-head">
                        <label className="toggle-chip">
                          <input
                            type="checkbox"
                            checked={genConfig.cnEnabled}
                            onChange={(e) =>
                              setGenConfig((c) => ({ ...c, cnEnabled: e.target.checked }))
                            }
                          />
                          他モードへCN混入
                        </label>
                        <InlineNumberInput
                          value={Math.round(genConfig.cnRate * 100)}
                          min={2}
                          max={25}
                          step={1}
                          unit="%"
                          disabled={!genConfig.cnEnabled}
                          onChange={(v) =>
                            setGenConfig((c) => ({ ...c, cnRate: Number((v / 100).toFixed(2)) }))
                          }
                        />
                      </div>
                      <input
                        type="range"
                        min={0.02}
                        max={0.25}
                        step={0.01}
                        disabled={!genConfig.cnEnabled}
                        value={genConfig.cnRate}
                        onChange={(e) =>
                          setGenConfig((c) => ({ ...c, cnRate: Number(e.target.value) }))
                        }
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {shownTab === 'sound' && (
              <div className="home-stack">
                <div className="panel">
                  <div className="panel-header">
                    <h2 className="panel-title">サウンド設定（カスタム音源はブラウザへ永続保存）</h2>
                  </div>
                  <div className="sound-row">
                    <label className="toggle-chip">
                      <input
                        type="checkbox"
                        checked={settings.keySoundEnabled}
                        onChange={(e) =>
                          setSettings((s) => ({ ...s, keySoundEnabled: e.target.checked }))
                        }
                      />
                      ノーツ音
                    </label>
                    <div className="inline-row">
                      <select
                        className="select-input"
                        value={settings.keySoundPreset}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            keySoundPreset: e.target.value as KeySoundPreset,
                          }))
                        }
                      >
                        <option value="light-click">軽めクリック</option>
                        <option value="crisp-clap">ハンドクラップ</option>
                        <option value="wood-tick">木音ティック</option>
                        {customKeyFileName && (
                          <option value="custom">カスタム: {customKeyFileName}</option>
                        )}
                      </select>
                      <label className="btn btn-sm file-btn">
                        読込
                        <input
                          type="file"
                          accept="audio/*"
                          onChange={(e) => void handleImportAudio('key', e)}
                        />
                      </label>
                      <button
                        className="btn btn-sm"
                        onClick={() => audioRef.current?.playPreview('key')}
                      >
                        試聴
                      </button>
                      {customKeyFileName && (
                        <button
                          className="btn btn-sm btn-danger"
                          onClick={() => void handleDeleteCustomAudio('key')}
                        >
                          削除
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="sound-row">
                    <label className="toggle-chip">
                      <input
                        type="checkbox"
                        checked={settings.scratchSoundEnabled}
                        onChange={(e) =>
                          setSettings((s) => ({ ...s, scratchSoundEnabled: e.target.checked }))
                        }
                      />
                      皿音
                    </label>
                    <div className="inline-row">
                      <select
                        className="select-input"
                        value={settings.scratchSoundPreset}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            scratchSoundPreset: e.target.value as ScratchSoundPreset,
                          }))
                        }
                      >
                        <option value="deep-perc">低めパーカッション</option>
                        <option value="vinyl-zip">スクラッチ風ジップ</option>
                        <option value="low-thud">低音アタック</option>
                        {customScratchFileName && (
                          <option value="custom">カスタム: {customScratchFileName}</option>
                        )}
                      </select>
                      <label className="btn btn-sm file-btn">
                        読込
                        <input
                          type="file"
                          accept="audio/*"
                          onChange={(e) => void handleImportAudio('scratch', e)}
                        />
                      </label>
                      <button
                        className="btn btn-sm"
                        onClick={() => audioRef.current?.playPreview('scratch')}
                      >
                        試聴
                      </button>
                      {customScratchFileName && (
                        <button
                          className="btn btn-sm btn-danger"
                          onClick={() => void handleDeleteCustomAudio('scratch')}
                        >
                          削除
                        </button>
                      )}
                    </div>
                  </div>

                  <h3 className="analysis-sub">BMS の音</h3>
                  <BmsSoundSettings settings={settings} onChange={(patch) => setSettings((s) => ({ ...s, ...patch }))} />

                  {audioError && <div className="error-text">{audioError}</div>}

                  <div className="controls-grid" style={{ marginTop: 12 }}>
                    <div className="field">
                      <div className="field-head">
                        <span>全体音量</span>
                        <InlineNumberInput
                          value={Math.round(settings.handclapVolume * 100)}
                          min={0}
                          max={100}
                          step={5}
                          unit="%"
                          onChange={(v) =>
                            setSettings((s) => ({
                              ...s,
                              handclapVolume: Number((v / 100).toFixed(2)),
                            }))
                          }
                        />
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={settings.handclapVolume}
                        onChange={(e) =>
                          setSettings((s) => ({ ...s, handclapVolume: Number(e.target.value) }))
                        }
                      />
                    </div>
                    <div className="field">
                      <div className="field-head">
                        <span>音声オフセット補正（再生音ズレ）</span>
                        <InlineNumberInput
                          value={settings.audioOffsetMs}
                          min={-100}
                          max={100}
                          step={1}
                          unit="ms"
                          onChange={(v) => setSettings((s) => ({ ...s, audioOffsetMs: v }))}
                        />
                      </div>
                      <input
                        type="range"
                        min={-100}
                        max={100}
                        step={1}
                        value={settings.audioOffsetMs}
                        onChange={(e) =>
                          setSettings((s) => ({ ...s, audioOffsetMs: Number(e.target.value) }))
                        }
                      />
                    </div>
                  </div>
                </div>

                <div className="panel">
                  <div className="panel-header">
                    <h2 className="panel-title">拍ガイド音（メトロノーム・ソフラン/倍率追従）</h2>
                    <label className="toggle-chip">
                      <input
                        type="checkbox"
                        checked={settings.metronomeEnabled}
                        onChange={(e) =>
                          setSettings((s) => ({ ...s, metronomeEnabled: e.target.checked }))
                        }
                      />
                      拍ガイド ON
                    </label>
                  </div>
                  <div className="controls-grid">
                    <div className="field">
                      <div className="field-head">
                        <span>4分 表拍（小節頭アクセント付）</span>
                        <InlineNumberInput
                          value={Math.round(settings.metronomeQuarterVolume * 100)}
                          min={0}
                          max={100}
                          step={5}
                          unit="%"
                          disabled={!settings.metronomeEnabled}
                          onChange={(v) =>
                            setSettings((s) => ({
                              ...s,
                              metronomeQuarterVolume: Number((v / 100).toFixed(2)),
                            }))
                          }
                        />
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        disabled={!settings.metronomeEnabled}
                        value={settings.metronomeQuarterVolume}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            metronomeQuarterVolume: Number(e.target.value),
                          }))
                        }
                      />
                    </div>
                    <div className="field">
                      <div className="field-head">
                        <span>8分 裏拍（表と表の間）</span>
                        <InlineNumberInput
                          value={Math.round(settings.metronomeEighthVolume * 100)}
                          min={0}
                          max={100}
                          step={5}
                          unit="%"
                          disabled={!settings.metronomeEnabled}
                          onChange={(v) =>
                            setSettings((s) => ({
                              ...s,
                              metronomeEighthVolume: Number((v / 100).toFixed(2)),
                            }))
                          }
                        />
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        disabled={!settings.metronomeEnabled}
                        value={settings.metronomeEighthVolume}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            metronomeEighthVolume: Number(e.target.value),
                          }))
                        }
                      />
                    </div>
                    <div className="field" style={{ gridColumn: '1 / -1' }}>
                      <div className="field-head">
                        <span>16分 裏拍（細かいガイド音）</span>
                        <InlineNumberInput
                          value={Math.round(settings.metronomeOffbeatVolume * 100)}
                          min={0}
                          max={100}
                          step={5}
                          unit="%"
                          disabled={!settings.metronomeEnabled}
                          onChange={(v) =>
                            setSettings((s) => ({
                              ...s,
                              metronomeOffbeatVolume: Number((v / 100).toFixed(2)),
                            }))
                          }
                        />
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        disabled={!settings.metronomeEnabled}
                        value={settings.metronomeOffbeatVolume}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            metronomeOffbeatVolume: Number(e.target.value),
                          }))
                        }
                      />
                    </div>
                  </div>
                </div>

                <div className="panel">
                  <div className="panel-header">
                    <h2 className="panel-title">同期・出力遅延補正 ＆ オフセット校正</h2>
                    <button className="btn btn-sm btn-primary" onClick={handleOpenCalibration}>
                      オフセット校正ウィザードを開く
                    </button>
                  </div>

                  <div className="inline-row" style={{ marginBottom: 10 }}>
                    <label className="toggle-chip">
                      <input
                        type="checkbox"
                        checked={settings.autoLatencyCompensation}
                        onChange={(e) =>
                          setSettings((s) => ({
                            ...s,
                            autoLatencyCompensation: e.target.checked,
                          }))
                        }
                      />
                      音声出力遅延の自動補正（ClockMap / getOutputTimestamp）
                    </label>
                  </div>

                  <div className="field">
                    <div className="field-head">
                      <span>判定オフセット（打鍵タイミング補正：＋遅め / −早め）</span>
                      <InlineNumberInput
                        value={settings.judgeOffsetMs}
                        min={JUDGE_OFFSET_MIN}
                        max={JUDGE_OFFSET_MAX}
                        step={1}
                        unit="ms"
                        onChange={(v) => setSettings((s) => ({ ...s, judgeOffsetMs: v }))}
                      />
                    </div>
                    <input
                      type="range"
                      min={JUDGE_OFFSET_MIN}
                      max={JUDGE_OFFSET_MAX}
                      step={1}
                      value={settings.judgeOffsetMs}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, judgeOffsetMs: Number(e.target.value) }))
                      }
                    />
                  </div>

                  <Live store={diagnosticsStore}>{(timingDiagnostics) => (
                  <div className="diag-box">
                    <div>
                      <span className="panel-sub">同期クロック状態：</span>
                      <span className="mono-accent">
                        {timingDiagnostics.clockMode === 'outputTimestamp'
                          ? `getOutputTimestamp 稼働中（推定遅延 ${timingDiagnostics.outputLatencyMs.toFixed(1)} ms）`
                          : timingDiagnostics.clockMode === 'latencyFallback'
                            ? `outputLatency フォールバック（推定遅延 ${timingDiagnostics.outputLatencyMs.toFixed(1)} ms）`
                            : '再生開始後に自動計測されます'}
                      </span>
                    </div>
                    <div>
                      <span className="panel-sub">表示更新・入力記録：</span>
                      <span className="mono-accent">
                        約 {timingDiagnostics.estimatedHz} Hz（{timingDiagnostics.medianFrameMs.toFixed(1)} ms/frame） ／ 記録打鍵 {timingDiagnostics.recordedPressCount} 回
                      </span>
                    </div>
                    {timingDiagnostics.isLowRefreshWarning && (
                      <div className="status-wait">
                        ※ 60Hz帯環境では Gamepad API の入力取得間隔が約 16.7ms（PGREAT判定幅と同程度）に量子化されます。可能であれば 120Hz 以上のモニター表示を推奨します。
                      </div>
                    )}
                  </div>
                  )}</Live>
                </div>
              </div>
            )}

            {shownTab === 'share' && !bmsChart && (
              <div className="panel">
                <div className="panel-header">
                  <h2 className="panel-title">現在の譜面を保存・共有コード（{SHARE_PREFIX}...）発行</h2>
                  <span className="panel-sub">
                    Seed {genConfig.seed} / 配置({activePlacementInfo?.label})・
                    {settings.playbackRate.toFixed(2)}x 同梱
                  </span>
                </div>
                <div className="share-box" style={{ marginTop: 0 }}>
                  <input
                    type="text"
                    className="text-input"
                    placeholder="譜面タイトル（例：苦手な連皿 Lv.8）"
                    value={saveTitle}
                    onChange={(e) => setSaveTitle(e.target.value)}
                  />
                  <input
                    type="text"
                    className="text-input"
                    placeholder="一言コメント（例：H-RANや0.90xで段階練習）"
                    value={saveComment}
                    onChange={(e) => setSaveComment(e.target.value)}
                  />
                  <div className="inline-row">
                    <button className="btn btn-primary" onClick={handleSaveCurrentChart}>
                      マイ譜面へ保存
                    </button>
                    <button className="btn" onClick={() => void handleCopyShareCode()}>
                      共有コード（{SHARE_PREFIX}...）を発行・コピー
                    </button>
                  </div>
                  {shareFeedback && <div className="status-ok">{shareFeedback}</div>}
                  {generatedShareCode && (
                    <div>
                      <div className="info-hint" style={{ marginBottom: 4 }}>
                        発行された共有コード（ホーム画面の「保存・共有譜面」へ貼ると配置・速度倍率も含めて再現できます）:
                      </div>
                      <textarea
                        className="code-preview"
                        readOnly
                        value={generatedShareCode}
                        onFocus={(e) => e.currentTarget.select()}
                      />
                    </div>
                  )}
                </div>
              </div>
            )}
          </aside>
          )}
        </main>
      )}

      <footer className="controller-bar">
        <div className="controller-status">
          <span className={`status-dot ${connectedGamepad ? 'connected' : ''}`} />
          <span>
            Controller:{' '}
            <strong>
              {connectedGamepad ?? 'なし（キーボードで遊べます。つないでボタンを押すと、そちらに切り替わります）'}
            </strong>
          </span>
          <button
            className="btn btn-sm"
            style={{ marginLeft: 6 }}
            onClick={() => setShowControllerModal(true)}
          >
            ボタン設定 / 調整
          </button>
          <span className="panel-sub" style={{ marginLeft: 8 }}>
            約<Live store={diagnosticsStore} pick={(d) => d.estimatedHz}>{(hz) => hz}</Live>Hz / 判定補正{' '}
            {settings.judgeOffsetMs >= 0 ? `+${settings.judgeOffsetMs}` : settings.judgeOffsetMs}ms
            {frameReports.length > 0 && !isPlaying && <FrameReportNote reports={frameReports} />}
          </span>
        </div>
        {!connectedGamepad || keyboardMapping.always ? (
          <div className="shortcut-chips">
            <span><span className="kbd">{keyboardMapping.sides[settings.side].keys.map(codeName).join(' ')}</span>1〜7鍵</span>
            <span><span className="kbd">{keyboardMapping.sides[settings.side].scratch.map(codeName).join('・')}</span>皿</span>
            <span><span className="kbd">Space</span>再生/停止</span>
            <span><span className="kbd">Tab</span>設定</span>
            <span><span className="kbd">Enter 2回</span>SUD+切替</span>
            <span><span className="kbd">Enter+鍵盤</span>HS</span>
            <span><span className="kbd">Enter+上下</span>カバーの高さ</span>
          </div>
        ) : (
        <div className="shortcut-chips">
          <span>
            <span className="kbd">停止中 E1</span>設定
          </span>
          <span>
            <span className="kbd">プレイ中 E1連打</span>SUD+切替(FHS再同期)
          </span>
          <span>
            <span className="kbd">E1+皿</span>皿チョン / 高さ
          </span>
          <span>
            <span className="kbd">E1+黒/白鍵</span>HS ±
            {(settings.fhs ? settings.hsStep : 0.25).toFixed(2)}
          </span>
          <span>
            <span className="kbd">E1/E4+E2</span>FHS切替(緑数字固定)
          </span>
          <span>
            <span className="kbd">E3</span>再生/停止
          </span>
        </div>
        )}
      </footer>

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
