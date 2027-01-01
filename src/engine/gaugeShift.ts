import type { GaugeShift, GaugeType, MatchShift, SelectGauge } from './types';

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

/** 下から上へ。beatoraja の並び（AID-011） */
export type LadderGauge = Exclude<GaugeType, 'class'>;
export const GAUGE_LADDER: readonly LadderGauge[] = ['assist-easy', 'easy', 'normal', 'hard', 'ex-hard'];
export const GAUGE_LABELS: Record<GaugeType, string> = { 'assist-easy': 'ASSIST EASY', easy: 'EASY', normal: 'NORMAL', hard: 'HARD', 'ex-hard': 'EX-HARD', class: '段位' };
export const isGaugeType = (v: unknown): v is GaugeType => v === 'class' || GAUGE_LADDER.includes(v as LadderGauge);
export const SELECT_GAUGES: readonly SelectGauge[] = ['normal', 'hard', 'ex-hard'];
export const isSelectGauge = (v: unknown): v is SelectGauge => SELECT_GAUGES.includes(v as SelectGauge);

/** 曲の終わりにこの％以上あればクリアになるゲージ。0にはならない。ないもの（HARD・EX-HARD）は、0にならなければクリア */
export const GAUGE_BORDER: Readonly<Partial<Record<GaugeType, number>>> = { 'assist-easy': 60, easy: 80, normal: 80 };
export const startOf = (gauge: GaugeType): number => (GAUGE_BORDER[gauge] === undefined ? 100 : 22);
export const isCleared = (gauge: GaugeType, value: number): boolean => value > 0 && value >= (GAUGE_BORDER[gauge] ?? 0);

/** いちばん下のゲージ。normal は、NORMAL より下がなかったころの記録（PR #93・#94）を再生するためのもの */
export type GaugeFloor = 'normal' | 'assist-easy';

/** 今のゲージの値（0 はなくなったもの）から、使うゲージを選ぶ。下がるだけでなく、値が基準に戻れば上がる */
export function pickGauge(shift: MovingShift, selected: GaugeType, values: Readonly<Record<LadderGauge, number>>, floor: GaugeFloor = 'assist-easy'): GaugeType {
  if (selected === 'class') return selected;
  if (shift === 'groove') return values[selected] > 0 ? selected : 'normal';
  const top = shift === 'best' ? GAUGE_LADDER.length : GAUGE_LADDER.indexOf(selected as LadderGauge) + 1;
  return GAUGE_LADDER.slice(GAUGE_LADDER.indexOf(floor), top).findLast((g) => isCleared(g, values[g])) ?? floor;
}

/** 選んだゲージに失敗したときの段階。NORMAL や HARD を満たしていても EASY とする（MATCH-002） */
export const fallbackOf = (gauges: readonly { type: GaugeType; value: number }[]): 'easy' | 'assist-easy' | null =>
  (['easy', 'assist-easy'] as const).find((type) => gauges.some((g) => g.type === type && isCleared(type, g.value))) ?? null;
