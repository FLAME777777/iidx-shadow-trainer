import type { BestRun, PlayAnalysis } from './playAnalysis';
import type { TraitTag } from './chartTraits';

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
/** 連皿の型。体力型・技巧型・高速バースト型・実戦型 */
export type RensaraStyle = 'stamina' | 'tricky' | 'burst' | 'combat';
export type ScratchRhythmMode = '16' | '12' | '24' | 'musical-mix';
export type CnLength = 'long' | 'short';
export type CnStyle = 'hold-and-tap' | 'complex-swap' | 'mixed';
export type StairsDivision = 12 | 16 | 24 | 32 | 'mix';
export type GachiDivision = 'auto' | 8 | 12 | 16;
export type ReliefLevel = 'standard' | 'hard' | 'none';
export type JackMode = 'standard' | 'strict' | 'wild';
export type PlaySide = '1P' | '2P';
export type NoteType = 0 | 1; // 0: 通常ノーツ, 1: チャージノーツ(CN)

export type KeySoundPreset = 'light-click' | 'crisp-clap' | 'wood-tick' | 'custom';
export type ScratchSoundPreset = 'deep-perc' | 'vinyl-zip' | 'low-thud' | 'custom';

export type InputSource = 'keyboard' | 'gamepad';
export type InputEdgeKind = 'press' | 'release';

export type JudgeKind = 'PGREAT' | 'GREAT' | 'GOOD' | 'BAD' | 'POOR';
/** 遊ぶ前に選べるゲージ */
export type SelectGauge = 'normal' | 'hard' | 'ex-hard';
/** easy と assist-easy は、上のゲージから下がったときだけ使う（AID-011） */
/** class は段位のゲージ。設定では選べない */
export type GaugeType = 'assist-easy' | 'easy' | SelectGauge | 'class';
/** 判定幅の設定。normal は IIDX、easy は LR2 の EASY、hard は LR2 の HARD に合わせる */
export type JudgeTiming = 'easy' | 'normal' | 'hard';
export type NoteDesign = 'default' | 'simple' | 'pastel' | 'photon' | 'light';
export type JudgeStyle = 'arcade-flash' | 'fixed-color' | 'monochrome' | 'custom-image';
/** 叩いた所の光（ボム）の強さ */
export type BombLevel = 'off' | 'weak' | 'strong';
export type ScratchVisualMode = 'normal' | 'dim' | 'scratch-only';
export type ColorPalettePreset = 'default' | 'colorblind-okabe' | 'high-contrast' | 'custom';

export interface TimingDiagnosticsSnapshot {
  estimatedHz: number;
  medianFrameMs: number;
  isLowRefreshWarning: boolean;
  outputLatencyMs: number;
  clockMode: 'outputTimestamp' | 'latencyFallback' | 'uninitialized';
  recordedPressCount: number;
}

export interface JudgeRecord {
  noteId: number;
  lane: number;
  phase: 'tap' | 'cn-head' | 'cn-tail' | 'empty';
  judge: JudgeKind;
  deltaMs: number; // 入力時刻 - 目標時刻 (負=FAST, 正=SLOW, 見逃し=NaN)
  targetTimeMs: number;
  isFast: boolean;
  isSlow: boolean;
  isEmptyPoor: boolean;
  missed: boolean;
}

export interface JudgeFeedback {
  judge: JudgeKind;
  combo: number;
  deltaMs: number;
  isFast: boolean;
  isSlow: boolean;
  isEmptyPoor: boolean;
  shownAtPerfMs: number;
}

export interface GaugeSample {
  timeMs: number;
  gauge: number;
}

export interface JudgeCounts {
  PGREAT: number;
  GREAT: number;
  GOOD: number;
  BAD: number;
  POOR: number;
  emptyPoor: number;
}

export interface JudgeLiveSnapshot {
  gaugeType: GaugeType;
  gauge: number;
  gaugeDead: boolean;
  /** ゲージがなくなり、ノーツが反応しなくなっている */
  frozen: boolean;
  /** 遊ぶ前に選んだゲージ */
  selectedGauge: GaugeType;
  /** 選んだゲージに届かなくても、達成している段階。扱い（AID-009・010）によらず計算する（MATCH-002） */
  fallback: 'easy' | 'assist-easy' | null;
  gaugeDeadAtMs: number | null;
  exScore: number;
  maxPossibleEx: number;
  judgedCount: number;
  totalJudgements: number;
  scoreRate: number;
  djLevel: 'AAA' | 'AA' | 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
  combo: number;
  maxCombo: number;
  counts: JudgeCounts;
  fastCount: number;
  slowCount: number;
  lastFeedback: JudgeFeedback | null;
  consumedNoteIds: ReadonlySet<number>;
  holdingNoteIds: ReadonlySet<number>;
  failedCnIds: ReadonlySet<number>;
  completedCnIds: ReadonlySet<number>;
  /** レーンごとの、最後に GREAT 以上で取った判定と時刻（performance.now 基準） */
  laneHits: readonly (LaneHit | null)[];
  /** 最後の判定でフルコンボになった時刻（performance.now 基準） */
  fullComboAtPerfMs: number | null;
}

