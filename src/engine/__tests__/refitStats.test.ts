import { describe, expect, it } from 'vitest';
import { DEFAULT_GENERATOR_CONFIG } from '../share';
import { configForTraits } from '../traitGenerator';
import { addRefit, refitsCsv } from '../refitStats';

describe('作り直しの集計', () => {
  const result = { config: { ...DEFAULT_GENERATOR_CONFIG, level: 10 as const }, missing: [], excess: [] };

  it('回数・直しきれなかった数を、傾向とレベルごとに足す', () => {
    let rows = addRefit([], result, ['randa']);
    rows = addRefit(rows, { ...result, fits: 2 }, ['randa']);
    rows = addRefit(rows, { ...result, fits: 5, excess: [{ axis: 'NOTES', value: 200, limit: 150 }] }, ['randa']);
    rows = addRefit(rows, result, ['cn', 'randa']);
    expect(rows.find((r) => r.traits === 'randa')).toMatchObject({ level: 10, charts: 3, byFits: [1, 0, 1, 0, 0, 1], gaveUp: 1, missing: 0 });
    expect(rows).toHaveLength(2);
    expect(refitsCsv(rows).split('\n')).toHaveLength(3);
  });

  it('生成の結果に、試した数が付く', () => {
    const r = configForTraits({ ...DEFAULT_GENERATOR_CONFIG, measures: 32 }, 10, ['randa']);
    expect(r.tried).toBeGreaterThan(0);
    expect(r.fits ?? 0).toBeLessThanOrEqual(5);
  });
});
