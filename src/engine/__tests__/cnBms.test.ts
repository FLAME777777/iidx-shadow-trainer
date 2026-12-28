import { describe, expect, it } from 'vitest';
import { bmsCnBandLabel, bmsCnDensity } from '../cnBms';
import { applyLevelScaling, generateChart } from '../generator';
import { configBandLabel, configLevelLabel } from '../levels';
import { DEFAULT_GENERATOR_CONFIG, decodeShareCode, encodeShareCode } from '../share';
import { analyzeGenerated, configForTraits } from '../traitGenerator';
import type { DifficultyLevel, GeneratorConfig } from '../types';

const LEVELS = Array.from({ length: 16 }, (_, i) => (i + 1) as DifficultyLevel);
const base: GeneratorConfig = { ...DEFAULT_GENERATOR_CONFIG, measures: 64, cnRange: 'bms' };
const configAt = (level: DifficultyLevel, seed = 104_746) => configForTraits({ ...base, seed }, level, ['cn']).config;
const cnPerMinute = (config: GeneratorConfig) => {
  const chart = generateChart(config);
  return chart.notes.filter((n) => n.type === 1).length / (chart.totalDurationMs / 60_000);
};

describe('CN の BMS 範囲', () => {
  it('段の名前は ◆10〜◆25 で、IIDX の範囲と見分けられる', () => {
    expect(LEVELS.map(bmsCnBandLabel).filter((_, i) => i % 15 === 0)).toEqual(['LN ◆10', 'LN ◆25']);
    const config = { ...base, mode: 'cn' as const, level: 4 as const };
    expect(configBandLabel(config)).toBe('LN ◆13');
    expect(configLevelLabel(config)).toBe('BMS Lv.4');
    expect(configLevelLabel({ ...config, cnRange: undefined })).toBe('Lv.4');
  });

  it('レベルを上げるほど CN が増え、Lv.16 は IIDX の Lv.16 よりはるかに多い', () => {
    const mean = (level: DifficultyLevel) => [1, 2, 3, 4].reduce((sum, s) => sum + cnPerMinute(configAt(level, s * 104_729 + 17)) / 4, 0);
    const values = ([1, 6, 11, 16] as const).map(mean);
    for (let i = 1; i < values.length; i++) expect(values[i]).toBeGreaterThan(values[i - 1] * 1.2);
    const iidx = configForTraits({ ...base, cnRange: undefined, seed: 104_746 }, 16, ['cn']).config;
    expect(values[3]).toBeGreaterThan(cnPerMinute(iidx) * 4);
  });

  it('上限の自動補正を受けず、傾向は必ず出る', () => {
    for (const level of LEVELS) {
      const result = configForTraits({ ...base, seed: 104_746 }, level, ['cn']);
      expect([result.missing, result.excess], `Lv.${level}`).toEqual([[], []]);
      expect(result.config.density).toBe(Number(bmsCnDensity(level).toFixed(1)));
    }
    expect(analyzeGenerated(generateChart(configAt(16))).radar.CHARGE).toBeGreaterThan(300);
  });

  it('同じ鍵盤の CN は重ならず、皿の長押しは入らない', () => {
    for (const level of [1, 8, 16] as const) {
      const end = new Array<number>(8).fill(-Infinity);
      for (const n of [...generateChart(configAt(level)).notes].sort((a, b) => a.timeMs - b.timeMs)) {
        expect(n.timeMs).toBeGreaterThan(end[n.l]);
        if (n.l === 0) expect(n.type).toBe(0);
        end[n.l] = n.endTimeMs ?? n.timeMs;
      }
    }
  });

  it('CN の始点のまわりに、ふつうのノーツが来すぎない', () => {
    const chart = generateChart(configAt(16));
    const near = 16_500 / chart.config.bpm;
    const taps = chart.notes.filter((n) => n.type === 0).map((n) => n.timeMs);
    const cns = chart.notes.filter((n) => n.type === 1);
    const around = cns.reduce((sum, c) => sum + taps.filter((t) => Math.abs(t - c.timeMs) <= near).length, 0);
    expect(around / (chart.totalDurationMs / 60_000)).toBeLessThan(800);
  });

  it('同じ設定なら同じ譜面になり、共有コードでも変わらない', () => {
    const config = configAt(9);
    expect(generateChart(config).notes).toEqual(generateChart(config).notes);
    expect(decodeShareCode(encodeShareCode(config, 't', '')).config).toEqual(config);
  });

  it('CN 以外の系統では働かない', () => {
    const plain = applyLevelScaling({ ...DEFAULT_GENERATOR_CONFIG, measures: 16 }, 8, 'randa-basic');
    expect(generateChart({ ...plain, mode: 'randa', cnRange: 'bms' }).notes).toEqual(generateChart({ ...plain, mode: 'randa' }).notes);
  });
});
