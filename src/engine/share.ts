import { NOTE_DESIGNS, NOTE_HEIGHT, oldNoteHeight } from './noteDesign';
import { isGaugeShift, isSelectGauge } from './gaugeShift';
import { isJudgeTiming } from './judge';
import { ACCEPTED_SHARE_PREFIXES, SHARE_PREFIX, storageKey } from './identity';
import { sanitizeArrange } from './arrange';
import { normalizeKeyLanes } from './keyLanes';
import { LANE_PCT, clampLanePct, migrateLane } from './lanePresets';
import {
  DENSITY_RANGE,
  GENERATOR_VERSION,
  JUDGE_OFFSET_MAX,
  JUDGE_OFFSET_MIN,
  RATE_MAX,
  RATE_MIN,
  SHARE_CODE_MAX_LEN,
  SHARE_DECODED_MAX_BYTES,
  SUPPORTED_GENERATOR_VERSIONS,
  GREEN_MAX,
  GREEN_MIN,
} from './limits';
import { RENSARA_STYLES, SCRATCH_MIN_GAP_RANGE } from './rensaraPhrase';
import { DEFAULT_SCRATCH_OVERLAP } from './scratchKeys';
import type {
  ChartMode,
  CnStyle,
  BombLevel,
  ColorPalettePreset,
  DifficultyLevel,
  DrillPatternId,
  GachiDivision,
  GeneratorConfig,
  JackMode,
  JudgeStyle,
  KeySoundPreset,
  LaneBase,
  LanePreset,
  MixableMode,
  NoteColors,
  PlacementOption,
  PlaySettings,
  ReliefLevel,
  SavedChartItem,
  ScratchRhythmMode,
  ScratchSoundPreset,
  ScratchStyle,
  ScratchVisualMode,
  SoflanType,
  StairsDivision,
} from './types';
import { storage } from '../platform/storage';

const SETTINGS_KEY = storageKey('play-settings-v1');
const SAVED_CHARTS_KEY = storageKey('saved-charts-v1');

export const DEFAULT_NOTE_COLORS: NoteColors = {
  whiteKey: '#ffffff',
  blueKey: '#2448f4',
  scratch: '#f01418',
  judgeLine: '#ff1828',
  cnWhite: '#ffffff',
  cnBlue: '#2448f4',
  cnScratch: '#f01418',
  cnBody: '#ffc21e',
  cnBlueLit: '#48c4ff',
  cnScratchLit: '#ff8a1e',
  hcnWhite: '#ff6a10',
  hcnBlue: '#a044ff',
  hcnScratch: '#f038d0',
  mss: '#eef2f8',
  beamScratch: '#1be1e0',
  beamWhite: '#4287e5',
  beamBlue: '#85c6e2',
};

export const COLOR_PALETTES: Record<Exclude<ColorPalettePreset, 'custom'>, NoteColors> = {
  default: { ...DEFAULT_NOTE_COLORS },
  // Okabe-Ito 準拠（P型・D型・T型色覚でも白鍵/黒鍵/皿/CNを明瞭に識別できる配色）
  'colorblind-okabe': {
    whiteKey: '#f8fafc',
    blueKey: '#0072b2',
    scratch: '#e69f00',
    judgeLine: '#d55e00',
    cnWhite: '#f8fafc',
    cnBlue: '#0072b2',
    cnScratch: '#e69f00',
    cnBody: '#f0e442',
    cnBlueLit: '#56b4e9',
    cnScratchLit: '#ffd070',
    hcnWhite: '#d55e00',
    hcnBlue: '#cc79a7',
    hcnScratch: '#009e73',
    mss: '#eef2f8',
    beamScratch: '#e69f00',
    beamWhite: '#56b4e9',
    beamBlue: '#0072b2',
  },
  'high-contrast': {
    whiteKey: '#ffffff',
    blueKey: '#00e5ff',
    scratch: '#ff2a55',
    judgeLine: '#ff0040',
    cnWhite: '#ffffff',
    cnBlue: '#00e5ff',
    cnScratch: '#ff2a55',
    cnBody: '#ffe600',
    cnBlueLit: '#66f2ff',
    cnScratchLit: '#ff9100',
    hcnWhite: '#ff6d00',
    hcnBlue: '#b14dff',
    hcnScratch: '#ff4de1',
    mss: '#ffffff',
    beamScratch: '#1be1e0',
    beamWhite: '#ffffff',
    beamBlue: '#00e5ff',
  },
};

