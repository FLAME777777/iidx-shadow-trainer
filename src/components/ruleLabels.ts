import type { GaugeType, JudgeTiming, MatchShift } from '../engine/types';

export const GAUGE_LABELS: Record<GaugeType, string> = { normal: 'NORMAL', hard: 'HARD', 'ex-hard': 'EX-HARD' };
export const MATCH_SHIFT_LABELS: Record<MatchShift, string> = { freeze: 'ノーツが反応しなくなる', under: '次のゲージへ移る' };
export const TIMING_LABELS: Record<JudgeTiming, string> = { easy: 'EASY', normal: 'NORMAL', hard: 'HARD' };
