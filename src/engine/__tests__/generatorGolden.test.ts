import { describe, expect, it } from 'vitest';
import { ALL_CHART_MODES } from '../analytics';
import { computeChartHash } from '../chartHash';
import {
  DRILL_PATTERN_LIST,
  TRAINING_PRESETS,
  appendInfiniteMeasures,
  applyLevelScaling,
  createPlacementProcessor,
  generateChart,
} from '../generator';
import { GENERATOR_VERSION } from '../limits';
import { DEFAULT_GENERATOR_CONFIG } from '../share';
import type { DifficultyLevel, GeneratorConfig, JackMode, PlacementOption } from '../types';

// 生成結果の固定テスト。ここが落ちたら「同じ Seed の譜面が変わった」ことを意味する。
// 意図した変更なら limits.ts の GENERATOR_VERSION を上げ、`npx vitest run -u` で更新する。
const LEVELS: DifficultyLevel[] = [1, 5, 10, 16];
const JACKS: JackMode[] = ['standard', 'strict', 'wild'];
const PLACEMENTS: PlacementOption[] = [
  'regular', 'mirror', 'random', 'r-random', 's-random',
  'h-random', 's-random-pure', 'all-scratch', 'no-scratch', 'alt-mirror',
];
const base: GeneratorConfig = { ...DEFAULT_GENERATOR_CONFIG, measures: 16, seed: 20261225 };

describe(`生成結果の固定 (generator ${GENERATOR_VERSION})`, () => {
  it('12系統 × 代表レベル × 縦連制御', () => {
    const out: Record<string, string> = {};
    for (const mode of ALL_CHART_MODES)
      for (const lv of LEVELS)
        for (const jackMode of JACKS)
          out[`${mode}/Lv${lv}/${jackMode}`] = computeChartHash(
            generateChart(applyLevelScaling({ ...base, mode, jackMode }, lv))
          );
    expect(out).toMatchSnapshot();
  });

  it('17プリセットと8種ドリル', () => {
    const out: Record<string, string> = {};
    for (const p of TRAINING_PRESETS)
      out[p.id] = computeChartHash(generateChart(applyLevelScaling(base, 8, p.id)));
    for (const d of DRILL_PATTERN_LIST)
      out[`drill:${d.id}`] = computeChartHash(
        generateChart({ ...applyLevelScaling(base, 8, 'drill-technique'), drillPattern: d.id })
      );
    expect(out).toMatchSnapshot();
  });

  it('配置10種（無限モードの追記込み）', () => {
    const out: Record<string, string> = {};
    for (const pl of PLACEMENTS) {
      const chart = generateChart({ ...base, mode: 'mix', infinite: true, cnEnabled: true });
      const proc = createPlacementProcessor(pl, 7777, chart.config.sranGuardMs, chart.leadInBeats);
      chart.notes = proc.process(chart.notes);
      appendInfiniteMeasures(chart, 16, proc);
      out[pl] = computeChartHash(chart);
    }
    expect(out).toMatchSnapshot();
  });
});
