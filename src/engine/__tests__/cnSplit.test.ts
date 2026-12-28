import { describe, expect, it } from 'vitest';
import { cnSplit } from '../../../tools/calibration/cnSplit';
import { generateChart } from '../generator';
import { DEFAULT_GENERATOR_CONFIG } from '../share';
import { configForTraits } from '../traitGenerator';
import type { DifficultyLevel } from '../types';

const measure = (level: DifficultyLevel, seed: number) => {
  const { config } = configForTraits({ ...DEFAULT_GENERATOR_CONFIG, measures: 64, seed }, level, ['cn']);
  return cnSplit(generateChart(config).notes.map((n) => ({ lane: n.l, timeMs: n.timeMs, endTimeMs: n.endTimeMs })));
};

describe('CN の区間を分けた測定', () => {
  it('押さえている間と合間を分けて数える', () => {
    const notes = [
      { lane: 1, timeMs: 0, endTimeMs: 2000 },
      ...[500, 1000, 1500].map((timeMs) => ({ lane: 3, timeMs })),
      ...Array.from({ length: 16 }, (_, i) => ({ lane: 5, timeMs: 2100 + i * 120 })),
      { lane: 2, timeMs: 8000 },
    ];
    const s = cnSplit(notes);
    expect(s.heldShare).toBeCloseTo(25);
    expect(s.heldDensity).toBeCloseTo(1.5);
    expect(s.freeDensity).toBeCloseTo(17 / 6);
    expect(s.recovery).toBeGreaterThan(0);
  });

  it('Lv.16 は、拘束を A+〜S より軽くし、CN のない濃い区間を別に持つ', () => {
    const runs = [1, 2, 3, 4].map((s) => measure(16, s * 7919));
    for (const r of runs) {
      expect(r.heldShare).toBeLessThan(36);
      expect(r.heldShare).toBeGreaterThan(18);
      expect(r.plainSection).toBeGreaterThan(r.cnSection);
      // 実譜面の ☆12 S+ の上端は 21.3
      expect(r.freeDensity).toBeLessThan(22);
    }
  });
});
