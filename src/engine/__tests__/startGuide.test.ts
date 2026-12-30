import { beforeEach, describe, expect, it } from 'vitest';
import { setStore } from '../../platform/storage';
import { DEFAULT_PLAY_SETTINGS, loadPlaySettings, savePlaySettings } from '../share';
import { startGuide } from '../startGuide';
import type { ChartData } from '../types';

const notes = [[1000, 3], [1000, 0], [1500, 5], [4000, 7]].map(([timeMs, l], id) => ({ id, timeMs, l, t: timeMs / 500, type: 0 })) as ChartData['notes'];

describe('ここからスタート', () => {
  it('最初に来るノーツのレーンだけ。同時押しなら全部。区間の途中からなら、その先の最初', () => {
    expect(startGuide({ notes }, 0, 0)?.lanes).toEqual([3, 0]);
    expect(startGuide({ notes }, 1001, 0)?.lanes).toEqual([3, 0]);
    expect(startGuide({ notes }, 1200, 0)?.lanes).toEqual([5]);
    expect(startGuide({ notes }, 5000, 0)).toBeNull();
    expect(startGuide({ notes: [] }, 0, 0)).toBeNull();
  });
  it('消えきらずに、ゆっくり明滅する', () => {
    const light = Array.from({ length: 200 }, (_, i) => startGuide({ notes }, 0, i * 20)!.alpha);
    expect(Math.min(...light)).toBeCloseTo(0.15);
    expect(Math.max(...light)).toBe(1);
  });
});

describe('ノーツの厚さと数字の出し方の設定', () => {
  const kept = new Map<string, string>();
  beforeEach(() => {
    kept.clear();
    setStore({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v), removeItem: (k) => void kept.delete(k) });
  });
  const loadFrom = (over: object) => {
    const { noteHeightPx: _, numbersAlways: __, ...old } = DEFAULT_PLAY_SETTINGS;
    savePlaySettings({ ...old, ...over } as never);
    const { noteHeightPx, numbersAlways } = loadPlaySettings();
    return [noteHeightPx, numbersAlways];
  };
  it('前の版の「普通」は本家の 11px に、選んであった太さは見た目のまま', () => {
    expect([undefined, 'normal', 'extra-thin', 'thin', 'thick'].map((noteThickness) => loadFrom({ noteThickness })[0])).toEqual([11, 11, 6, 10, 20]);
  });
  it('範囲の外と壊れた値を直す', () => {
    expect([{ noteHeightPx: 1 }, { noteHeightPx: 99 }, { noteHeightPx: 'x' }, { noteHeightPx: 17, numbersAlways: true }].map(loadFrom)).toEqual([[3, false], [40, false], [11, false], [17, true]]);
  });
});
