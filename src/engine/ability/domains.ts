import { analyzeBms, BMS_AXIS_LABELS, BMS_RADAR_AXES } from '../bms/bmsRadar';
import type { BmsRadarAxis } from '../bms/bmsRadar';
import { speedPointsFromBpm } from '../chartTraits';
import { iidxFeatures, iidxLabel, iidxSteps, iidxTypical, iidxUnit } from '../iidx/iidxDifficulty';
import type { ChartData } from '../types';
import { bmsTypical, chartFeatures, difficultyLabel, levelSteps } from './difficulty';
import type { ChartFeatures } from './difficulty';

/** 何の譜面の実力か。推定の計算は同じで、譜面の集まりと難しさのものさしが違う */
export type Domain = 'bms' | 'iidx';

interface Ruler {
  label: (difficulty: number) => string;
  /** 難しさの差を、その人のいる所の段数にする */
  steps: (delta: number, at: number) => number;
  unit: (at: number) => string;
  /** 得意・不得意を見る傾向 */
  axes: readonly BmsRadarAxis[];
  axisLabels: Record<BmsRadarAxis, string>;
  /** その難しさの譜面で「濃いめ」にあたるレーダーの値。その難しさではふつう出てこない傾向なら null */
  typical: (axis: BmsRadarAxis, difficulty: number) => number | null;
  /** 生成した譜面を、このものさしで測る */
  measure: (chart: ChartData) => ChartFeatures;
}

const radarOf = (chart: ChartData) => analyzeBms(chart.notes, speedPointsFromBpm(chart.bpmTimeline)).radar;

export const RULERS: Record<Domain, Ruler> = {
  bms: {
    label: difficultyLabel,
    steps: levelSteps,
    unit: (at) => (difficultyLabel(at).startsWith('★') ? '★' : '☆'),
    axes: BMS_RADAR_AXES,
    axisLabels: BMS_AXIS_LABELS,
    typical: bmsTypical,
    measure: (chart) => chartFeatures(null, radarOf(chart)),
  },
  iidx: {
    label: iidxLabel,
    steps: iidxSteps,
    unit: iidxUnit,
    axes: ['NOTES', 'PEAK', 'CHORD', 'SCRATCH', 'SOFRAN', 'CHARGE'],
    axisLabels: { ...BMS_AXIS_LABELS, CHARGE: 'CN' },
    typical: iidxTypical,
    measure: (chart) => iidxFeatures(null, radarOf(chart)),
  },
};
