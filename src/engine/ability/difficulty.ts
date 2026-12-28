import type { DifficultyTable, TableEntry } from '../bms/difficultyTable';
import { BMS_RADAR_AXES } from '../bms/bmsRadar';
import type { BmsRadarAxis, BmsRadarValues } from '../bms/bmsRadar';
import type { BmsOption } from '../bms/bmsPlay';
import { BAND_CENTERS, BAND_MEDIANS, RADAR_TO_DIFFICULTY, TRAIT_SCALES } from './calibration';
import { FITTED_SYMBOLS, entriesOf, fitTableScale, scaleValue } from './tableScale';
import type { TableScale } from './tableScale';

/**
 * 難易度のものさし。☆と▽の数字をそのまま使い、★と▼は 12 から先へ、1つ上がるごとに 0.3 進める。
 * ★の1段は☆の1段より細かい（1段で増える密度が約3割）ため。
 */
const INSANE_BASE = 12;
export const INSANE_STEP = 0.3;

const NORMAL_LEVELS: Record<string, number> = { '11+': 11.5, '12-': 11.75, '12+': 12.5 };

/** 表のレベルをものさしの値にする。読めないレベルと、対応の分からない表は null */
export function levelToDifficulty(symbol: string, level: string): number | null {
  const n = level === '0-' ? -0.5 : /^\d+$/.test(level) ? Number(level) : null;
  if (symbol === '☆' || symbol === '▽') return NORMAL_LEVELS[level] ?? (n !== null && n <= 13 ? n : null);
  if (n === null) return null;
  if (symbol === '★' || symbol === '▼') return INSANE_BASE + INSANE_STEP * n;
  // Overjoy は★の上に続く。★20 台との境目は目安
  if (symbol === '★★') return INSANE_BASE + INSANE_STEP * (21 + n);
  return null;
}

export function difficultyLabel(d: number): string {
  if (d < INSANE_BASE + INSANE_STEP) return `☆${Math.max(1, d).toFixed(1)}`;
  return `★${((d - INSANE_BASE) / INSANE_STEP).toFixed(1)}`;
}

/** 難易度の差を、その人のいる帯の表の段数で表す */
export const levelSteps = (delta: number, at: number): number => (at < INSANE_BASE + INSANE_STEP ? delta : delta / INSANE_STEP);

export interface ChartFeatures {
  /** ものさしの上の難易度と、その不確かさ */
  difficulty: number;
  difficultySd: number;
  /** どの表のどのレベルから決めたか。なければレーダーだけからの予測 */
  levelLabel: string | null;
  /** 同じ難しさの譜面と比べた、傾向の濃さ。0 がふつう、+1 で目立つ。解析していない譜面は null */
  traits: BmsRadarValues | null;
}

const TABLE_SD = 0.3;
const RADAR_SD = 0.8;
const UNKNOWN_SD = 3;
/** 傾向の濃さの上限。外れた1譜面が推定を引っぱらないようにする */
export const TRAIT_LIMIT = 3;

export const logValue = (v: number): number => Math.log1p(Math.max(0, v));

/** レーダーだけからの難易度の予測 */
export function predictDifficulty(radar: BmsRadarValues): number {
  const { intercept, log, linear, square } = RADAR_TO_DIFFICULTY;
  let d = intercept;
  for (const axis of BMS_RADAR_AXES) {
    const v = radar[axis];
    d += (log[axis] ?? 0) * logValue(v) + (linear[axis] ?? 0) * v + ((square[axis] ?? 0) * v * v) / 100;
  }
  return Math.min(22, Math.max(1, d));
}

/** 難しさの帯ごとの中央値を、間を直線でつないで読む */
export function medianAt(centers: readonly number[], values: readonly number[], d: number): number {
  const last = centers.length - 1;
  if (d <= centers[0]) return values[0];
  if (d >= centers[last]) return values[last];
  const i = centers.findIndex((c) => c > d) - 1;
  const t = (d - centers[i]) / (centers[i + 1] - centers[i]);
  return values[i] * (1 - t) + values[i + 1] * t;
}