export interface LaneHit {
  judge: JudgeKind;
  atPerfMs: number;
}

export interface JudgeSkinAsset {
  kind: JudgeKind;
  name: string;
  objectUrl: string;
  image: HTMLImageElement;
}

export interface NoteColors {
  whiteKey: string;
  blueKey: string;
  scratch: string;
  judgeLine: string;
  /** CN の始点・終点と帯。cnScratch は BSS */
  cnWhite: string;
  cnBlue: string;
  cnScratch: string;
  /** 押している間の光。cnBody は白鍵の CN */
  cnBody: string;
  cnBlueLit: string;
  cnScratchLit: string;
  /** HCN。hcnScratch は HBSS */
  hcnWhite: string;
  hcnBlue: string;
  hcnScratch: string;
  mss: string;
  /** キービーム。皿・白鍵・黒鍵 */
  beamScratch: string;
  beamWhite: string;
  beamBlue: string;
}

export interface BpmSegment {
  beat: number;
  bpm: number;
  timeMs: number;
  /** 譜面が止まっている区間（BMS の STOP）。次の区間が始まるまで、拍が進まない */
  stop?: true;
}

/** 生成したのではない譜面の出どころ */
export interface ChartSource {
  kind: 'bms';
  /** 譜面を指す鍵。記録・難易度表・ほかのプレイヤーの成績と、これで結びつける */
  md5: string;
  /** ファイルの中身の確認用。譜面を受け渡すときだけ、計算できれば付ける */
  sha256?: string;
  /** 曲の特徴から合成した練習譜面。もとにした譜面の鍵 */
  practiceOf?: string;
  title: string;
  artist: string;
  level: string;
}

export interface ChartNote {
  id: number;
  t: number;
  timeMs: number;
  l: number; // 0: スクラッチ, 1-7: 鍵盤
  type: NoteType;
  end?: number;
  endTimeMs?: number;
  /** HCN（皿なら HBSS）。それ以外の CN は持たない */
  hell?: true;
  /**
   * MSS の何番目の区間か（0から）。皿の CN を、終点と次の始点が同じ時刻になるようにつないで表す。
   * 中間点は、前の区間の終わりと次の区間の始まりの2回、判定される。
   */
  mss?: number;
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
  jackMode: JackMode;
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
  /** 連皿の最小間隔（ms、等倍のとき）。指定しなければレベルで決まる */
  scratchMinGapMs?: number;
  /** 連皿の型。2つ以上なら4小節ごとに切り替える。体力型だけのときは持たない */
  rensaraStyles?: RensaraStyle[];
  /** 鍵盤の譜面（mix）に連皿を重ねる。alternate は4小節ごとに、散らした皿と切り替える */
  rensaraOverlay?: 'all' | 'alternate';
  /** CN のうち HCN にする範囲。なしなら持たない */
  hcn?: 'some' | 'all';
  /** 皿の長押しを入れないとき */
  bss?: 'off';
  mss?: 'off';
  /** CN の長さの傾向。おまかせなら持たない */
  cnLength?: CnLength;
  /** CN だけの譜面で、レベルを BMS の LN 専門譜面の範囲にする。IIDX の範囲なら持たない */
  cnRange?: 'bms';
  /** 縦連の続き方。無ければ4回まで。long なら8回まで続く縦連も出す */
  jackRun?: 'long';
  /** 皿の量の倍率（0.3〜1）。レーダーの上限に収めるために自動で入る。省略時は 1 */
  scratchEase?: number;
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
  mixBlockMeasures: 2 | 4 | 8;
  mixModes: MixableMode[];
  /** 使う鍵盤（1〜7 の昇順）。7鍵すべてを使うときは持たない */
  keyLanes?: number[];
  /** 鍵盤ごとの量をそろえる。使わないときは持たない */
  evenKeys?: true;
  /** 皿と同時に来る鍵盤（番号の小さい側／大きい側／2鍵以上の同時押し）。おまかせなら持たない */
  scratchKeys?: 'left' | 'right' | 'chord';
  /** scratchKeys があるとき、鍵盤を重ねる皿の割合（0〜1） */
  scratchOverlap?: number;
  /** できあがった譜面への分解・変形。使わないときは持たない */
  arrange?: ArrangeConfig;
}