const VALID_LANE_BASES: LaneBase[] = ['ac', 'beatoraja', 'lr2'];
const VALID_LANE_PRESETS: LanePreset[] = [...VALID_LANE_BASES, 'custom'];
/** 高さから決まる 16:9 の画面の幅。前の版の px の幅を割合に直すのに使う */
const screenWidth16x9 = (): number => ((typeof window === 'undefined' ? 0 : window.innerHeight) * 16) / 9 || 1920;
/** 既定を 0 にする前の LIFT。前の版の設定に値がなければ、これを使う */
const OLD_LIFT = 100;

export const DEFAULT_PLAY_SETTINGS: PlaySettings = {
  side: '1P',
  lanePreset: 'ac',
  laneBase: 'ac',
  laneWidthPct: 22.55,
  keyBeamLength: 25,
  startDelaySec: 1.5,
  greenNumber: 280,
  suddenPlus: 250,
  suddenEnabled: true,
  lift: 0,
  fhs: true,
  hsStep: 0.5,
  placement: 'regular',
  placementSeed: 7777,
  playbackRate: 1.0,
  autoStepUpEnabled: false,
  autoStepUpMeasures: 8,
  autoStepUpDelta: 0.05,
  theaterMode: false,
  theaterAutoOnPlay: false,
  keySoundEnabled: true,
  scratchSoundEnabled: true,
  keySoundPreset: 'light-click',
  scratchSoundPreset: 'deep-perc',
  handclapVolume: 0.75,
  bmsSoundEnabled: true,
  bmsKeyMode: 'press',
  bmsBgmVolume: 0.5,
  bmsKeyVolume: 0.5,
  audioOffsetMs: 0,
  judgeOffsetMs: 0,
  autoLatencyCompensation: true,
  metronomeEnabled: false,
  metronomeQuarterVolume: 0.7,
  metronomeEighthVolume: 0.0,
  metronomeOffbeatVolume: 0.0,
  judgeEnabled: true,
  judgeTiming: 'normal',
  gaugeType: 'normal',
  gaugeShift: 'end',
  judgePositionPct: 38,
  judgeStyle: 'arcade-flash',
  bombLevel: 'strong',
  hcnLikeCn: false,
  noteDesign: 'default',
  cnDesign: 'default',
  noteHeightPx: NOTE_HEIGHT.default,
  numbersAlways: false,
  frameEnabled: true,
  fullComboEffect: true,
  scoreGraphEnabled: true,
  bestLaneEnabled: false,
  densityGraph: false,
  bga: 'all',
  previewEnabled: true,
  menuStyle: 'screen',
  scoreTarget: 'AAA',
  showFastSlow: true,
  showEarlyLateMs: true,
  scratchVisualMode: 'normal',
  colorPreset: 'default',
  breakReminderMinutes: 25,
  colors: { ...DEFAULT_NOTE_COLORS },
};

export const DEFAULT_GENERATOR_CONFIG: GeneratorConfig = {
  mode: 'randa',
  level: 5,
  bpm: 161,
  density: 11.6,
  measures: 32,
  infinite: false,
  sranGuardMs: 77,
  jackMode: 'standard',
  scratchRate: 0.1,
  cnEnabled: false,
  cnRate: 0.08,
  reliefLevel: 'standard',
  handBalance: 0,
  seed: 1234567,
  stairsDivision: 16,
  stairsTurn: true,
  stairsRandomize: false,
  gachiDivision: 'auto',
  gachiSran: true,
  chordAvgCount: 2.3,
  scratchStyle: 'complex',
  scratchRhythm: 'musical-mix',
  cnStyle: 'mixed',
  cnMaxHolds: 2,
  zureDivision: 48,
  zureRate: 0.22,
  soflanType: 'step-up',
  soflanMinBpm: 100,
  soflanMaxBpm: 200,
  axisCount: 1,
  axisDivision: 8,
  axisTrillRate: 0.25,
  drillPattern: 'double-trill',
  drillMirrorAlternate: true,
  mixBlockMeasures: 4,
  mixModes: ['randa', 'stairs', 'gachi', 'chord', 'cn', 'zure', 'axis'],
};

