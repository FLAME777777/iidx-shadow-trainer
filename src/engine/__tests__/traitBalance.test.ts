import { describe, expect, it } from 'vitest';
import { generateChart } from '../generator';
import { DEFAULT_GENERATOR_CONFIG, sanitizeGeneratorConfig } from '../share';
import { configForTraits } from '../traitGenerator';
import type { TraitTag } from '../chartTraits';
import type { ChartData, DifficultyLevel, GeneratorConfig } from '../types';

const LEVELS = [1, 6, 11, 16] as const;
const SEEDS = [31, 62, 93, 124];

const chartOf = (tag: TraitTag, level: DifficultyLevel, seed: number, patch: Partial<GeneratorConfig> = {}, slope = false) => {
  const { config, missing } = configForTraits(
    { ...DEFAULT_GENERATOR_CONFIG, measures: 64, seed, ...patch }, level, [tag], slope
  );
  expect(missing).toEqual([]);
  return generateChart(config);
};

const seconds = ({ notes }: ChartData) => (notes.at(-1)!.timeMs - notes[0].timeMs) / 1000;

/** 同じ鍵盤が140ms以内に続く回数ごとの、鍵盤のノーツ数 */
const jackRuns = ({ notes }: ChartData): number[] => {
  const runs: number[] = [];
  for (let lane = 1; lane <= 7; lane++) {
    let run = 1;
    let last = -Infinity;
    for (const n of notes.filter((x) => x.l === lane)) {
      if (n.timeMs - last <= 140.5) run++;
      else {
        runs.push(run);
        run = 1;
      }
      last = n.timeMs;
    }
    runs.push(run);
  }
  return runs;
};

describe('縦連', () => {
  it('続くのは4回まで。縦連のノーツは全体の7〜15%', () => {
    for (const level of LEVELS)
      for (const seed of SEEDS) {
        const chart = chartOf('jack', level, seed);
        const runs = jackRuns(chart);
        const repeated = runs.reduce((sum, r) => sum + r - 1, 0) / chart.notes.filter((n) => n.l > 0).length;
        expect(Math.max(...runs)).toBeLessThanOrEqual(4);
        expect(repeated).toBeGreaterThan(0.07);
        expect(repeated).toBeLessThan(0.15);
      }
  });

  it('ほかの傾向と混ぜても、縦連の傾向が残る', () => {
    for (const other of ['randa', 'stairs', 'axis'] as TraitTag[])
      for (const level of LEVELS)
        expect(configForTraits({ ...DEFAULT_GENERATOR_CONFIG, seed: 7919 }, level, [other, 'jack']).missing).toEqual([]);
  });

  it('長い縦連を選んだときだけ、5〜8回続く', () => {
    for (const level of LEVELS) {
      const longest = Math.max(...jackRuns(chartOf('jack', level, 31, { jackRun: 'long' })));
      expect(longest).toBeGreaterThanOrEqual(5);
      expect(longest).toBeLessThanOrEqual(8);
    }
    expect('jackRun' in sanitizeGeneratorConfig({ ...DEFAULT_GENERATOR_CONFIG, jackRun: 'x' })).toBe(false);
    expect(sanitizeGeneratorConfig({ ...DEFAULT_GENERATOR_CONFIG, jackRun: 'long' }).jackRun).toBe('long');
  });
});

describe('ソフラン', () => {
  it('最も速い所は基本の1.2〜1.45倍。基本の速さは表示の基準と同じ', () => {
    for (const level of LEVELS) {
      const { config, bpmTimeline, referenceBpm } = chartOf('sofran', level, 31);
      const fastest = Math.max(...bpmTimeline.map((s) => s.bpm)) / config.bpm;
      expect(fastest).toBeGreaterThan(1.2);
      expect(fastest).toBeLessThan(1.45);
      expect(referenceBpm).toBe(config.bpm);
    }
  });
});

describe('濃さの上限', () => {
  // 上限は、主属性が同じ実譜面の上位1割（docs/measuring.md）に少し余裕を足した値
  it('ガチ押しと坂は、低いレベルで濃くなりすぎない', () => {
    for (const seed of SEEDS) {
      const gachi = chartOf('gachi', 1, seed);
      expect(gachi.notes.length / seconds(gachi)).toBeLessThan(11);
      const slope = chartOf('stairs', 1, seed, {}, true);
      expect(slope.notes.length / seconds(slope)).toBeLessThan(10);
    }
  });

  /** 4秒間の最大（鍵盤、打/秒） */
  const peak = ({ notes }: ChartData) => {
    const times = notes.filter((n) => n.l > 0).map((n) => n.timeMs);
    return Math.max(...times.map((t) => times.filter((x) => x >= t && x < t + 4000).length)) / 4;
  };
  const keyDensity = (chart: ChartData) => chart.notes.filter((n) => n.l > 0).length / seconds(chart);

  it('乱打・坂・軸の Lv.1 は、4秒間の最大も範囲に収まる', () => {
    for (const seed of SEEDS) {
      expect(peak(chartOf('randa', 1, seed))).toBeLessThanOrEqual(13.3);
      expect(peak(chartOf('stairs', 1, seed, {}, true))).toBeLessThanOrEqual(14.4);
      expect(peak(chartOf('axis', 1, seed))).toBeLessThanOrEqual(12.6);
    }
  });

  it('階段は低いレベルでも山を持ち、レベルを上げて薄くなることはほとんどない', () => {
    let last = 0;
    for (const level of [1, 3, 5, 7, 9, 10, 11, 12] as const) {
      const chart = chartOf('stairs', level, 31);
      const average = keyDensity(chart);
      expect(peak(chart) / average).toBeGreaterThan(1.25);
      expect(average).toBeGreaterThan(last - 0.3);
      last = average;
    }
  });
});
