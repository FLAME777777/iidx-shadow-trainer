import { describe, expect, it } from 'vitest';
import { canPause } from '../pauseRule';
import { QuickRetry } from '../quickRetry';

/** 押しているボタンを '1'・'2'・'12' のように書く。null は、STAGE FAILED が出ていない間。やり直した回と種類を返す */
const retries = (...steps: (string | null)[]) => {
  const q = new QuickRetry();
  return steps.flatMap((held, i) => {
    const r = q.tick(held !== null, { e1: held?.includes('1') ?? false, e2: held?.includes('2') ?? false });
    return r ? [[i, r]] : [];
  });
};

describe('STAGE FAILED の間のやり直し', () => {
  it('E1 は違う配置、E2 は同じ配置で、押したときに1回だけ始まる', () => {
    expect(retries('', '1', '1', '', '1')).toEqual([[1, 'shuffled']]);
    expect(retries('', '', '2', '2', '')).toEqual([[2, 'same']]);
  });
  it('終わらせたときから押したままの指は、離しても押したことにならない。片方ずつ離しても同じ', () => {
    expect(retries('12', '12', '1', '1', '')).toEqual([]);
    expect(retries('12', '2', '', '')).toEqual([]);
  });
  it('一度離して押し直せば始まる。もう片方は押したままでもよい', () => {
    expect(retries('12', '2', '12')).toEqual([[2, 'shuffled']]);
    expect(retries('12', '', '2')).toEqual([[2, 'same']]);
  });
  it('両方を同時に押している間は何も起きず、片方を離すと、残ったほうで始まる', () => {
    expect(retries('', '12', '12')).toEqual([]);
    expect(retries('', '12', '1')).toEqual([[2, 'shuffled']]);
  });
  it('STAGE FAILED が消えた後は何も起きない。次に出たときは、また使える', () => {
    expect(retries('', null, '1', '1', null, '', '2')).toEqual([[6, 'same']]);
    expect(retries('', '1', null, '', '1')).toEqual([[1, 'shuffled'], [4, 'shuffled']]);
  });
});

describe('一時停止を使えるモード', () => {
  it('BMS と対戦では使えない。BMS でも、区間の繰り返しなら使える', () => {
    const at = (inMatch: boolean, isBms: boolean, startKind: 'start' | 'loop' | 'seek' | null) => canPause({ inMatch, isBms, startKind });
    expect([at(false, false, 'start'), at(false, false, 'loop'), at(false, true, 'loop')]).toEqual([true, true, true]);
    expect([at(false, true, 'start'), at(false, true, 'seek'), at(false, true, null), at(true, false, 'start'), at(true, true, 'loop')]).toEqual([false, false, false, false, false]);
  });
});
