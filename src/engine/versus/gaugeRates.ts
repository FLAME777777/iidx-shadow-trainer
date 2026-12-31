import { GAUGE_LADDER } from '../gaugeShift';
import type { GaugeType } from '../types';

/** 曲が終わったときのゲージで掛けていた、前の版（PR #95）の大会の倍率。整数の％。新しい大会では使わない */
export type GaugeRates = Record<GaugeType, number>;

const [MIN, MAX] = [50, 200];

export function cleanGaugeRates(raw: unknown): GaugeRates {
  const from = (raw ?? {}) as Partial<Record<GaugeType, unknown>>;
  return Object.fromEntries(GAUGE_LADDER.map((g) => {
    const v = from[g];
    if (typeof v !== 'number' || !Number.isInteger(v) || v < MIN || v > MAX) throw new Error('ゲージごとの倍率が読めません');
    return [g, v];
  })) as GaugeRates;
}
