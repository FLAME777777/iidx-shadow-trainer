import type { GaugeShift, GaugeType, MatchShift } from './types';

/** ふだんの設定で選べるもの */
export const GAUGE_SHIFTS: readonly GaugeShift[] = ['end', 'continue', 'groove', 'best', 'under'];
export const isGaugeShift = (v: unknown): v is GaugeShift => GAUGE_SHIFTS.includes(v as GaugeShift);

/** 大会とアリーナで選べるもの。先頭が初めの設定（F の決定、2026-12-31） */
export const MATCH_SHIFTS: readonly MatchShift[] = ['freeze', 'under'];
export const isMatchShift = (v: unknown): v is MatchShift => MATCH_SHIFTS.includes(v as MatchShift);

/** 途中でゲージを移すもの */
export type MovingShift = 'groove' | 'best' | 'under';
/** 採点が変わるので、記録に残すもの */
export type KeptShift = MovingShift | 'freeze';
export const keepsShift = (v: unknown): v is KeptShift => v === 'groove' || v === 'best' || isMatchShift(v);

/** 下から上へ */
export const GAUGE_LADDER: readonly GaugeType[] = ['normal', 'hard', 'ex-hard'];
const NORMAL_BORDER = 80;

/** 今のゲージの値（0 はなくなったもの）から、使うゲージを選ぶ */
export function pickGauge(shift: MovingShift, selected: GaugeType, values: Readonly<Record<GaugeType, number>>): GaugeType {
  if (shift === 'groove') return values[selected] > 0 ? selected : 'normal';
  const top = shift === 'best' ? GAUGE_LADDER.length : GAUGE_LADDER.indexOf(selected) + 1;
  return GAUGE_LADDER.slice(0, top).findLast((g) => values[g] >= (g === 'normal' ? NORMAL_BORDER : Number.MIN_VALUE)) ?? 'normal';
}
