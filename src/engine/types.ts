export type ChartMode =
  | 'randa'
  | 'stairs'
  | 'gachi'
  | 'chord'
  | 'scratch'
  | 'cn'
  | 'sran'
  | 'zure'
  | 'soflan'
  | 'axis'
  | 'drill'
  | 'mix';

export type MixableMode = Exclude<ChartMode, 'mix' | 'drill'>;

export type DifficultyLevel =
  | 1
  | 2
  | 3
  | 4
  | 5
  | 6
  | 7
  | 8
  | 9
  | 10
  | 11
  | 12
  | 13
  | 14
  | 15
  | 16;

export type PlacementOption =
  | 'regular'
  | 'mirror'
  | 'random'
  | 'r-random'
  | 's-random'
  | 'h-random'
  | 's-random-pure'
  | 'all-scratch'
  | 'no-scratch'
  | 'alt-mirror';

export type DrillPatternId =
  | 'double-trill'
  | 'denim'
  | 'adjacent'
  | 'double-stairs'
  | 'onehand-drill'
  | 'scratch-pattern'
  | 'jack-pattern'
  | 'cn-stairs';

export type SoflanType = 'step-up' | 'rapid-ramp' | 'sudden-shift';
export type ScratchStyle = 'complex' | 'rensara';
export type ScratchRhythmMode = '16' | '12' | '24' | 'musical-mix';
export type CnStyle = 'hold-and-tap' | 'complex-swap' | 'mixed';
export type StairsDivision = 12 | 16 | 24 | 32 | 'mix';
export type GachiDivision = 'auto' | 8 | 12 | 16;
export type ReliefLevel = 'standard' | 'hard' | 'none';
export type PlaySide = '1P' | '2P';
export type NoteType = 0 | 1; // 0: 通常ノーツ, 1: チャージノーツ(CN)

export type KeySoundPreset = 'light-click' | 'crisp-clap' | 'wood-tick' | 'custom';
export type ScratchSoundPreset = 'deep-perc' | 'vinyl-zip' | 'low-thud' | 'custom';

export type InputSource = 'keyboard' | 'gamepad';
export type InputEdgeKind = 'press' | 'release';

export interface InputEventRecord {
  lane: number; // 0: スクラッチ, 1-7: 鍵盤
  kind: InputEdgeKind;
  source: InputSource;
  perfTimeMs: number;
  chartTimeMs: number;
  quantizationMs: number;
}

export interface TimingDiagnosticsSnapshot {
  estimatedHz: number;
  medianFrameMs: number;
  isLowRefreshWarning: boolean;
  outputLatencyMs: number;
  clockMode: 'outputTimestamp' | 'latencyFallback' | 'uninitialized';
  recordedPressCount: number;
}

export interface NoteColors {
  whiteKey: string;
  blueKey: string;
  scratch: string;
  cnBody: string;
  judgeLine: string;
}

export interface BpmSegment {
  beat: number;
  bpm: number;
  timeMs: number;
}

export interface ChartNote {
  id: number;
  t: number;
  timeMs: number;
  l: number; // 0: スクラッチ, 1-7: 鍵盤
  type: NoteType;
  end?: number;
  endTimeMs?: number;
}

export interface MeasureStat {
  measure: number;
  normal: number;
  cn: number;
  scratch: number;
  total: number;
  mode: Exclude<ChartMode, 'mix'>;
  bpm: number;
}

export interface GeneratorConfig {
  mode: ChartMode;
  level: DifficultyLevel;
  bpm: number;
  density: number;
  measures: number;
  infinite: boolean;
  sranGuardMs: number;
  scratchRate: number;
  cnEnabled: boolean;
  cnRate: number;
  reliefLevel: ReliefLevel;
  handBalance: number;
  seed: number;
  stairsDivision: StairsDivision;
  stairsTurn: boolean;
  stairsRandomize: boolean;
  gachiDivision: GachiDivision;
  gachiSran: boolean;
  chordAvgCount: number;
  scratchStyle: ScratchStyle;
  scratchRhythm: ScratchRhythmMode;
  cnStyle: CnStyle;
  cnMaxHolds: 1 | 2 | 3;
  zureDivision: 24 | 32 | 48;
  zureRate: number;
  soflanType: SoflanType;
  soflanMinBpm: number;
  soflanMaxBpm: number;
  axisCount: 1 | 2;
  axisDivision: 8 | 16;
  axisTrillRate: number;
  drillPattern: DrillPatternId;
  drillMirrorAlternate: boolean;
  mixBlockMeasures: 4 | 8;
  mixModes: MixableMode[];
}

export interface ChartData {
  config: GeneratorConfig;
  leadInBeats: number;
  referenceBpm: number;
  bpmTimeline: BpmSegment[];
  notes: ChartNote[];
  measureStats: MeasureStat[];
  totalMeasures: number;
  totalDurationMs: number;
  _state: {
    nextId: number;
    chunkIndex: number;
    lastLaneEndMs: number[];
    activeCnEndMs: number[];
    prevLanes: number[];
  };
}

export interface PlaySettings {
  side: PlaySide;
  laneWidth: number;
  keyBeamLength: number;
  startDelaySec: number;
  greenNumber: number;
  suddenPlus: number;
  suddenEnabled: boolean;
  lift: number;
  fhs: boolean;
  hsStep: 0.25 | 0.5;
  placement: PlacementOption;
  placementSeed: number;
  playbackRate: number;
  autoStepUpEnabled: boolean;
  autoStepUpMeasures: 8 | 16;
  autoStepUpDelta: number;
  theaterMode: boolean;
  theaterAutoOnPlay: boolean;
  keySoundEnabled: boolean;
  scratchSoundEnabled: boolean;
  keySoundPreset: KeySoundPreset;
  scratchSoundPreset: ScratchSoundPreset;
  handclapVolume: number;
  audioOffsetMs: number;
  judgeOffsetMs: number;
  autoLatencyCompensation: boolean;
  metronomeEnabled: boolean;
  metronomeQuarterVolume: number;
  metronomeEighthVolume: number;
  metronomeOffbeatVolume: number;
  colors: NoteColors;
}

export interface SavedChartItem {
  id: string;
  title: string;
  comment: string;
  createdAt: string;
  config: GeneratorConfig;
  placement?: PlacementOption;
  placementSeed?: number;
  playbackRate?: number;
}

export interface CoverMediaAsset {
  slot: 'sudden' | 'lift';
  kind: 'image' | 'video';
  name: string;
  objectUrl: string;
  element: HTMLImageElement | HTMLVideoElement;
}

export interface ControllerMapping {
  keys: [number, number, number, number, number, number, number];
  e1: number;
  e2: number;
  e3: number;
  e4: number;
  scratchAxis: number;
  scratchSensitivity: number;
  scratchInvert: boolean;
}

export type CaptureTarget =
  | 'key1'
  | 'key2'
  | 'key3'
  | 'key4'
  | 'key5'
  | 'key6'
  | 'key7'
  | 'e1'
  | 'e2'
  | 'e3'
  | 'e4'
  | 'scratchAxis'
  | null;