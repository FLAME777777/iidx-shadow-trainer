import type { GaugeShift, GaugeType } from './types';

export const GAUGE_SHIFTS: readonly GaugeShift[] = ['end', 'continue', 'groove', 'best', 'under'];
export const isGaugeShift = (v: unknown): v is GaugeShift => GAUGE_SHIFTS.includes(v as GaugeShift);

/** 途中でゲージを移すもの。記録に残すのは、これだけ。ほかは、ゲージの計算が変わらない */
export type MovingShift = Exclude<GaugeShift, 'end' | 'continue'>;
export const movesGauge = (v: unknown): v is MovingShift => isGaugeShift(v) && v !== 'end' && v !== 'continue';

/** 下から上へ */
export const GAUGE_LADDER: readonly GaugeType[] = ['normal', 'hard', 'ex-hard'];
const NORMAL_BORDER = 80;

/** 今のゲージの値（0 はなくなったもの）から、使うゲージを選ぶ */
export function pickGauge(shift: MovingShift, selected: GaugeType, values: Readonly<Record<GaugeType, number>>): GaugeType {
  if (shift === 'groove') return values[selected] > 0 ? selected : 'normal';
  const top = shift === 'best' ? GAUGE_LADDER.length : GAUGE_LADDER.indexOf(selected) + 1;
  return GAUGE_LADDER.slice(0, top).findLast((g) => values[g] >= (g === 'normal' ? NORMAL_BORDER : Number.MIN_VALUE)) ?? 'normal';
}
