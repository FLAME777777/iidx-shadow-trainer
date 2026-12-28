import { describe, expect, it } from 'vitest';
import { generateChart } from '../generator';
import type { TraitTag } from '../chartTraits';
import { countLongNotes } from '../longNotes';
import { DEFAULT_GENERATOR_CONFIG, sanitizeGeneratorConfig } from '../share';
import { configForTraits } from '../traitGenerator';
import type { ChartNote, DifficultyLevel, GeneratorConfig } from '../types';

const SEEDS = [1, 2, 3, 4];

/** 押さえている間の打鍵と、同時に押さえた本数。皿の長押しも1本と数える */
function measure(notes: readonly ChartNote[]) {
  const holds = notes.filter((n) => n.type === 1);
  const minutes = (notes.at(-1)!.timeMs - notes[0].timeMs) / 60_000;
  let taps = 0;
  let adjacent = 0;
  let most = 0;
  for (const n of notes) {
    // MSS の続きの区間は、新しく叩くノーツではない
    if ((n.mss ?? 0) > 0) continue;
    const held = holds.filter((h) => h.timeMs < n.timeMs - 1 && h.endTimeMs! > n.timeMs + 1);
    if (held.length > 0) taps++;
    if (n.l > 0 && held.some((h) => h.l > 0 && Math.abs(h.l - n.l) === 1)) adjacent++;
    if (n.type === 1) most = Math.max(most, held.length + holds.filter((h) => Math.abs(h.timeMs - n.timeMs) <= 1).length);
  }
  return { tapsPerSecond: taps / minutes / 60, adjacentPerMinute: adjacent / minutes, most };
}

const average = (level: DifficultyLevel, tags: TraitTag[] = ['cn']) => {
  const all = SEEDS.map((seed) => {
    const { config, missing } = configForTraits({ ...DEFAULT_GENERATOR_CONFIG, measures: 64, seed }, level, tags);
    expect(missing).toEqual([]);
    return measure(generateChart(config).notes);
  });
  const mean = (pick: (m: (typeof all)[number]) => number) => all.reduce((a, m) => a + pick(m), 0) / all.length;
  return {
    taps: mean((m) => m.tapsPerSecond),
    adjacent: mean((m) => m.adjacentPerMinute),
    most: Math.max(...all.map((m) => m.most)),
  };
};

describe('CN の拘束', () => {
  it('Lv.1 は1本だけを押さえ、その間はほとんど叩かず、隣の鍵盤を使わない', () => {
    const { taps, adjacent, most } = average(1);
    expect(most).toBe(1);
    // ☆5 の CN 譜面の上位1割が毎秒0.45打。変える前は4.0打だった
    expect(taps).toBeLessThan(0.45);
    expect(adjacent).toBe(0);
  });

  it('レベルとともに拘束が増え、CN の時間が減る Lv.16 も ☆12 S+ の範囲に収まる', () => {
    const steps = ([1, 6, 11] as const).map((level) => average(level));
    for (let i = 1; i < steps.length; i++) {
      expect(steps[i].taps).toBeGreaterThan(steps[i - 1].taps * 1.2);
      expect(steps[i].adjacent).toBeGreaterThan(steps[i - 1].adjacent);
    }
    // ☆12 S+ の CN 譜面の10〜90%点は 0.6〜2.4 と 4〜33。CN の時間が A+〜S より短い
    const top = average(16);
    expect(top.taps).toBeGreaterThan(0.6);
    expect(top.taps).toBeLessThan(2.7);
    expect(top.adjacent).toBeLessThan(33);
  });

  it('ほかの傾向と組み合わせても、Lv.1 の拘束は軽い', () => {
    for (const tag of ['randa', 'stairs', 'jack'] as const) expect(average(1, [tag, 'cn']).taps, tag).toBeLessThan(0.45);
  });
});

const chartOf = (level: DifficultyLevel, seed: number, patch: Partial<GeneratorConfig> = {}) =>
  generateChart(configForTraits({ ...DEFAULT_GENERATOR_CONFIG, measures: 64, seed, ...patch }, level, ['cn']).config);

describe('CN の長さ・終わり方・皿の長押し', () => {
  it('長め・短めで CN の長さが変わり、おまかせは設定を持たない', () => {
    expect(DEFAULT_GENERATOR_CONFIG.cnLength).toBeUndefined();
    const median = (level: DifficultyLevel, cnLength?: 'long' | 'short') => {
      const lengths = SEEDS.flatMap((seed) =>
        chartOf(level, seed, cnLength && { cnLength }).notes.filter((n) => n.l > 0 && n.type === 1).map((n) => n.end! - n.t)
      ).sort((a, b) => a - b);
      return lengths[Math.floor(lengths.length / 2)];
    };
    for (const level of [1, 6, 11, 16] as const) {
      expect(median(level, 'long')).toBeGreaterThan(median(level) * 1.4);
      expect(median(level, 'short')).toBeLessThan(median(level) * 0.7);
    }
  });

  it('長さの設定は共有コードで往復し、知らない値は捨てる', () => {
    const config = { ...DEFAULT_GENERATOR_CONFIG, cnLength: 'long' as const };
    expect(sanitizeGeneratorConfig(config).cnLength).toBe('long');
    expect('cnLength' in sanitizeGeneratorConfig({ ...config, cnLength: 'huge' })).toBe(false);
  });

  it('低いレベルでは、重ねた CN の片方だけが先に終わる形がほとんどない', () => {
    const perMinute = (level: DifficultyLevel) =>
      SEEDS.reduce((sum, seed) => {
        const { notes } = chartOf(level, seed);
        const holds = notes.filter((n) => n.type === 1 && n.l > 0);
        const split = holds.filter((x) =>
          holds.some((y) => y !== x && y.timeMs < x.endTimeMs! - 1 && y.endTimeMs! > x.endTimeMs! + 30)
        );
        return sum + (split.length * 60_000) / notes.at(-1)!.timeMs;
      }, 0) / SEEDS.length;
    for (const level of [1, 3, 5] as const) expect(perMinute(level), `Lv${level}`).toBeLessThan(0.3);
    expect(perMinute(7)).toBeLessThan(1.2);
  });

  it('皿の長押しは、低いレベルほど少ない', () => {
    const count = (level: DifficultyLevel) =>
      SEEDS.reduce((sum, seed) => {
        const { bss, mss } = countLongNotes(chartOf(level, seed).notes);
        return sum + bss + mss;
      }, 0) / SEEDS.length;
    expect([1, 5, 6, 10, 11, 16].map((level) => count(level as DifficultyLevel))).toEqual([1, 1, 2, 2, 4, 4]);
  });
});