/** 分解・変形。どれも指定したものだけを持つ */
export interface ArrangeConfig {
  /** 鍵盤を右へずらす数（1〜6）。端を越えたら反対側から続ける */
  shift?: number;
  /** 同時押しを左右対称にする。alternate は4小節ごとに元の形と切り替える */
  symmetry?: 'on' | 'alternate';
  /** 残す鍵盤 */
  keepLanes?: number[];
  /** 分解の段階。1 が最も少なく、指定なしが元の形 */
  thin?: 1 | 2 | 3;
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
  /** 小節線の位置。4拍ごとでない譜面だけが持つ */
  barLines?: number[];
  /** 生成した譜面は持たない */
  source?: ChartSource;
  _state: {
    nextId: number;
    chunkIndex: number;
    lastLaneEndMs: number[];
    activeCnEndMs: number[];
    prevLanes: number[];
  };
}

/** スコアグラフの目標 */
export type ScoreTarget = 'MAX' | 'MAX-' | 'AAA' | 'AA' | 'A';

/**
 * HARD・EX-HARD のゲージが0になったときの扱い。beatoraja の Gauge Auto Shift と同じ5つ（docs/specs/play-aids.md の AID-009）
 * end: その場で終わる（NONE） / continue: 最後まで流す（CONTINUE） / groove: NORMAL へ移る（SURVIVAL TO GROOVE）
 * best: いつも、クリアできるいちばん上のゲージ（BEST CLEAR） / under: 選んだゲージから下で、クリアできるいちばん上（SELECT TO UNDER）
 */
export type GaugeShift = 'end' | 'continue' | 'groove' | 'best' | 'under' | MatchShift;
/** 大会とアリーナで選べるもの。freeze: 曲は流れるが、押してもノーツが反応しない（AID-010） / under: 上と同じ */
export type MatchShift = 'freeze' | 'under';

export type LaneBase = 'ac' | 'beatoraja' | 'lr2';
export type LanePreset = LaneBase | 'custom';

/** images は画像だけ、all は動画も */
export type BgaMode = 'off' | 'images' | 'all';
export type MenuStyle = 'screen' | 'overlay';

export interface PlaySettings {
  side: PlaySide;
  lanePreset: LanePreset;
  /** 自分で調整するときの、幅のほか（位置・高さ・鍵の比）の元 */
  laneBase: LaneBase;
  /** 自分で調整するときの幅。16:9 の画面の幅に対する % */
  laneWidthPct: number;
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
  /** BMS の曲とキー音を鳴らす */
  bmsSoundEnabled: boolean;
  /** press は叩いた瞬間、auto は譜面どおり */
  bmsKeyMode: 'press' | 'auto';
  bmsBgmVolume: number;
  bmsKeyVolume: number;
  audioOffsetMs: number;
  judgeOffsetMs: number;
  autoLatencyCompensation: boolean;
  metronomeEnabled: boolean;
  metronomeQuarterVolume: number;
  metronomeEighthVolume: number;
  metronomeOffbeatVolume: number;
  judgeEnabled: boolean;
  judgeTiming: JudgeTiming;
  gaugeType: SelectGauge;
  gaugeShift: GaugeShift;
  judgePositionPct: number;
  judgeStyle: JudgeStyle;
  bombLevel: BombLevel;
  /** HCN を CN と同じ色で描く */
  hcnLikeCn: boolean;
  noteDesign: NoteDesign;
  /** CN・BSS・MSS・HCN の始点と終点 */
  cnDesign: NoteDesign;
  /** 1080p の画面での、ノーツの厚さ（px）。ほかの大きさでは、画面の高さに比例させる */
  noteHeightPx: number;
  /** 白数字と緑数字を、いつも出しておく。false なら E1（START）を押している間だけ */
  numbersAlways: boolean;
  /** レーンの枠と、下の台座を描く */
  frameEnabled: boolean;
  fullComboEffect: boolean;
  /** プレイ中に、レーンの横へ縦のスコアグラフを出す */
  scoreGraphEnabled: boolean;
  /** 自己ベストのプレイを、横のレーンで同時に流す */
  bestLaneEnabled: boolean;
  /** BMS のプレイ中に、小節ごとのグラフを出す。練習ではいつも出る */
  densityGraph: boolean;
  /** BMS の映像と画像を出す */
  bga: BgaMode;
  /** 選曲で、曲の試し聞きを鳴らす */
  previewEnabled: boolean;
  /** モードを選ぶ画面を、別の画面にするか、タイトルに重ねるか */
  menuStyle: MenuStyle;
  scoreTarget: ScoreTarget;
  showFastSlow: boolean;
  showEarlyLateMs: boolean;
  scratchVisualMode: ScratchVisualMode;
  colorPreset: ColorPalettePreset;
  breakReminderMinutes: number;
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

