import { describe, expect, it } from 'vitest';
import { QuickRetry, RETRY_HOLD_MS } from '../quickRetry';

/** [時刻, FAILED が出ている, 押している] を順に渡し、やり直した時刻を返す */
const retries = (...steps: [number, boolean, boolean][]) => {
  const q = new QuickRetry();
  return steps.filter(([at, shown, held]) => q.tick(shown, held, at)).map(([at]) => at);
};
const T = RETRY_HOLD_MS;

describe('クイックリトライ', () => {
  it('終わらせたときから押したままでも、FAILED が出てから数える', () => {
    expect(retries([0, false, true], [5000, false, true], [5010, true, true], [5009 + T, true, true], [5010 + T, true, true])).toEqual([5010 + T]);
  });
  it('FAILED が出てから押し始めてもよい。離したら数え直す', () => {
    expect(retries([0, true, false], [100, true, true], [T, true, true], [T + 50, true, false], [T + 60, true, true], [2 * T + 50, true, true], [2 * T + 60, true, true])).toEqual([2 * T + 60]);
  });
  it('押したままでも1回だけ。次の曲の途中では起きない', () => {
    expect(retries([0, true, true], [T, true, true], [T + 10, true, true], [T + 20, false, true], [9 * T, false, true])).toEqual([T]);
  });
});
