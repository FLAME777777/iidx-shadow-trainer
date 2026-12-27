import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FULL_COMBO_MS, showingFullCombo } from '../fullCombo';
import { JudgeEngine } from '../judge';
import { judgeText, judgeTone } from '../playfieldSkin';
import { DEFAULT_NOTE_COLORS, loadPlaySettings, savePlaySettings, DEFAULT_PLAY_SETTINGS } from '../share';
import type { ChartNote } from '../types';

describe('判定文字', () => {
  it('PGREAT は GREAT と出し、コンボはつながった判定にだけ付ける', () => {
    expect(judgeText('PGREAT', 1078)).toEqual({ label: 'GREAT', combo: '1078' });
    expect(judgeText('GOOD', 3)).toEqual({ label: 'GOOD', combo: '3' });
    expect(judgeText('BAD', 0)).toEqual({ label: 'BAD', combo: '' });
    // 空POOR ではコンボが切れないが、数は出さない
    expect(judgeText('POOR', 50)).toEqual({ label: 'POOR', combo: '' });
  });

  it('点滅するのは、標準点滅を選んだときの PGREAT だけ', () => {
    const tones = (judge: 'PGREAT' | 'GREAT', style: 'arcade-flash' | 'fixed-color') =>
      new Set([0, 40, 80, 120].map((t) => judgeTone(judge, style, t).join())).size;
    expect(tones('PGREAT', 'arcade-flash')).toBe(4);
    expect(tones('GREAT', 'arcade-flash')).toBe(1);
    expect(tones('PGREAT', 'fixed-color')).toBe(1);
  });
});

describe('ボムを出すレーン', () => {
  it('GREAT 以上で取ったレーンだけに残し、最初からやり直すと消える', () => {
    const notes: ChartNote[] = [1, 2, 3].map((l, id) => ({ id, l, t: 4, timeMs: 1000, type: 0 }));
    const judge = new JudgeEngine();
    judge.reset(notes, 'normal');
    judge.handleInput(1, 'press', 1000, 50);
    judge.handleInput(2, 'press', 1130, 60);
    judge.handleInput(5, 'press', 1130, 70);
    const { laneHits } = judge.getSnapshot();
    expect(laneHits[1]).toEqual({ judge: 'PGREAT', atPerfMs: 50 });
    expect(laneHits.filter(Boolean)).toHaveLength(1);
    judge.reset(notes, 'normal');
    expect(judge.getSnapshot().laneHits.every((h) => h === null)).toBe(true);
  });
});

describe('フルコンボ', () => {
  const notes: ChartNote[] = [1, 2, 3].map((l, id) => ({ id, l, t: 4 + id, timeMs: 1000 + id * 500, type: 0 }));
  const play = (startMs: number, deltas: number[]) => {
    const judge = new JudgeEngine();
    judge.reset(notes, 'normal');
    if (startMs > 0) judge.resetFromTime(startMs);
    deltas.forEach((d, i) => {
      const n = notes[notes.length - deltas.length + i];
      judge.handleInput(n.l, 'press', n.timeMs + d, 100 + i);
    });
    return judge.getSnapshot().fullComboAtPerfMs;
  };

  it('最後までつないだ瞬間に成立する', () => {
    expect(play(0, [0, 30, 0])).toBe(102);
    expect(play(0, [0, 0])).toBeNull();
    expect(play(0, [0, 200, 0])).toBeNull();
  });

  it('途中から始めたプレイでは成立しない', () => {
    expect(play(1300, [0, 0])).toBeNull();
  });

  it('演出の間だけリザルトを待たせる', () => {
    const on = { judgeEnabled: true, fullComboEffect: true };
    expect(showingFullCombo({ fullComboAtPerfMs: 100 }, on, 100 + FULL_COMBO_MS - 1)).toBe(true);
    expect(showingFullCombo({ fullComboAtPerfMs: 100 }, on, 100 + FULL_COMBO_MS)).toBe(false);
    expect(showingFullCombo({ fullComboAtPerfMs: null }, on, 100)).toBe(false);
    expect(showingFullCombo({ fullComboAtPerfMs: 100 }, { ...on, fullComboEffect: false }, 100)).toBe(false);
  });
});

describe('ノーツのデザイン設定', () => {
  it('知らない値は初めの設定に戻す', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) },
    });
    savePlaySettings({ ...DEFAULT_PLAY_SETTINGS, noteDesign: 'x' as never, cnDesign: 'photon', noteThickness: 'thick', frameEnabled: false });
    expect(loadPlaySettings()).toMatchObject({
      noteDesign: 'default', cnDesign: 'photon', noteThickness: 'thick', frameEnabled: false, fullComboEffect: true,
    });
    vi.unstubAllGlobals();
  });
});

describe('保存した配色', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('プリセットのままなら新しい色になり、自分で選んだ色は残る', () => {
    const old = { ...DEFAULT_NOTE_COLORS, blueKey: '#3b82f6' };
    savePlaySettings({ ...DEFAULT_PLAY_SETTINGS, colorPreset: 'default', colors: old });
    expect(loadPlaySettings().colors).toEqual(DEFAULT_NOTE_COLORS);
    savePlaySettings({ ...DEFAULT_PLAY_SETTINGS, colorPreset: 'custom', colors: old });
    expect(loadPlaySettings().colors.blueKey).toBe('#3b82f6');
  });

  it('CN の色とボムができる前の設定では、ボムは標準になり、CN は選んだノーツの色を引き継ぐ', () => {
    const { bombLevel: _bomb, ...rest } = DEFAULT_PLAY_SETTINGS;
    const colors = { whiteKey: '#f8fafc', blueKey: '#3b82f6', scratch: '#ef4444', cnBody: '#38bdf8', judgeLine: '#ef4444' };
    savePlaySettings({ ...rest, colorPreset: 'custom', colors } as unknown as typeof DEFAULT_PLAY_SETTINGS);
    const loaded = loadPlaySettings();
    expect(loaded.bombLevel).toBe('strong');
    expect(loaded.colors).toMatchObject({ cnBlue: '#3b82f6', cnBody: '#38bdf8', cnBlueLit: DEFAULT_NOTE_COLORS.cnBlueLit });
  });
});
