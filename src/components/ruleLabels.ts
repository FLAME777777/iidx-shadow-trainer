import type { JudgeTiming, MatchShift } from '../engine/types';

export { GAUGE_LABELS } from '../engine/gaugeShift';
export const MATCH_SHIFT_LABELS: Record<MatchShift, string> = { freeze: 'ノーツが反応しなくなる', under: '次のゲージへ移る' };
export const TIMING_LABELS: Record<JudgeTiming, string> = { easy: 'EASY', normal: 'NORMAL', hard: 'HARD' };
