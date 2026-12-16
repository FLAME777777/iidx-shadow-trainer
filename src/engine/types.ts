export type ChartMode =
  | 'randa'
  | 'stairs'
  | 'gachi'
  | 'sran'
  | 'zure'
  | 'soflan'
  | 'axis'
  | 'mix';

export type MixableMode = Exclude<ChartMode, 'mix'>;
export type SoflanType = 'step-up' | 'rapid-ramp' | 'sudden-shift';
export type PlaySide = '1P' | '2P';
export type NoteType = 0 | 1; // 0: 通常ノーツ, 1: チャージノーツ(CN)

export type KeySoundPreset = 'light-click' | 'crisp-clap' | 'wood-tick' | 'custom';
export type ScratchSoundPreset = 'deep-perc' | 'vinyl-zip' | 'low-thud' | 'custom';

export interface BpmSegment {
  beat: number;
  bpm: number;
  timeMs: number;
}

export interface ChartNote {
  id: number;
  t: number;          // 拍位置 (4/4拍子で1小節=4.0)
  timeMs: number;     // 判定ライン到達時刻 (ms)
  l: number;          // 0: スクラッチ, 1-7: 鍵盤
  type: NoteType;
  end?: number;       // CN終点の拍位置
  endTimeMs?: number; // CN終点の到達時刻 (ms)
}

export interface MeasureStat {
  measure: number; // 1始まりの小節番号
  normal: number;  // 通常鍵盤ノーツ数（棒グラフ: 白）
  cn: number;      // CN数（棒グラフ: 青）
  scratch: number; // スクラッチ数（棒グラフ: 赤）
  total: number;
  mode: MixableMode;
  bpm: number;
}

export interface GeneratorConfig {
  mode: ChartMode;
  bpm: number;
  density: number;
  measures: number;
  infinite: boolean;
  sranGuardMs: number;
  scratchRate: number;
  cnEnabled: boolean;
  cnRate: number;
  seed: number;
  // 階段オプション
  stairsDivision: 16 | 24 | 32;
  stairsTurn: boolean;
  stairsRandomize: boolean;
  // ガチ押しオプション
  gachiSran: boolean;
  // ズレ・認識難オプション
  zureDivision: 24 | 32 | 48;
  zureRate: number;
  // ソフランオプション
  soflanType: SoflanType;
  soflanMinBpm: number;
  soflanMaxBpm: number;
  // 軸・トリルオプション
  axisCount: 1 | 2;
  axisDivision: 8 | 16;
  axisTrillRate: number;
  // 総合Mixオプション
  mixBlockMeasures: 4 | 8;
  mixModes: MixableMode[];
}

export interface ChartData {
  config: GeneratorConfig;
  leadInBeats: number;
  referenceBpm: number; // 緑数字・HSの基準となるBPM（ソフラン時は最大BPM）
  bpmTimeline: BpmSegment[];
  notes: ChartNote[];
  measureStats: MeasureStat[];
  totalMeasures: number;
  totalDurationMs: number;
  // 無限モード継ぎ足し用の内部状態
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
  keyBeamLength: number; // 0(OFF) ~ 100(%)
  startDelaySec: number;
  greenNumber: number;
  suddenPlus: number;
  suddenEnabled: boolean;
  lift: number;
  fhs: boolean;
  hsStep: 0.25 | 0.5;
  keySoundEnabled: boolean;
  scratchSoundEnabled: boolean;
  keySoundPreset: KeySoundPreset;
  scratchSoundPreset: ScratchSoundPreset;
  handclapVolume: number;
  audioOffsetMs: number;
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