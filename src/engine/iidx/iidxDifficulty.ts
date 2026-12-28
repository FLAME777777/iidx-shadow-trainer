import { TRAIT_LIMIT, denserThan, logValue, medianAt } from '../ability/difficulty';
import type { ChartFeatures } from '../ability/difficulty';
import type { BmsRadarAxis, BmsRadarValues } from '../bms/bmsRadar';
import { RADAR_AXES } from '../chartTraits';
import type { RadarAxis, RadarValues } from '../chartTraits';

/**
 * IIDX SP の難しさのものさし。決め方と当たり具合は docs/iidx-ability.md。
 * ☆1〜☆10 は数字のまま。☆11 と ☆12 は中の幅が広いので、レーダー値から細かい位置を予測する。
 * 数字は 6,183 譜面の集計で、譜面ごとの値は含まない。
 */
export const RANKS = ['F', 'E', 'D', 'C', 'B', 'B+', 'A', 'A+', 'S', 'S+'] as const;
const RANK_BASE = 12.3;
export const RANK_STEP = 0.35;

const PREDICT: { intercept: number; log: RadarValues; linear: Partial<RadarValues>; square: Partial<RadarValues> } = {
  intercept: -1.75668,
  log: { NOTES: 1.73691, PEAK: -0.74061, SCRATCH: 0.00857, SOFRAN: 0.07914, CHARGE: 0.06628, CHORD: 0.02717 },
  linear: { NOTES: 0.03757, PEAK: 0.04925, CHORD: 0.0019, SCRATCH: -0.00385 },
  square: { NOTES: -0.00482, PEAK: -0.00417, CHORD: -0.00371, SCRATCH: 0.00672 },
};
const PREDICT_SD = 0.6;

/** 公式レベルの中での位置。予測を、そのレベルの幅に収まるように縮める */
const WITHIN: Record<number, { slope: number; base: number; min: number; max: number; middle: number; sd: number; wide: number }> = {
  11: { slope: 0.14527, base: 9.89306, min: 11.1, max: 12.3, middle: 11.55, sd: 0.28, wide: 0.35 },
  12: { slope: 0.64471, base: 5.08702, min: 12.3, max: 15.8, middle: 13.86, sd: 0.48, wide: 0.8 },
};
const LEVEL_SD = 0.35;

const CENTERS = [3, 4, 5, 6, 7, 8, 9, 10, 11.5, 12.7, 13.4, 14.1, 14.8, 15.5];
const MEDIANS: Record<RadarAxis, readonly number[]> = {
  NOTES: [3.036, 3.534, 3.744, 3.901, 4.074, 4.219, 4.365, 4.541, 4.733, 4.762, 4.912, 5, 5.074, 5.143],
  PEAK: [3.11, 3.563, 3.714, 3.874, 4.038, 4.157, 4.302, 4.463, 4.666, 4.772, 4.836, 4.936, 5.063, 5.22],
  SCRATCH: [2.151, 2.74, 3.017, 3.198, 3.235, 3.418, 3.507, 3.679, 3.878, 3.779, 4.039, 4.268, 4.408, 4.504],
  SOFRAN: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  CHARGE: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2.701, 3.634, 3.89],
  CHORD: [0.693, 2.152, 2.518, 2.818, 3.363, 3.717, 3.933, 4.317, 4.658, 4.705, 4.835, 4.911, 4.998, 5.042],
};
const SCALES: RadarValues = { NOTES: 0.096, PEAK: 0.102, SCRATCH: 0.625, SOFRAN: 1.206, CHARGE: 1.841, CHORD: 0.347 };

export function predictIidx(radar: RadarValues): number {
  let d = PREDICT.intercept;
  for (const axis of RADAR_AXES) {
    const v = radar[axis];
    d += PREDICT.log[axis] * logValue(v) + (PREDICT.linear[axis] ?? 0) * v + ((PREDICT.square[axis] ?? 0) * v * v) / 100;
  }
  return Math.min(16.5, Math.max(1, d));
}

function place(level: number | null, radar: RadarValues | null): [difficulty: number, sd: number] {
  if (level === null) return radar ? [predictIidx(radar), PREDICT_SD] : [RANK_BASE, 3];
  const w = WITHIN[level];
  if (!w) return [level, LEVEL_SD];
  if (!radar) return [w.middle, w.wide];
  return [Math.min(w.max, Math.max(w.min, w.base + w.slope * predictIidx(radar))), w.sd];
}

/** 推定に使う形。BMS だけの4軸は 0（ふつう）にしておくので、IIDX では何も効かない */
export function iidxFeatures(level: number | null, radar: RadarValues | null): ChartFeatures {
  const [difficulty, difficultySd] = place(level, radar);
  const traits: BmsRadarValues | null = radar && { NOTES: 0, PEAK: 0, CHORD: 0, gachi: 0, jack: 0, axis: 0, delay: 0, SCRATCH: 0, SOFRAN: 0, CHARGE: 0 };
  if (traits) {
    for (const axis of RADAR_AXES) {
      const z = (logValue(radar![axis]) - medianAt(CENTERS, MEDIANS[axis], difficulty)) / SCALES[axis];
      traits[axis] = Math.min(TRAIT_LIMIT, Math.max(-TRAIT_LIMIT, z));
    }
  }
  return { difficulty, difficultySd, levelLabel: level === null ? null : `☆${level}`, traits };
}

/** IIDX のレーダーにある6軸だけ。ほかは比べる基準がない */
export const iidxTypical = (axis: BmsRadarAxis, d: number): number | null =>
  axis in SCALES ? denserThan(medianAt(CENTERS, MEDIANS[axis as RadarAxis], d), SCALES[axis as RadarAxis]) : null;

const onRanks = (d: number): boolean => d >= RANK_BASE - RANK_STEP / 2;

export function iidxLabel(d: number): string {
  if (!onRanks(d)) return `☆${Math.max(1, d).toFixed(1)}`;
  const rank = Math.round((d - RANK_BASE) / RANK_STEP);
  return `☆12 地力${RANKS[Math.min(rank, RANKS.length - 1)]}${rank >= RANKS.length ? ' より上' : ''}`;
}

/** 難しさの差を、その人のいる所の段数で表す。☆12 では地力表の1段、それより下では☆1つ */
export const iidxSteps = (delta: number, at: number): number => (onRanks(at) ? delta / RANK_STEP : delta);
export const iidxUnit = (at: number): string => (onRanks(at) ? '☆12 地力表' : '☆');
