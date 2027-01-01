import { describe, expect, it } from 'vitest';
import { clearBlack, neededIds, shownAt } from '../bms/mediaPlan';

const events = [
  { timeMs: 0, id: '01', over: false },
  { timeMs: 1000, id: '02', over: false },
  { timeMs: 1500, id: '0A', over: true },
  { timeMs: 3000, id: '01', over: false },
  { timeMs: 9000, id: '03', over: false },
];
describe('映像の順番（MED-002）', () => {
  it('その時刻の下と上の絵を選ぶ', () => {
    expect(shownAt(events, -1, false)).toBeNull();
    expect(shownAt(events, 2000, false)?.id).toBe('02');
    expect(shownAt(events, 1499, true)).toBeNull();
    expect(shownAt(events, 2000, true)?.id).toBe('0A');
  });
  it('今のものから順に、先の分だけを読む', () => {
    expect(neededIds(events, 1600, 4000, 9)).toEqual(['02', '0A', '01']);
    expect(neededIds(events, 1600, 4000, 2)).toEqual(['02', '0A']);
  });
  it('重ねる絵は、真っ黒だけを透かす', () => {
    const px = new Uint8ClampedArray([0, 0, 0, 255, 1, 0, 0, 255]);
    clearBlack(px);
    expect([...px]).toEqual([0, 0, 0, 0, 1, 0, 0, 255]);
  });
});
