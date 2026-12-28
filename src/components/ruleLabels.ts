import type { GaugeType, JudgeTiming } from '../engine/types';

export const GAUGE_LABELS: Record<GaugeType, string> = { normal: 'NORMAL', hard: 'HARD', 'ex-hard': 'EX-HARD' };
export const TIMING_LABELS: Record<JudgeTiming, string> = { easy: 'EASY', normal: 'NORMAL', hard: 'HARD' };
