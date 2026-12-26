import { describe, expect, it } from 'vitest';
import { ALL_CHART_MODES } from '../analytics';
import { validateChart } from '../chartValidator';
import {
  appendInfiniteMeasures,
  applyLevelScaling,
  createPlacementProcessor,
  generateChart,
  rebuildMeasureStats,
} from '../generator';
import { measureScratchKeys, scratchKeyGroup } from '../scratchKeys';
import { DEFAULT_GENERATOR_CONFIG, decodeShareCode, encodeShareCode, sanitizeGeneratorConfig } from '../share';
import { analyzeGenerated, configForTraits } from '../traitGenerator';
import type { ChartData, DifficultyLevel, GeneratorConfig, PlacementOption } from '../types';

const base: GeneratorConfig = { ...DEFAULT_GENERATOR_CONFIG, seed: 20261226 };
const CHOICES = ['left', 'right', 'chord'] as const;
const scratchBeats = (c: ChartData) => c.notes.filter((n) => n.l === 0).map((n) => n.t);
const errors = (c: ChartData) => validateChart(c).filter((i) => i.severity === 'error');

describe('皿絡み', () => {
  it('どの系統でも、皿の位置と枚数を変えない', () => {
    for (const mode of ALL_CHART_MODES) {
      for (const level of [1, 8, 16] as DifficultyLevel[]) {
        const config = applyLevelScaling({ ...base, mode, cnEnabled: true }, level);
        const plain = scratchBeats(generateChart(config));
        for (const scratchKeys of CHOICES) {
          const chart = generateChart({ ...config, scratchKeys, scratchOverlap: 0.6 });
          expect(scratchBeats(chart)).toEqual(plain);
          expect(errors(chart)).toEqual([]);
        }
      }
    }
  });

  it('選んだ側・同時押しだけが皿に重なり、量も選んだとおりに増える', () => {
    for (const tag of ['scratch', 'rensara'] as const) {
      for (const level of [3, 8, 13] as DifficultyLevel[]) {
        const { config } = configForTraits(base, level, [tag]);
        for (const scratchKeys of CHOICES) {
          const stats = [0.3, 0.6, 1].map((scratchOverlap) => {
            const chart = generateChart({ ...config, scratchKeys, scratchOverlap });
            expect(analyzeGenerated(chart).shares.jack).toBeLessThan(0.1);
            return measureScratchKeys(chart.notes, scratchKeyGroup({ scratchKeys }));
          });
          for (const s of stats) expect(scratchKeys === 'chord' ? s.chord : s.inLanes).toBe(1);
          expect(stats[0].overlap).toBeLessThan(0.45);
          expect(stats[1].overlap).toBeGreaterThan(stats[0].overlap);
          expect(stats[2].overlap).toBeGreaterThan(0.95);
        }
      }
    }
  });

  it('配置オプションと無限モードの追記でも、選んだ側を保つ', () => {
    const placements: PlacementOption[] = ['mirror', 'random', 'r-random', 's-random', 'h-random', 'alt-mirror'];
    const { config } = configForTraits(base, 8, ['scratch']);
    for (const placement of placements) {
      const chart = generateChart({ ...config, infinite: true, scratchKeys: 'left', scratchOverlap: 1 });
      const proc = createPlacementProcessor(placement, 7, 60, chart.leadInBeats, chart.config);
      chart.notes = proc.process(chart.notes);
      chart.measureStats = rebuildMeasureStats(chart.measureStats, chart.notes, chart.leadInBeats);
      appendInfiniteMeasures(chart, 16, proc);
      expect(errors(chart)).toEqual([]);
      expect(measureScratchKeys(chart.notes, [1, 2, 3]).inLanes).toBe(1);
    }
  });

  it('使う鍵盤を絞ると、その中で左右に分ける', () => {
    expect(scratchKeyGroup({ scratchKeys: 'left' })).toEqual([1, 2, 3]);
    expect(scratchKeyGroup({ scratchKeys: 'right' })).toEqual([5, 6, 7]);
    expect(scratchKeyGroup({ scratchKeys: 'left', keyLanes: [4, 5, 6, 7] })).toEqual([4, 5]);
    expect(scratchKeyGroup({ scratchKeys: 'left', keyLanes: [1, 2, 3] })).toEqual([1, 2]);
    expect(scratchKeyGroup({ scratchKeys: 'right', keyLanes: [1, 2, 3] })).toEqual([2, 3]);
    expect(scratchKeyGroup({ scratchKeys: 'right', keyLanes: [4] })).toEqual([4]);
  });

  it('共有コードで往復でき、使わないときは設定に何も足さない', () => {
    const code = encodeShareCode({ ...base, scratchKeys: 'right', scratchOverlap: 1 }, 't', '');
    expect(decodeShareCode(code).config).toMatchObject({ scratchKeys: 'right', scratchOverlap: 1 });
    const plain = sanitizeGeneratorConfig({ ...base, scratchKeys: 'x', scratchOverlap: 0.5 });
    expect(plain).not.toHaveProperty('scratchKeys');
    expect(plain).not.toHaveProperty('scratchOverlap');
  });
});