  export type ClearLamp =
  | 'FULL COMBO'
  | 'EX-HARD CLEAR'
  | 'HARD CLEAR'
  | 'CLEAR'
  | 'EASY CLEAR'
  | 'ASSIST CLEAR'
  | 'FAILED'
  | 'PRACTICE';

export interface TimingBin {
  fromMs: number;
  toMs: number;
  count: number;
  isPgreatZone: boolean;
}

export interface LaneSyncStat {
  lane: number; // 0: 皿, 1-7: 鍵盤
  totalNotes: number;
  hitCount: number;
  missCount: number;
  emptyPoorCount: number;
  missRate: number;
  meanMs: number | null;
  sdMs: number | null;
  chordDropCount: number;
}

export interface ResultSummary {
  clearLamp: ClearLamp;
  meanMs: number | null;
  medianMs: number | null;
  sdMs: number | null;
  validTimingSamples: number;
  histogram: TimingBin[];
  laneStats: LaneSyncStat[];
  weakestLane: number | null;
  partialChordDropGroups: number;
  evaluatedChordGroups: number;
}

export interface PlayResultPayload {
  source?: ChartSource;
  outcome: 'full' | 'partial' | 'loop' | 'interrupted';
  /** 途中で終わらせた */
  stopped?: boolean;
  traitLabel: string;
  levelLabel: string;
  tableTag: string;
  bpm: number;
  playbackRate: number;
  placementLabel: string;
  seed: number;
  snapshot: JudgeLiveSnapshot;
  gaugeHistory: GaugeSample[];
  summary: ResultSummary;
  /** FAST・SLOW 別、小節別、レーン別の内訳と、スコアの伸び方 */
  analysis: PlayAnalysis;
  /** 左の鍵盤から順に、元の譜面の何番が来ているか。ノーツごとに変わる配置では null */
  laneOrder: number[] | null;
  /** このプレイより前の、同じ譜面の最高記録 */
  best: BestRun | null;
  chartDurationMs: number;
  estimatedHz: number;
  isLowRefreshWarning: boolean;
}

export interface PlayHistoryEntry {
  id: string;
  playedAt: string;
  mode: ChartMode;
  level: DifficultyLevel;
  bpm: number;
  playbackRate: number; // 開始時の倍率
  finalPlaybackRate?: number; // 途中で倍率が変わった場合の終了時の倍率
  placement: PlacementOption;
  seed: number;
  scoreRate: number; // 0..1
  exScore: number;
  maxPossibleEx: number;
  djLevel: 'AAA' | 'AA' | 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
  clearLamp: ClearLamp;
  gaugeType: GaugeType;
  missRate: number; // 0..1
  meanMs: number | null;
  sdMs: number | null;
  weakestLane: number | null;
  /** 判定幅の設定。選べるようになる前の記録にはなく、normal とみなす */
  judgeTiming?: JudgeTiming;
  /** レベルが CN の BMS 範囲のもの。IIDX の範囲とは別の物差しなので、まとめて集計しない */
  cnRange?: 'bms';
  /** 譜面の ID。実際に流れた譜面（配置オプションの適用後）の中身から決まる */
  chartHash?: string;
  /** BAD と POOR の合計（空打ちの POOR を含む） */
  bp?: number;
  maxCombo?: number;
  /** この譜面を通した回数。保存はせず、記録を読むたびに数える */
  playCount?: number;
}

export interface ModeAnalyticsRow {
  mode: ChartMode;
  /** CN の BMS 範囲の行。総合平均には含めず、差も出さない */
  cnRange?: 'bms';
  label: string;
  playCount: number;
  avgScoreRate: number | null; // 0..1
  bestScoreRate: number | null; // 0..1
  avgLevel: number | null;
  avgMissRate: number | null;
  avgSdMs: number | null;
  diffFromOverallPct: number | null; // 全系統平均との差（ポイント：例 +4.2 / -5.8）
  status: 'strong' | 'neutral' | 'weak' | 'unplayed';
  confidence: 'low' | 'medium' | 'high';
}

export interface AnalyticsProfile {
  totalPlays: number;
  playedModeCount: number;
  overallAvgScoreRate: number | null; // 0..1
  rows: ModeAnalyticsRow[];
  topStrengths: ModeAnalyticsRow[];
  topWeaknesses: ModeAnalyticsRow[];
}

export interface CountermeasureLaunchSpec {
  title: string;
  reason: string;
  presetId?: string;
  config: GeneratorConfig;
  placement: PlacementOption;
  playbackRate: number;
  /** 狙った傾向。あれば、その傾向が出ることを確かめた Seed をそのまま使う */
  targetTags?: TraitTag[];
}

export interface WeaknessMenuItem {
  id: string;
  title: string;
  subtitle: string;
  recommendedText: string;
  guide: string;
  presetId: string;
  level: DifficultyLevel;
  playbackRate: number;
  placement: PlacementOption;
  configPatch?: Partial<GeneratorConfig>;
}
