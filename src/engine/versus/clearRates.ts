import { determineClearLamp } from '../resultStats';
import type { JudgeLiveSnapshot } from '../types';

/** 達成した段階。下から上へ（MATCH-002） */
export const STAGES = ['failed', 'assist-easy', 'easy', 'normal', 'hard', 'ex-hard', 'full-combo'] as const;
export type Stage = (typeof STAGES)[number];
export const isStage = (v: unknown): v is Stage => STAGES.includes(v as Stage);

export const STAGE_LABELS: Record<Stage, string> = {
  failed: '達成なし', 'assist-easy': 'ASSIST EASY', easy: 'EASY', normal: 'NORMAL', hard: 'HARD', 'ex-hard': 'EX-HARD', 'full-combo': 'FULL COMBO',
};

/** 選んだゲージでクリアしたときだけ、そのゲージの段階。失敗したら EASY・ASSIST EASY・達成なしのどれか */
export function stageOf(snapshot: JudgeLiveSnapshot, completed: boolean): Stage {
  const lamp = determineClearLamp(snapshot, completed);
  if (lamp === 'PRACTICE') return 'failed';
  if (lamp === 'FULL COMBO') return 'full-combo';
  return lamp !== 'FAILED' && snapshot.gaugeType === snapshot.selectedGauge && snapshot.gaugeType !== 'class' ? snapshot.gaugeType : (snapshot.fallback ?? 'failed');
}

/** 段階ごとの倍率。整数の千分率で持ち、同点の判定に端数の誤差を入れない */
export type ClearRates = Record<Stage, number>;

export const MIN_RATE = 500;
export const MAX_RATE = 2000;
/** 根拠は docs/specs/match.md の MATCH-002。tools/calibration/clearRates.ts で測り直せる */
export const DEFAULT_RATES: ClearRates = { failed: 950, 'assist-easy': 975, easy: 1000, normal: 1015, hard: 1030, 'ex-hard': 1050, 'full-combo': 1070 };

/** 届いた倍率を、範囲を確かめて作り直す */
export function cleanRates(raw: unknown): ClearRates {
  const from = (raw ?? {}) as Partial<Record<Stage, unknown>>;
  return Object.fromEntries(STAGES.map((s) => {
    const v = from[s];
    if (typeof v !== 'number' || !Number.isInteger(v) || v < MIN_RATE || v > MAX_RATE) throw new Error('倍率が読めません');
    return [s, v];
  })) as ClearRates;
}

/** 順位に使う点数の1000倍。倍率を使わなければ、EX スコアのまま */
export const weigh = (exScore: number, stage: Stage, rates: ClearRates | null): number => exScore * (rates ? rates[stage] : 1000);

/** weigh の値を、見せる点数にする。端数があるときだけ小数を出す */
export const scoreText = (weighed: number): string => String(weighed / 1000);
export const rateText = (rate: number): string => `×${(rate / 1000).toFixed(3)}`;