/** レーダーから難しさの分を取り除く。同じ難しさの帯の中央値との差を、対数で比べる */
export function traitDeviations(radar: BmsRadarValues, difficulty: number): BmsRadarValues {
  return Object.fromEntries(
    BMS_RADAR_AXES.map((axis) => {
      const z = (logValue(radar[axis]) - medianAt(BAND_CENTERS, BAND_MEDIANS[axis], difficulty)) / TRAIT_SCALES[axis];
      return [axis, Math.min(TRAIT_LIMIT, Math.max(-TRAIT_LIMIT, z))];
    })
  ) as BmsRadarValues;
}

/** 中央値から「濃さ1」だけ上の値。中央値が 0 の傾向は、比べる基準がない */
export const denserThan = (median: number, scale: number): number | null => (median > 0 ? Math.expm1(median + scale) : null);
export const bmsTypical = (axis: BmsRadarAxis, d: number): number | null => denserThan(medianAt(BAND_CENTERS, BAND_MEDIANS[axis], d), TRAIT_SCALES[axis]);

export interface TableLevel {
  symbol: string;
  level: string;
  /** 省くと、記号と段から決める */
  difficulty?: number;
}

export function chartFeatures(level: TableLevel | null, radar: BmsRadarValues | null): ChartFeatures {
  const fromTable = level && (level.difficulty ?? levelToDifficulty(level.symbol, level.level));
  const fromRadar = radar && predictDifficulty(radar);
  let difficulty: number;
  let difficultySd: number;
  if (fromTable !== null && fromTable !== undefined) [difficulty, difficultySd] = [fromTable, TABLE_SD];
  else if (fromRadar !== null) [difficulty, difficultySd] = [fromRadar, RADAR_SD];
  else [difficulty, difficultySd] = [INSANE_BASE, UNKNOWN_SD];
  return {
    difficulty,
    difficultySd,
    levelLabel: level ? `${level.symbol}${level.level}` : null,
    traits: radar && traitDeviations(radar, difficulty),
  };
}

/** 何の記録もない表のない譜面を避けるため、複数の表にあれば前の表を使う */
const TABLE_ORDER = ['★', '▼', '★★', '☆', '▽'];

/** md5 と sha256 から、表のレベルを引く */
export function levelIndex(tables: readonly DifficultyTable[], predicted?: ReadonlyMap<string, number>): { index: Map<string, TableLevel>; scales: TableScale[] } {
  const index = new Map<string, TableLevel>();
  const add = (symbol: string, entries: readonly TableEntry[], toDifficulty: (level: string) => number | null) => {
    for (const e of entries) {
      const difficulty = toDifficulty(e.level);
      if (difficulty === null) continue;
      for (const hash of [e.md5, e.sha256]) if (hash && !index.has(hash)) index.set(hash, { symbol, level: e.level, difficulty });
    }
  };
  const sorted = [...tables].sort((a, b) => rankOf(a.symbol) - rankOf(b.symbol));
  for (const t of sorted) add(t.symbol, t.entries, (level) => levelToDifficulty(t.symbol, level));
  // 残りの表は、ここまでの表にも載っている譜面から目盛りを合わせる
  const scales: TableScale[] = [];
  for (const symbol of FITTED_SYMBOLS) {
    const entries = entriesOf(tables, symbol);
    const scale =
      fitTableScale(symbol, entries, (h) => index.get(h)?.difficulty ?? null) ??
      fitTableScale(symbol, entries, (h) => index.get(h)?.difficulty ?? predicted?.get(h) ?? null);
    if (!scale) continue;
    scales.push(scale);
    add(symbol, entries, (level) => scaleValue(scale, level));
  }
  return { index, scales };
}
const rankOf = (symbol: string): number => (TABLE_ORDER.indexOf(symbol) + 1 || 99);

/**
 * ノーツごとに配置を引き直すオプションでは、縦連と軸は元の譜面と関係がなくなる。
 * RANDOM・R-RANDOM・MIRROR は鍵盤を丸ごと入れ替えるだけで、どの傾向の量も変わらない。
 */
const PER_NOTE_OPTIONS: ReadonlySet<BmsOption> = new Set(['s-random', 'spiral', 'h-random', 'all-scratch', 's-random-ex']);

export function traitsForOption(traits: BmsRadarValues, option: BmsOption | null): BmsRadarValues {
  return option && PER_NOTE_OPTIONS.has(option) ? { ...traits, jack: 0, axis: 0 } : traits;
}
