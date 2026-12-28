import type { BmsRadarAxis } from '../bms/bmsRadar';

/**
 * 難易度表にある 7350 譜面（☆・▽・★・▼）を集計した数字。譜面そのものは含まない。
 * 値はすべて log(1 + レーダーの値) の中央値とばらつき。
 */
export const BAND_CENTERS: readonly number[] = [1.5, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18.5];

export const BAND_MEDIANS: Record<BmsRadarAxis, readonly number[]> = {
  NOTES: [2.708, 3.135, 3.367, 3.611, 3.784, 3.97, 4.127, 4.27, 4.431, 4.605, 4.745, 4.89, 4.99, 5.063, 5.142, 5.198, 5.323],
  PEAK: [2.996, 3.401, 3.611, 3.784, 3.951, 4.094, 4.205, 4.331, 4.489, 4.663, 4.796, 4.934, 5.014, 5.1, 5.17, 5.231, 5.357],
  CHORD: [0.693, 1.498, 1.946, 2.485, 2.833, 3.219, 3.555, 3.818, 4.127, 4.5, 4.7, 4.905, 5.011, 5.1, 5.204, 5.268, 5.412],
  gachi: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  jack: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1.099, 1.609, 1.792, 2.398, 3.178],
  axis: [0, 0, 0, 0, 0, 0, 0, 2.639, 2.773, 2.441, 0, 0, 0, 0, 0, 0, 0],
  delay: [0, 0, 0, 0, 0, 0, 0, 0, 0, 1.099, 1.946, 2.197, 2.197, 2.833, 3.219, 3.541, 4.159],
  SCRATCH: [1.946, 2.303, 2.398, 2.639, 2.89, 2.944, 3.02, 3.178, 3.434, 3.584, 3.584, 3.611, 3.664, 3.829, 3.784, 3.912, 3.85],
  SOFRAN: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  CHARGE: [0, 0, 0, 0, 0, 0, 0.347, 0.693, 1.099, 1.099, 0, 0, 0, 0, 0, 0, 0],
};

/** 傾向の濃さ 1 にあたる差（☆8 以上の譜面でのばらつき） */
export const TRAIT_SCALES: Record<BmsRadarAxis, number> = {
  NOTES: 0.144, PEAK: 0.109, CHORD: 0.322, gachi: 1.700, jack: 1.625, axis: 2.146, delay: 1.900, SCRATCH: 0.771, SOFRAN: 1.877, CHARGE: 1.938,
};

/** レーダーから難易度を予測する式。表にない譜面の事前の見込みに使う */
export const RADAR_TO_DIFFICULTY: {
  intercept: number;
  log: Partial<Record<BmsRadarAxis, number>>;
  linear: Partial<Record<BmsRadarAxis, number>>;
  /** (値² ÷ 100) にかける */
  square: Partial<Record<BmsRadarAxis, number>>;
} = {
  intercept: -3.509,
  log: { NOTES: 1.6243, PEAK: -0.1299, CHORD: 0.0827, gachi: -0.0001, jack: 0.0905, axis: -0.0140, delay: 0.0474, SCRATCH: -0.0288, SOFRAN: 0.0483, CHARGE: 0.0590 },
  linear: { NOTES: 0.03339, PEAK: 0.04839, CHORD: -0.00239 },
  square: { NOTES: -0.00640, PEAK: -0.00313, CHORD: 0.00025 },
};
