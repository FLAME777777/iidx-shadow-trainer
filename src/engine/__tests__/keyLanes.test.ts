import { describe, expect, it } from 'vitest';
import { ALL_CHART_MODES } from '../analytics';
import { validateChart } from '../chartValidator';
import {
  DRILL_PATTERN_LIST,
  appendInfiniteMeasures,
  applyLevelScaling,
  createPlacementProcessor,
  generateChart,
} from '../generator';
import { normalizeKeyLanes, usedKeys } from '../keyLanes';
import {
  DEFAULT_GENERATOR_CONFIG,
  decodeShareCode,
  encodeShareCode,
  sanitizeGeneratorConfig,
} from '../share';
import { analyzeGenerated, configForTraits, laneLimitReason } from '../traitGenerator';
import type { ChartData, DifficultyLevel, GeneratorConfig, PlacementOption } from '../types';

const LANE_SETS = [[1, 2, 3], [4, 5, 6, 7], [2, 3, 5, 6], [1, 3, 5, 7], [1, 7], [4]];
const base: GeneratorConfig = { ...DEFAULT_GENERATOR_CONFIG, measures: 16, seed: 20261226 };

function expectOnly(chart: ChartData, lanes: readonly number[]) {
  expect(validateChart(chart).filter((i) => i.severity === 'error')).toEqual([]);
  expect(chart.notes.length).toBeGreaterThan(0);
  expect(chart.notes.filter((n) => n.l !== 0 && !lanes.includes(n.l))).toEqual([]);
}

describe('使う鍵盤', () => {
  it('どの系統・ドリルでも、選んだ鍵盤だけに置く', () => {
    for (const keyLanes of LANE_SETS) {
      for (const level of [1, 8, 16] as DifficultyLevel[]) {
        for (const mode of ALL_CHART_MODES) {
          const config = { ...base, mode, keyLanes, cnEnabled: true };
          expectOnly(generateChart(applyLevelScaling(config, level)), keyLanes);
        }
        for (const { id } of DRILL_PATTERN_LIST) {
          const config = applyLevelScaling({ ...base, keyLanes }, level, 'drill-technique');
          expectOnly(generateChart({ ...config, drillPattern: id }), keyLanes);
        }
      }
    }
  });

  it('配置オプションと無限モードの追記でも、選んだ鍵盤から外れない', () => {
    const placements: PlacementOption[] = [
      'mirror', 'random', 'r-random', 's-random', 'h-random', 's-random-pure', 'all-scratch', 'alt-mirror',
    ];
    for (const keyLanes of LANE_SETS) {
      for (const placement of placements) {
        const chart = generateChart({ ...base, keyLanes, infinite: true });
        const { sranGuardMs } = chart.config;
        const proc = createPlacementProcessor(placement, 7, sranGuardMs, chart.leadInBeats, keyLanes);
        chart.notes = proc.process(chart.notes);
        appendInfiniteMeasures(chart, 16, proc);
        expect(chart.notes.filter((n) => n.l !== 0 && !keyLanes.includes(n.l))).toEqual([]);
      }
    }
  });

  it('量をそろえると、鍵盤ごとの差が縮まる', () => {
    const spread = (evenKeys?: true) => {
      const { notes } = generateChart({ ...base, measures: 64, evenKeys });
      const counts = usedKeys({}).map((l) => notes.filter((n) => n.l === l).length);
      return Math.max(...counts) - Math.min(...counts);
    };
    expect(spread(true)).toBeLessThanOrEqual(6);
    expect(spread(true)).toBeLessThan(spread());
  });

  it('狙った傾向が、絞った鍵盤でも出る。作れない組み合わせは理由を返す', () => {
    for (const keyLanes of [[1, 2, 3, 4], [4, 5, 6, 7]]) {
      for (const tag of ['randa', 'stairs', 'trill', 'jack'] as const) {
        const { config, missing } = configForTraits({ ...base, keyLanes }, 8, [tag]);
        expect(missing).toEqual([]);
        expect(analyzeGenerated(generateChart(config)).tags).toContain(tag);
        expect(laneLimitReason(tag, { keyLanes })).toBeNull();
      }
    }
    expect(laneLimitReason('stairs', { keyLanes: [1, 2, 3] })).toContain('4鍵以上');
    expect(laneLimitReason('chord', { keyLanes: [1, 2, 3, 4] })).toContain('右側');
    expect(laneLimitReason('stairs', {})).toBeNull();
  });

  it('共有コードで往復でき、使わないときは設定に何も足さない', () => {
    const config = { ...base, keyLanes: [2, 3, 5, 6], evenKeys: true as const };
    expect(decodeShareCode(encodeShareCode(config, 't', '')).config).toMatchObject({
      keyLanes: [2, 3, 5, 6],
      evenKeys: true,
    });
    const plain = sanitizeGeneratorConfig({ ...base, keyLanes: [1, 2, 3, 4, 5, 6, 7], evenKeys: false });
    expect(plain).not.toHaveProperty('keyLanes');
    expect(plain).not.toHaveProperty('evenKeys');
    expect(normalizeKeyLanes([])).toBeUndefined();
    expect(normalizeKeyLanes([7, 1, 1, 9, 'x'])).toEqual([1, 7]);
  });
});