const VALID_MODES: ChartMode[] = [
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
  'drill',
  'mix',
];
const VALID_MIX_MODES: MixableMode[] = VALID_MODES.filter(
  (m): m is MixableMode => m !== 'mix' && m !== 'drill'
);
const VALID_DRILLS: DrillPatternId[] = [
  'double-trill',
  'denim',
  'adjacent',
  'double-stairs',
  'onehand-drill',
  'scratch-pattern',
  'jack-pattern',
  'cn-stairs',
];
export const VALID_PLACEMENTS: readonly PlacementOption[] = [
  'regular',
  'mirror',
  'random',
  'r-random',
  's-random',
  'h-random',
  's-random-pure',
  'all-scratch',
  'no-scratch',
  'alt-mirror',
];
const VALID_KEY_PRESETS: KeySoundPreset[] = ['light-click', 'crisp-clap', 'wood-tick', 'custom'];
const VALID_SCRATCH_PRESETS: ScratchSoundPreset[] = ['deep-perc', 'vinyl-zip', 'low-thud', 'custom'];
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

function safeHex(v: unknown, fallback: string): string {
  return typeof v === 'string' && HEX_COLOR_RE.test(v) ? v : fallback;
}

// 誤コピー・文字欠損検知用の 32bit FNV-1a ハッシュ（8桁16進数）
function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function encodeBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64Url(b64url: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(b64url)) {
    throw new Error('共有コードに不正な文字が含まれています。');
  }
  const base64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  if (binary.length > SHARE_DECODED_MAX_BYTES) {
    throw new Error('共有コードのデータサイズが上限（32KB）を超えています。');
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function sanitizeGeneratorConfig(raw: unknown): GeneratorConfig {
  const obj = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_GENERATOR_CONFIG;

  const jackMode: JackMode =
    obj.jackMode === 'standard' || obj.jackMode === 'strict' || obj.jackMode === 'wild'
      ? obj.jackMode
      : d.jackMode;

  const mode = VALID_MODES.includes(obj.mode as ChartMode) ? (obj.mode as ChartMode) : d.mode;
  const rawLevel = Math.round(clampNum(obj.level, 1, 16, d.level)) as DifficultyLevel;
  const stairsDivision: StairsDivision =
    obj.stairsDivision === 12 ||
    obj.stairsDivision === 16 ||
    obj.stairsDivision === 24 ||
    obj.stairsDivision === 32 ||
    obj.stairsDivision === 'mix'
      ? obj.stairsDivision
      : d.stairsDivision;
  const gachiDivision: GachiDivision =
    obj.gachiDivision === 'auto' ||
    obj.gachiDivision === 8 ||
    obj.gachiDivision === 12 ||
    obj.gachiDivision === 16
      ? obj.gachiDivision
      : d.gachiDivision;
  const reliefLevel: ReliefLevel =
    obj.reliefLevel === 'standard' || obj.reliefLevel === 'hard' || obj.reliefLevel === 'none'
      ? obj.reliefLevel
      : d.reliefLevel;
  const zureDivision =
    obj.zureDivision === 24 || obj.zureDivision === 32 || obj.zureDivision === 48
      ? obj.zureDivision
      : d.zureDivision;
  const soflanType: SoflanType =
    obj.soflanType === 'step-up' ||
    obj.soflanType === 'rapid-ramp' ||
    obj.soflanType === 'sudden-shift'
      ? obj.soflanType
      : d.soflanType;
  const scratchStyle: ScratchStyle =
    obj.scratchStyle === 'complex' || obj.scratchStyle === 'rensara'
      ? obj.scratchStyle
      : d.scratchStyle;
  const scratchRhythm: ScratchRhythmMode =
    obj.scratchRhythm === '16' ||
    obj.scratchRhythm === '12' ||
    obj.scratchRhythm === '24' ||
    obj.scratchRhythm === 'musical-mix'
      ? obj.scratchRhythm
      : d.scratchRhythm;
  const cnStyle: CnStyle =
    obj.cnStyle === 'hold-and-tap' ||
    obj.cnStyle === 'complex-swap' ||
    obj.cnStyle === 'mixed'
      ? obj.cnStyle
      : d.cnStyle;
  const cnMaxHolds: 1 | 2 | 3 =
    obj.cnMaxHolds === 1 || obj.cnMaxHolds === 2 || obj.cnMaxHolds === 3
      ? obj.cnMaxHolds
      : d.cnMaxHolds;
  const axisCount = obj.axisCount === 1 || obj.axisCount === 2 ? obj.axisCount : d.axisCount;
  const axisDivision =
    obj.axisDivision === 8 || obj.axisDivision === 16 ? obj.axisDivision : d.axisDivision;
  const drillPattern: DrillPatternId = VALID_DRILLS.includes(obj.drillPattern as DrillPatternId)
    ? (obj.drillPattern as DrillPatternId)
    : d.drillPattern;
  const mixBlockMeasures =
    obj.mixBlockMeasures === 2 || obj.mixBlockMeasures === 4 || obj.mixBlockMeasures === 8
      ? obj.mixBlockMeasures
      : d.mixBlockMeasures;

  const rawMix = Array.isArray(obj.mixModes)
    ? obj.mixModes.filter((m): m is MixableMode => VALID_MIX_MODES.includes(m as MixableMode))
    : d.mixModes;
  const mixModes = rawMix.length > 0 ? Array.from(new Set(rawMix)) : [...d.mixModes];
  const keyLanes = normalizeKeyLanes(obj.keyLanes);
  const styles = obj.rensaraStyles;
  const rensaraStyles = Array.isArray(styles) ? RENSARA_STYLES.filter((x) => styles.includes(x)) : [];
  const arrange = sanitizeArrange(obj.arrange);

  return {
    mode,
    level: rawLevel,
    bpm: Math.round(clampNum(obj.bpm, 60, 360, d.bpm)),
    density: Number(clampNum(obj.density, DENSITY_RANGE.min, DENSITY_RANGE.max, d.density).toFixed(1)),
    measures: Math.round(clampNum(obj.measures, 4, 1024, d.measures)),
    infinite: Boolean(obj.infinite),
    sranGuardMs: Math.round(clampNum(obj.sranGuardMs, 20, 120, d.sranGuardMs)),
    jackMode,
    scratchRate: Number(clampNum(obj.scratchRate, 0, 0.85, d.scratchRate).toFixed(2)),
    cnEnabled: Boolean(obj.cnEnabled),
    cnRate: Number(clampNum(obj.cnRate, 0, 0.25, d.cnRate).toFixed(3)),
    reliefLevel,
    handBalance: Number(clampNum(obj.handBalance, -1, 1, d.handBalance).toFixed(2)),
    seed: Math.round(clampNum(obj.seed, 0, 2_147_483_647, d.seed)),
    stairsDivision,
    stairsTurn: obj.stairsTurn === undefined ? d.stairsTurn : Boolean(obj.stairsTurn),
    stairsRandomize: Boolean(obj.stairsRandomize),
    gachiDivision,
    gachiSran: obj.gachiSran === undefined ? d.gachiSran : Boolean(obj.gachiSran),
    chordAvgCount: Number(clampNum(obj.chordAvgCount, 2.0, 6.0, d.chordAvgCount).toFixed(1)),
    scratchStyle,
    scratchRhythm,
    cnStyle,
    cnMaxHolds,
    ...(obj.jackRun === 'long' ? { jackRun: 'long' as const } : {}),
    ...(typeof obj.scratchEase === 'number' && obj.scratchEase < 1
      ? { scratchEase: Math.max(0.3, obj.scratchEase) }
      : {}),
    ...(obj.cnLength === 'long' || obj.cnLength === 'short' ? { cnLength: obj.cnLength } : {}),
    ...(obj.cnRange === 'bms' ? { cnRange: 'bms' as const } : {}),
    ...(obj.hcn === 'some' || obj.hcn === 'all' ? { hcn: obj.hcn } : {}),
    // longScratch は、BSS と MSS をまとめて切っていたころの項目
    ...(obj.bss === 'off' || obj.longScratch === 'off' ? { bss: 'off' as const } : {}),
    ...(obj.mss === 'off' || obj.longScratch === 'off' ? { mss: 'off' as const } : {}),
    zureDivision,
    zureRate: Number(clampNum(obj.zureRate, 0.05, 0.5, d.zureRate).toFixed(3)),
    soflanType,
    soflanMinBpm: Math.round(clampNum(obj.soflanMinBpm, 60, 300, d.soflanMinBpm)),
    soflanMaxBpm: Math.round(clampNum(obj.soflanMaxBpm, 60, 340, d.soflanMaxBpm)),
    axisCount,
    axisDivision,
    axisTrillRate: Number(clampNum(obj.axisTrillRate, 0, 0.8, d.axisTrillRate).toFixed(2)),
    drillPattern,
    drillMirrorAlternate:
      obj.drillMirrorAlternate === undefined
        ? d.drillMirrorAlternate
        : Boolean(obj.drillMirrorAlternate),
    mixBlockMeasures,
    mixModes,
    ...(keyLanes ? { keyLanes } : {}),
    ...(arrange ? { arrange } : {}),
    ...(typeof obj.scratchMinGapMs === 'number' && Number.isFinite(obj.scratchMinGapMs)
      ? {
          scratchMinGapMs: Math.round(
            clampNum(obj.scratchMinGapMs, SCRATCH_MIN_GAP_RANGE.min, SCRATCH_MIN_GAP_RANGE.max, 0)
          ),
        }
      : {}),
    ...(rensaraStyles.length > 0 ? { rensaraStyles } : {}),
    ...(mode === 'mix' && (obj.rensaraOverlay === 'all' || obj.rensaraOverlay === 'alternate')
      ? { rensaraOverlay: obj.rensaraOverlay }
      : {}),
    ...(obj.evenKeys === true ? { evenKeys: true as const } : {}),
    ...(obj.scratchKeys === 'left' || obj.scratchKeys === 'right' || obj.scratchKeys === 'chord'
      ? {
          scratchKeys: obj.scratchKeys,
          scratchOverlap: Number(
            clampNum(obj.scratchOverlap, 0, 1, DEFAULT_SCRATCH_OVERLAP).toFixed(2)
          ),
        }
      : {}),
  };
}

/** 足りない色は既定の色で補う。CN だけの色ができる前の設定では、CN は通常ノーツの色を引き継ぐ */
const oneOf = <T,>(list: readonly { id: T }[], value: unknown, fallback: T): T =>
  list.find((x) => x.id === value)?.id ?? fallback;

function sanitizeColors(raw: Partial<NoteColors>): NoteColors {
  const base: NoteColors = {
    ...DEFAULT_NOTE_COLORS,
    ...(raw.whiteKey ? { cnWhite: raw.whiteKey } : {}),
    ...(raw.blueKey ? { cnBlue: raw.blueKey } : {}),
    ...(raw.scratch ? { cnScratch: raw.scratch } : {}),
  };
  return Object.fromEntries(
    (Object.keys(DEFAULT_NOTE_COLORS) as (keyof NoteColors)[]).map((key) => [
      key,
      safeHex(raw[key], safeHex(base[key], DEFAULT_NOTE_COLORS[key])),
    ])
  ) as unknown as NoteColors;
}

export function loadPlaySettings(): PlaySettings {
  try {
    const raw = storage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_PLAY_SETTINGS, colors: { ...DEFAULT_NOTE_COLORS } };
    const obj = JSON.parse(raw) as Partial<PlaySettings>;
    const d = DEFAULT_PLAY_SETTINGS;
    // 自分で色を選んでいなければ、保存した色ではなく今のプリセットの色を使う
    const savedPreset =
      obj.colorPreset !== 'custom' && obj.colorPreset ? COLOR_PALETTES[obj.colorPreset] : undefined;
    const rawColors = (savedPreset ?? obj.colors ?? {}) as Partial<NoteColors>;
    const safeKeyPreset = VALID_KEY_PRESETS.includes(obj.keySoundPreset as KeySoundPreset)
      ? (obj.keySoundPreset as KeySoundPreset)
      : d.keySoundPreset;
    const safeScratchPreset = VALID_SCRATCH_PRESETS.includes(
      obj.scratchSoundPreset as ScratchSoundPreset
    )
      ? (obj.scratchSoundPreset as ScratchSoundPreset)
      : d.scratchSoundPreset;
    const placement = VALID_PLACEMENTS.includes(obj.placement as PlacementOption)
      ? (obj.placement as PlacementOption)
      : d.placement;

    const lane = obj.lanePreset === undefined
      ? migrateLane(obj as { laneAuto?: unknown; laneWidth?: unknown }, screenWidth16x9())
      : {
          lanePreset: VALID_LANE_PRESETS.includes(obj.lanePreset as LanePreset) ? (obj.lanePreset as LanePreset) : d.lanePreset,
          laneBase: VALID_LANE_BASES.includes(obj.laneBase as LaneBase) ? (obj.laneBase as LaneBase) : d.laneBase,
          laneWidthPct: clampLanePct(clampNum(obj.laneWidthPct, LANE_PCT.min, LANE_PCT.max, d.laneWidthPct)),
        };

    return {
      side: obj.side === '2P' ? '2P' : '1P',
      ...lane,
      keyBeamLength: Math.round(clampNum(obj.keyBeamLength, 0, 100, d.keyBeamLength)),
      startDelaySec: Number(clampNum(obj.startDelaySec, 0, 4, d.startDelaySec).toFixed(1)),
      greenNumber: Math.round(clampNum(obj.greenNumber, GREEN_MIN, GREEN_MAX, d.greenNumber)),
      suddenPlus: Math.round(clampNum(obj.suddenPlus, 0, 850, d.suddenPlus)),
      suddenEnabled: obj.suddenEnabled === undefined ? d.suddenEnabled : Boolean(obj.suddenEnabled),
      lift: Math.round(clampNum(obj.lift, 0, 500, obj.lanePreset === undefined ? OLD_LIFT : d.lift)),
      fhs: obj.fhs === undefined ? d.fhs : Boolean(obj.fhs),
      hsStep: obj.hsStep === 0.25 ? 0.25 : 0.5,
      placement,
      placementSeed: Math.round(clampNum(obj.placementSeed, 1, 2_147_483_647, d.placementSeed)),
      playbackRate: Number(clampNum(obj.playbackRate, RATE_MIN, RATE_MAX, d.playbackRate).toFixed(2)),
      autoStepUpEnabled: Boolean(obj.autoStepUpEnabled),
      autoStepUpMeasures: obj.autoStepUpMeasures === 16 ? 16 : 8,
      autoStepUpDelta: Number(clampNum(obj.autoStepUpDelta, 0.02, 0.15, d.autoStepUpDelta).toFixed(2)),
      theaterMode: Boolean(obj.theaterMode),
      theaterAutoOnPlay: Boolean(obj.theaterAutoOnPlay),
      keySoundEnabled:
        obj.keySoundEnabled === undefined ? d.keySoundEnabled : Boolean(obj.keySoundEnabled),
      scratchSoundEnabled:
        obj.scratchSoundEnabled === undefined
          ? d.scratchSoundEnabled
          : Boolean(obj.scratchSoundEnabled),
      keySoundPreset: safeKeyPreset,
      scratchSoundPreset: safeScratchPreset,
      handclapVolume: Number(clampNum(obj.handclapVolume, 0, 1, d.handclapVolume).toFixed(2)),
      bmsSoundEnabled: obj.bmsSoundEnabled !== false,
      bmsKeyMode: obj.bmsKeyMode === 'auto' ? 'auto' : 'press',
      bmsBgmVolume: Number(clampNum(obj.bmsBgmVolume, 0, 1, d.bmsBgmVolume).toFixed(2)),
      bmsKeyVolume: Number(clampNum(obj.bmsKeyVolume, 0, 1, d.bmsKeyVolume).toFixed(2)),
      audioOffsetMs: Math.round(clampNum(obj.audioOffsetMs, -100, 100, d.audioOffsetMs)),
      judgeOffsetMs: Math.round(
        clampNum(obj.judgeOffsetMs, JUDGE_OFFSET_MIN, JUDGE_OFFSET_MAX, d.judgeOffsetMs)
      ),
      autoLatencyCompensation:
        obj.autoLatencyCompensation === undefined
          ? d.autoLatencyCompensation
          : Boolean(obj.autoLatencyCompensation),
      metronomeEnabled: Boolean(obj.metronomeEnabled),
      metronomeQuarterVolume: Number(
        clampNum(obj.metronomeQuarterVolume, 0, 1, d.metronomeQuarterVolume).toFixed(2)
      ),
      metronomeEighthVolume: Number(
        clampNum(obj.metronomeEighthVolume, 0, 1, d.metronomeEighthVolume).toFixed(2)
      ),
      metronomeOffbeatVolume: Number(
        clampNum(obj.metronomeOffbeatVolume, 0, 1, d.metronomeOffbeatVolume).toFixed(2)
      ),
      judgeEnabled: obj.judgeEnabled === undefined ? d.judgeEnabled : Boolean(obj.judgeEnabled),
      judgeTiming: isJudgeTiming(obj.judgeTiming) ? obj.judgeTiming : d.judgeTiming,
      gaugeType:
        isSelectGauge(obj.gaugeType)
          ? obj.gaugeType
          : d.gaugeType,
      gaugeShift: isGaugeShift(obj.gaugeShift) ? obj.gaugeShift : d.gaugeShift,
      judgePositionPct: Math.round(clampNum(obj.judgePositionPct, 10, 85, d.judgePositionPct)),
      judgeStyle:
        obj.judgeStyle === 'arcade-flash' ||
        obj.judgeStyle === 'fixed-color' ||
        obj.judgeStyle === 'monochrome' ||
        obj.judgeStyle === 'custom-image'
          ? (obj.judgeStyle as JudgeStyle)
          : d.judgeStyle,
      bombLevel:
        obj.bombLevel === 'off' || obj.bombLevel === 'weak' || obj.bombLevel === 'strong'
          ? (obj.bombLevel as BombLevel)
          : d.bombLevel,
      hcnLikeCn: obj.hcnLikeCn === true,
      noteDesign: oneOf(NOTE_DESIGNS, obj.noteDesign, d.noteDesign),
      cnDesign: oneOf(NOTE_DESIGNS, obj.cnDesign, d.cnDesign),
      noteHeightPx: Math.round(clampNum(obj.noteHeightPx ?? oldNoteHeight((obj as { noteThickness?: string }).noteThickness), NOTE_HEIGHT.min, NOTE_HEIGHT.max, d.noteHeightPx)),
      numbersAlways: obj.numbersAlways === true,
      frameEnabled: obj.frameEnabled !== false,
      fullComboEffect: obj.fullComboEffect !== false,
      scoreGraphEnabled: obj.scoreGraphEnabled !== false,
      bestLaneEnabled: obj.bestLaneEnabled === true,
      densityGraph: obj.densityGraph === true,
      bga: obj.bga === 'off' || obj.bga === 'images' ? obj.bga : d.bga,
      previewEnabled: obj.previewEnabled !== false,
      menuStyle: obj.menuStyle === 'overlay' ? 'overlay' : 'screen',
      scoreTarget: (['MAX', 'MAX-', 'AA', 'A'] as const).find((t) => t === obj.scoreTarget) ?? d.scoreTarget,
      showFastSlow: obj.showFastSlow === undefined ? d.showFastSlow : Boolean(obj.showFastSlow),
      showEarlyLateMs:
        obj.showEarlyLateMs === undefined ? d.showEarlyLateMs : Boolean(obj.showEarlyLateMs),
      scratchVisualMode:
        obj.scratchVisualMode === 'dim' ||
        obj.scratchVisualMode === 'scratch-only' ||
        obj.scratchVisualMode === 'normal'
          ? (obj.scratchVisualMode as ScratchVisualMode)
          : d.scratchVisualMode,
      colorPreset:
      
        obj.colorPreset === 'default' ||
        obj.colorPreset === 'colorblind-okabe' ||
        obj.colorPreset === 'high-contrast' ||
        obj.colorPreset === 'custom'
          ? (obj.colorPreset as ColorPalettePreset)
          : d.colorPreset,
      breakReminderMinutes: Math.round(
        clampNum(obj.breakReminderMinutes, 0, 120, d.breakReminderMinutes)
      ),
      
      colors: sanitizeColors(rawColors),
    };
  } catch {
    return { ...DEFAULT_PLAY_SETTINGS, colors: { ...DEFAULT_NOTE_COLORS } };
  }
}

