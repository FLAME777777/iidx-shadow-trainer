import { describe, expect, it } from 'vitest';
import { generateChart } from '../generator';
import type { TraitTag } from '../chartTraits';
import { DEFAULT_GENERATOR_CONFIG } from '../share';
import { configForTraits } from '../traitGenerator';
import type { ChartNote, DifficultyLevel } from '../types';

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

  it('レベルとともに拘束が増え、Lv.16 でも実譜面の範囲に収まる', () => {
    const steps = ([1, 6, 11, 16] as const).map((level) => average(level));
    for (let i = 1; i < steps.length; i++) {
      expect(steps[i].taps).toBeGreaterThan(steps[i - 1].taps * 1.2);
      expect(steps[i].adjacent).toBeGreaterThan(steps[i - 1].adjacent);
    }
    // ☆12 A+〜S の CN 譜面の上位1割
    expect(steps[3].taps).toBeLessThan(4.9);
    expect(steps[3].adjacent).toBeLessThan(79);
  });

  it('ほかの傾向と組み合わせても、Lv.1 の拘束は軽い', () => {
    for (const tag of ['randa', 'stairs', 'jack'] as const) expect(average(1, [tag, 'cn']).taps, tag).toBeLessThan(0.45);
  });
});
