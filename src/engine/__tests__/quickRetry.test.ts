import { describe, expect, it } from 'vitest';
import { canPause } from '../pauseRule';
import { QuickRetry, RETRY_AT_CLOSE_MS, RETRY_HOLD_MS, STAGE_FAILED_MS } from '../quickRetry';

type Step = [atMs: number, screen: 'stage' | 'result' | null, held: string];
/** 押しているボタンを '1'・'2'・'23' のように書く。やり直した時刻と種類を返す */
const retries = (...steps: Step[]) => {
  const q = new QuickRetry();
  return steps.flatMap(([at, screen, held]) => {
    const r = q.tick(screen, { e1: held.includes('1'), e2: held.includes('2'), e3: held.includes('3') }, at);
    return r ? [[at, r]] : [];
  });
};
const [T, HALF, STAGE] = [RETRY_HOLD_MS, RETRY_AT_CLOSE_MS, STAGE_FAILED_MS];

describe('E2＋E3 の長押し', () => {
  it('終わらせたときから押したままでも、FAILED が出てから 1.0 秒', () => {
    expect(retries([0, null, '23'], [5000, null, '23'], [5010, 'stage', '23'], [5009 + T, 'stage', '23'], [5010 + T, 'stage', '23'])).toEqual([[5010 + T, 'same']]);
  });
  it('STAGE FAILED が消えるときに 0.5 秒以上押していれば、1.0 秒を待たない', () => {
    const from = (start: number) => retries([0, 'stage', ''], [start, 'stage', '23'], [STAGE - 1, 'stage', '23'], [STAGE, 'result', '23'], [STAGE + 10, 'result', '23']);
    expect(from(STAGE - HALF)).toEqual([[STAGE, 'same']]);
    expect(from(STAGE - HALF + 1)).toEqual([]);
  });
  it('消えるときに足りなければ、そのまま 1.0 秒まで数える', () => {
    expect(retries([0, 'stage', ''], [1800, 'stage', '23'], [STAGE, 'result', '23'], [1799 + T, 'result', '23'], [1800 + T, 'result', '23'])).toEqual([[1800 + T, 'same']]);
  });
  it('離したら数え直す。押したままでも1回だけで、次の曲の途中では起きない', () => {
    expect(retries([0, 'result', ''], [100, 'result', '23'], [T, 'result', '3'], [T + 60, 'result', '23'], [2 * T + 59, 'result', '23'], [2 * T + 60, 'result', '23'], [4 * T, 'result', '23'], [4 * T + 1, null, '23'], [9 * T, null, '23'])).toEqual([[2 * T + 60, 'same']]);
  });
});

describe('E1 と E2', () => {
  it('E1 は押したときに違う配置、E2 は離したときに同じ配置', () => {
    expect(retries([0, 'stage', ''], [10, 'stage', '1'], [20, 'stage', ''])).toEqual([[10, 'shuffled']]);
    expect(retries([0, 'result', ''], [10, 'result', '2'], [900, 'result', '2'], [910, 'result', ''])).toEqual([[910, 'same']]);
  });
  it('終わらせたときから押したままの指を離しても、始まらない', () => {
    expect(retries([0, 'stage', '23'], [100, 'stage', '2'], [200, 'stage', ''])).toEqual([]);
    expect(retries([0, 'stage', '1'], [100, 'stage', '1'], [200, 'stage', ''])).toEqual([]);
  });
  it('E2 に E3 を重ねたら長押しとして数え、すぐ離せば何も起きない。E1 と E2 の同時押しも何も起きない', () => {
    expect(retries([0, 'result', ''], [10, 'result', '2'], [20, 'result', '23'], [300, 'result', '2'], [310, 'result', ''])).toEqual([]);
    expect(retries([0, 'result', ''], [10, 'result', '12'], [20, 'result', '1'], [30, 'result', ''])).toEqual([]);
  });
});

describe('一時停止を使えるモード', () => {
  it('BMS と対戦では使えない。BMS でも、区間の繰り返しなら使える', () => {
    const at = (inMatch: boolean, isBms: boolean, startKind: 'start' | 'loop' | 'seek' | null) => canPause({ inMatch, isBms, startKind });
    expect([at(false, false, 'start'), at(false, false, 'loop'), at(false, true, 'loop')]).toEqual([true, true, true]);
    expect([at(false, true, 'start'), at(false, true, 'seek'), at(false, true, null), at(true, false, 'start'), at(true, true, 'loop')]).toEqual([false, false, false, false, false]);
  });
});
