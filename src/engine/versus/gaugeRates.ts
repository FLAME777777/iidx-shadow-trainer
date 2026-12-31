import { GAUGE_LADDER } from '../gaugeShift';
import type { GaugeType } from '../types';

/** 順位を付けるときに EX スコアへ掛ける、ゲージごとの倍率。整数の％で持ち、同点の判定に端数の誤差を入れない（MATCH-002） */
export type GaugeRates = Record<GaugeType, number>;

export const MIN_RATE = 50;
export const MAX_RATE = 200;
export const PLAIN_RATES: GaugeRates = { 'assist-easy': 100, easy: 100, normal: 100, hard: 100, 'ex-hard': 100 };

/** 倍率を使わない設定か */
export const isPlain = (rates: GaugeRates): boolean => GAUGE_LADDER.every((g) => rates[g] === 100);

/** 届いた倍率を、範囲を確かめて作り直す */
export function cleanRates(raw: unknown): GaugeRates {
  const from = (raw ?? {}) as Partial<Record<GaugeType, unknown>>;
  return Object.fromEntries(GAUGE_LADDER.map((g) => {
    const v = from[g];
    if (typeof v !== 'number' || !Number.isInteger(v) || v < MIN_RATE || v > MAX_RATE) throw new Error('ゲージごとの倍率が読めません');
    return [g, v];
  })) as GaugeRates;
}

/** 順位に使う点数の100倍。ゲージは、曲が終わったときに使っていたもの */
export const weigh = (exScore: number, gauge: GaugeType, rates: GaugeRates): number => exScore * rates[gauge];

/** weigh の値を、見せる点数にする。端数があるときだけ小数を出す */
export const scoreText = (weighed: number): string => String(weighed / 100);
