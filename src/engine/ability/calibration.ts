import type { BmsRadarAxis } from '../bms/bmsRadar';

/**
 * 難易度表にある 2545 譜面（☆・▽・★・▼）を集計した数字。譜面そのものは含まない。
 * 値はすべて log(1 + レーダーの値) の中央値とばらつき。
 */
export const BAND_CENTERS: readonly number[] = [10, 11, 11.5, 12, 12.5, 13.5, 14.5, 15, 15.5, 16.5];

export const BAND_MEDIANS: Record<BmsRadarAxis, readonly number[]> = {
  NOTES: [4.431, 4.575, 4.696, 4.745, 4.836, 4.97, 5.05, 5.075, 5.1, 5.176],
  PEAK: [4.489, 4.625, 4.727, 4.8, 4.875, 4.956, 5.075, 5.106, 5.124, 5.198],
  CHORD: [4.127, 4.443, 4.635, 4.718, 4.804, 5.004, 5.088, 5.112, 5.133, 5.242],
  gachi: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  jack: [0, 0, 0, 0, 0, 0, 1.099, 1.386, 1.386, 1.609],
  axis: [2.708, 2.398, 0, 0, 0, 0, 0, 0, 0, 0],
  delay: [0, 0, 1.946, 2.197, 2.525, 2.197, 2.833, 2.89, 2.944, 3.367],
  SCRATCH: [3.401, 3.555, 3.714, 3.651, 3.555, 3.638, 3.761, 3.784, 3.773, 3.85],
  SOFRAN: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  CHARGE: [0.693, 1.609, 1.498, 1.099, 0, 0, 0, 0, 0, 0],
};

/** 傾向の濃さ 1 にあたる差 */
export const TRAIT_SCALES: Record<BmsRadarAxis, number> = {
  NOTES: 0.139, PEAK: 0.109, CHORD: 0.298, gachi: 1.632, jack: 1.652, axis: 2.194, delay: 1.991, SCRATCH: 0.756, SOFRAN: 1.792, CHARGE: 1.907,
};

/** レーダーから難易度を予測する式。表にない譜面の事前の見込みに使う */
export const RADAR_TO_DIFFICULTY: {
  intercept: number;
  log: Partial<Record<BmsRadarAxis, number>>;
  linear: Partial<Record<BmsRadarAxis, number>>;
} = {
  intercept: 5.035,
  log: { NOTES: 0.4570, PEAK: 0.0686, CHORD: -0.5271, gachi: 0.0136, jack: 0.0639, axis: -0.0210, delay: 0.0357, SCRATCH: 0.0157, SOFRAN: 0.0586, CHARGE: 0.0004 },
  linear: { NOTES: 0.01683, PEAK: 0.03605, CHORD: 0.00558 },
};
