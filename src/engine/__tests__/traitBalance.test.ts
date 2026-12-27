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
});
