export type ChartMode = 'randa' | 'stairs' | 'gachi' | 'sran';
export type PlaySide = '1P' | '2P';
export type NoteType = 0 | 1; // 0: 通常ノーツ, 1: チャージノーツ(CN)

export interface ChartNote {
  id: number;
  t: number;          // 拍位置 (4/4拍子で1小節=4.0、先頭1小節は予備待機)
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
}

export interface GeneratorConfig {
  mode: ChartMode;
  bpm: number;              // 80 ~ 300
  density: number;          // 目標密度 (notes/sec)
  measures: number;         // 生成小節数 (4 ~ 1024)
  sranGuardMs: number;      // 同一レーン最小間隔 (ms)
  scratchRate: number;      // 皿混入率 (0 ~ 0.6)
  cnEnabled: boolean;       // CN生成ON/OFF
  cnRate: number;           // CN混入率 (0 ~ 0.25)
  seed: number;             // 再現用シード値
  stairsDivision: 16 | 24 | 32;
  stairsTurn: boolean;      // 折り返し階段
  stairsRandomize: boolean; // 崩し階段(RANDOM相当)
  gachiSran: boolean;       // ガチ押しへの縦連(S乱要素)混入
}

export interface ChartData {
  config: GeneratorConfig;
  leadInBeats: number;
  notes: ChartNote[];
  measureStats: MeasureStat[];
  totalDurationMs: number;
}

export interface PlaySettings {
  side: PlaySide;
  laneWidth: number;      // プレイレーン横幅 (220 ~ 640 px)
  startDelaySec: number;  // スタート前の準備時間 (0 ~ 4.0 秒)
  greenNumber: number;    // 緑数字 (150 ~ 600)
  suddenPlus: number;     // SUDDEN+ 白数字 (0 ~ 850)
  suddenEnabled: boolean; // SUDDEN+ ON/OFF
  lift: number;           // LIFT 白数字 (0 ~ 500)
  fhs: boolean;           // フローティングハイスピード
  handclapEnabled: boolean;
  handclapVolume: number; // 0 ~ 1
  audioOffsetMs: number;  // -100 ~ +100
}