import { TRAITS_VERSION, analyzeChart } from '../chartTraits';
import type { ChartTraits, RadarAxis, SpeedPoint, TraitTag } from '../chartTraits';
import type { ChartNote } from '../types';

/**
 * BMS 譜面のノーツレーダー。IIDX と同じ6指標に、BMS で差が出やすい4つの傾向を足した10軸。
 * 決め方は docs/bms-radar.md。同じ譜面なら必ず同じ値になる。上限は設けない。
 */
export const BMS_RADAR_VERSION = `1.0.0+${TRAITS_VERSION}`;

/** 図では上から時計回りに並ぶ */
export const BMS_RADAR_AXES = [
  'NOTES', 'PEAK', 'CHORD', 'gachi', 'jack', 'axis', 'delay', 'SCRATCH', 'SOFRAN', 'CHARGE',
] as const;
export type BmsRadarAxis = (typeof BMS_RADAR_AXES)[number];
export type BmsRadarValues = Record<BmsRadarAxis, number>;

type TraitAxis = Exclude<BmsRadarAxis, RadarAxis>;

/** 値 100 にあたる量（その傾向のノーツ、個/秒）。IIDX ☆12 の上位3%で、その傾向が主役になる入口 */
const TRAIT_REFERENCE: Record<TraitAxis, number> = { gachi: 4.6, jack: 1, axis: 1.4, delay: 0.7 };
/** 公式の皿・CN と同じく、100 を超えた分は対数で緩める。止まることはない */
const TRAIT_OVER_100 = 80;

function traitValue(axis: TraitAxis, amount: number): number {
  const ratio = amount / TRAIT_REFERENCE[axis];
  return Math.round(ratio > 1 ? 100 + TRAIT_OVER_100 * Math.log(ratio) : 100 * ratio);
}

export const BMS_AXIS_LABELS: Record<BmsRadarAxis, string> = {
  NOTES: '物量', PEAK: '瞬間密度', CHORD: '同時押し', gachi: 'ガチ押し', jack: '縦連', axis: '軸',
  delay: 'ディレイ', SCRATCH: '皿', SOFRAN: 'ソフラン', CHARGE: 'LN',
};

export interface BmsAnalysis {
  radar: BmsRadarValues;
  traits: ChartTraits;
}

export function analyzeBms(notes: readonly ChartNote[], speeds: readonly SpeedPoint[]): BmsAnalysis {
  const traits = analyzeChart(notes, speeds);
  const value = (axis: BmsRadarAxis): number =>
    axis in TRAIT_REFERENCE
      ? traitValue(axis as TraitAxis, traits.shares[axis as TraitTag] * traits.amounts.NOTES)
      : traits.radar[axis as RadarAxis];
  return {
    traits,
    radar: Object.fromEntries(BMS_RADAR_AXES.map((axis) => [axis, value(axis)])) as BmsRadarValues,
  };
}