export function savePlaySettings(settings: PlaySettings): void {
  try {
    storage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // 無視
  }
}

export function loadSavedCharts(): SavedChartItem[] {
  try {
    const raw = storage.getItem(SAVED_CHARTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
      .slice(0, 100)
      .map((item) => {
        const placement = VALID_PLACEMENTS.includes(item.placement as PlacementOption)
          ? (item.placement as PlacementOption)
          : undefined;
        const placementSeed =
          typeof item.placementSeed === 'number' && Number.isFinite(item.placementSeed)
            ? Math.round(clampNum(item.placementSeed, 1, 2_147_483_647, DEFAULT_PLAY_SETTINGS.placementSeed))
            : undefined;
        const playbackRate =
          typeof item.playbackRate === 'number' && Number.isFinite(item.playbackRate)
            ? Number(clampNum(item.playbackRate, RATE_MIN, RATE_MAX, 1.0).toFixed(2))
            : undefined;
        return {
          id: typeof item.id === 'string' ? item.id.slice(0, 32) : String(Date.now()),
          title: typeof item.title === 'string' ? item.title.slice(0, 60) : '無題の練習譜面',
          comment: typeof item.comment === 'string' ? item.comment.slice(0, 140) : '',
          createdAt: typeof item.createdAt === 'string' ? item.createdAt : '',
          config: sanitizeGeneratorConfig(item.config),
          placement,
          placementSeed,
          playbackRate,
        };
      });
  } catch {
    return [];
  }
}

export function saveSavedCharts(items: SavedChartItem[]): void {
  try {
    storage.setItem(SAVED_CHARTS_KEY, JSON.stringify(items.slice(0, 100)));
  } catch {
    // 無視
  }
}

// --- 共有コード ---

export interface ShareExtras {
  placement?: PlacementOption;
  placementSeed?: number;
  playbackRate?: number;
}

export interface DecodedShareResult {
  schemaVersion: 2;
  generatorVersion: string;
  title: string;
  comment: string;
  config: GeneratorConfig;
  placement?: PlacementOption;
  placementSeed?: number;
  playbackRate?: number;
}

export function encodeShareCode(
  config: GeneratorConfig,
  title: string,
  comment: string,
  extras?: ShareExtras
): string {
  const payload: Record<string, unknown> = {
    v: 2,
    gv: GENERATOR_VERSION,
    t: title.trim().slice(0, 60),
    c: comment.trim().slice(0, 140),
    g: sanitizeGeneratorConfig(config),
  };

  if (extras?.placement && VALID_PLACEMENTS.includes(extras.placement)) {
    payload.pl = extras.placement;
  }
  if (typeof extras?.placementSeed === 'number' && Number.isFinite(extras.placementSeed)) {
    payload.ps = Math.round(clampNum(extras.placementSeed, 1, 2_147_483_647, DEFAULT_PLAY_SETTINGS.placementSeed));
  }
  if (typeof extras?.playbackRate === 'number' && Number.isFinite(extras.playbackRate)) {
    payload.r = Number(clampNum(extras.playbackRate, RATE_MIN, RATE_MAX, 1.0).toFixed(2));
  }

  const body = encodeBase64Url(JSON.stringify(payload));
  const checksum = fnv1aHex(body);
  return `${SHARE_PREFIX}${checksum}.${body}`;
}

export function decodeShareCode(code: string): DecodedShareResult {
  const trimmed = code.trim();
  if (trimmed.length === 0) {
    throw new Error('共有コードを入力してください。');
  }
  if (trimmed.length > SHARE_CODE_MAX_LEN) {
    throw new Error(`共有コードが長すぎます（上限 ${SHARE_CODE_MAX_LEN} 文字）。`);
  }

  const prefix = ACCEPTED_SHARE_PREFIXES.find((p) => trimmed.startsWith(p));
  if (prefix) {
    const rest = trimmed.slice(prefix.length);
    const dotIdx = rest.indexOf('.');
    if (dotIdx !== 8) {
      throw new Error('共有コードの形式が不正です。');
    }
    const givenHash = rest.slice(0, 8).toLowerCase();
    const body = rest.slice(9);
    if (!body || fnv1aHex(body) !== givenHash) {
      throw new Error('共有コードが破損しているか、コピー時に文字が欠けています（チェックサム不一致）。');
    }

    const parsed = JSON.parse(decodeBase64Url(body)) as Record<string, unknown>;
    if (parsed.v !== 2) {
      throw new Error('未対応の共有コードスキーマバージョンです。');
    }
    const gv = typeof parsed.gv === 'string' ? parsed.gv : '';
    if (!(SUPPORTED_GENERATOR_VERSIONS as readonly string[]).includes(gv)) {
      throw new Error(`非対応のジェネレータバージョンです（${gv || '不明'}）。アプリを最新版へ更新してください。`);
    }

    const placement = VALID_PLACEMENTS.includes(parsed.pl as PlacementOption)
      ? (parsed.pl as PlacementOption)
      : undefined;
    const placementSeed =
      typeof parsed.ps === 'number' && Number.isFinite(parsed.ps)
        ? Math.round(clampNum(parsed.ps, 1, 2_147_483_647, DEFAULT_PLAY_SETTINGS.placementSeed))
        : undefined;
    const playbackRate =
      typeof parsed.r === 'number' && Number.isFinite(parsed.r)
        ? Number(clampNum(parsed.r, RATE_MIN, RATE_MAX, 1.0).toFixed(2))
        : undefined;

    return {
      schemaVersion: 2,
      generatorVersion: gv,
      title: typeof parsed.t === 'string' && parsed.t.trim() ? parsed.t.slice(0, 60) : '共有譜面',
      comment: typeof parsed.c === 'string' ? parsed.c.slice(0, 140) : '',
      config: sanitizeGeneratorConfig(parsed.g),
      placement,
      placementSeed,
      playbackRate,
    };
  }

  throw new Error(`共有コードは「${SHARE_PREFIX}」で始まる形式を入力してください。`);
}
