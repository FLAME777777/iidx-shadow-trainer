import type { CourseLink } from './course';
import type { GaugeFloor, KeptShift } from './gaugeShift';
import type { Stage } from './versus/clearRates';
import type { JudgeWindows } from './judge';
import type {
  BpmSegment,
  ChartNote,
  ChartSource,
  GaugeType,
  GeneratorConfig,
  InputEdgeKind,
  InputSource,
  JudgeCounts,
  JudgeTiming,
  PlacementOption,
  PlayHistoryEntry,
  PlaySettings,
} from './types';

export const RUN_SCHEMA_VERSION = 1;

/**
 * full        … 先頭ノーツから最後まで通した（分析・クリアランプの対象はこれだけ）
 * partial     … 途中から始めて最後まで到達した
 * loop        … A-B ループの1周
 * interrupted … 途中で止めた、または別の譜面へ移った
 */
export type RunOutcome = 'full' | 'partial' | 'loop' | 'interrupted';
export type RunStartKind = 'start' | 'seek' | 'loop';

/** 打鍵以外でプレイの進み方を変えた操作。atInput は、その操作より前に記録された入力の件数。 */
export type RunControl = { atInput: number; watermarkMs: number | null; chartMs: number } & (
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'rate'; rate: number }
  | { type: 'gauge'; gaugeType: GaugeType }
  | { type: 'extend'; noteCount: number }
);

/** 入力ログ（列指向）。1打鍵ずつ間引かずに持つ。 */
export interface InputColumns {
  count: number;
  lane: Uint8Array;
  /** 0: press, 1: release */
  kind: Uint8Array;
  /** 0: keyboard, 1: gamepad */
  source: Uint8Array;
  /** 判定に渡したか（打鍵判定 OFF 中の入力は 0） */
  judged: Uint8Array;
  /** 判定に使った譜面時刻（オフセット適用後） */
  chartMs: Float64Array;
  /** 入力を観測した実時刻（performance.now 基準、倍率の影響を受けない） */
  perfMs: Float64Array;
  /** 機器側の時刻（Gamepad.timestamp）。取れない場合は NaN */
  deviceMs: Float64Array;
  /** 観測の時間分解能（パッドは取得間隔、キーボードは 0） */
  quantMs: Float64Array;
  /** この入力の直前に見逃し処理が確定していた譜面時刻。未処理なら NaN */
  watermarkMs: Float64Array;
}

export interface RunDigest {
  judgedCount: number;
  totalJudgements: number;
  exScore: number;
  maxCombo: number;
  gauge: number;
  gaugeDeadAtMs: number | null;
  fastCount: number;
  slowCount: number;
  counts: JudgeCounts;
  /** 全判定（ノーツ・種別・ズレ）の列から求めたハッシュ */
  recordsHash: string;
}

export interface RunVersions {
  app: string;
  generator: string;
  placement: string;
  judge: string;
}

export interface RunRecord {
  kind: 'run';
  schemaVersion: number;
  id: string;
  startedAt: string;
  endedAt: string;
  versions: RunVersions;
  chartHash: string;
  config: GeneratorConfig;
  /** BMS など、生成したのではない譜面の出どころ。config は配置の計算にしか使わない */
  source?: ChartSource;
  placement: PlacementOption;
  placementSeed: number;
  start: { kind: RunStartKind; chartMs: number };
  outcome: RunOutcome;
  initialGaugeType: GaugeType;
  /** ゲージが0になったときの扱いのうち、採点が変わるもの。使わなかった記録にはない */
  gaugeShift?: KeptShift;
  /** under と best が下がる、いちばん下。NORMAL より下がなかったころの記録にはなく、normal とみなす */
  gaugeFloor?: GaugeFloor;
  /** 達成した段階（MATCH-002）。大会の自己ベスト選びに使う。受け取った側は、打鍵から求め直す */
  stage?: Stage;
  /** 段位の1曲として遊んだもの。曲ごとの成績や自己ベストには数えない */
  course?: CourseLink;
  /** 使った判定幅。選べるようになる前の記録にはなく、normal とみなす */
  judgeTiming?: { id: JudgeTiming; windows: JudgeWindows };
  initialRate: number;
  initialNoteCount: number;
  finalWatermarkMs: number | null;
  controls: RunControl[];
  /** プレイ開始時の表示・判定・音の設定 */
  settings: PlaySettings;
  gamepadId: string | null;
  estimatedHz: number;
  digest: RunDigest;
  entry: PlayHistoryEntry;
}

/** 記録形式の導入前に localStorage へ保存されていた履歴。再生はできない。 */
export interface LegacyRunRecord {
  kind: 'legacy';
  id: string;
  startedAt: string;
  entry: PlayHistoryEntry;
}

export type StoredRun = RunRecord | LegacyRunRecord;

/** 実際に流れた譜面。生成方法が将来変わっても再生できるよう、ノーツそのものを残す。 */
export interface StoredChart {
  hash: string;
  leadInBeats: number;
  bpmTimeline: BpmSegment[];
  notes: ChartNote[];
  /** 小節線の位置。4拍ごとでない譜面だけが持つ */
  barLines?: number[];
}

export interface RunBundle {
  record: RunRecord;
  chart: StoredChart;
  inputs: InputColumns;
}

export interface InputSample {
  lane: number;
  kind: InputEdgeKind;
  source: InputSource;
  chartMs: number;
  perfMs: number;
  deviceMs?: number;
  quantMs: number;
}
