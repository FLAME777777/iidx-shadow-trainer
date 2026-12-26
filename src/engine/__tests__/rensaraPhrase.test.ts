import { describe, expect, it } from 'vitest';
import { validateChart } from '../chartValidator';
import { appendInfiniteMeasures, applyLevelScaling, generateChart } from '../generator';
import {
  PHRASE_MEASURES,
  buildRensaraMeasure,
  rensaraDivision,
  runBeats,
  scratchMinGapMs,
} from '../rensaraPhrase';
import { DEFAULT_GENERATOR_CONFIG, sanitizeGeneratorConfig } from '../share';
import { configForTraits } from '../traitGenerator';
import type { ChartData, DifficultyLevel, GeneratorConfig } from '../types';

const LEVELS: DifficultyLevel[] = [1, 4, 8, 11, 16];
const rensara = (level: DifficultyLevel, patch: Partial<GeneratorConfig> = {}): GeneratorConfig => ({
  ...applyLevelScaling({ ...DEFAULT_GENERATOR_CONFIG, measures: 32 }, level, 'scratch-rensara-mix'),
  ...patch,
});

/** 小節ごとの皿の位置（小節頭からの拍） */
function bars(chart: ChartData): number[][] {
  const out = Array.from({ length: chart.totalMeasures }, (): number[] => []);
  for (const n of chart.notes) {
    if (n.l !== 0) continue;
    const at = n.t - chart.leadInBeats;
    const m = Math.floor(at / 4 + 1e-6);
    out[m].push(Number((at - m * 4).toFixed(3)));
  }
  return out;
}

describe('連皿のまとまり', () => {
  it('どのレベル・BPM・分割でも、最小間隔を守る', () => {
    for (const level of LEVELS)
      for (const bpm of [90, 140, 180, 230])
        for (const scratchRhythm of ['12', '16', '24', 'musical-mix'] as const) {
          const config = rensara(level, { bpm, scratchRhythm });
          const chart = generateChart(config);
          const times = chart.notes.filter((n) => n.l === 0).map((n) => n.timeMs);
          const gaps = times.slice(1).map((t, i) => t - times[i]);
          expect(Math.min(...gaps)).toBeGreaterThanOrEqual(scratchMinGapMs(config) - 1);
          expect(validateChart(chart).filter((i) => i.severity === 'error')).toEqual([]);
        }
  });

  it('低いレベルほど間隔を広く取り、指定した値を優先する', () => {
    const gaps = Array.from({ length: 16 }, (_, i) =>
      scratchMinGapMs({ level: (i + 1) as DifficultyLevel })
    );
    expect(gaps).toEqual([...gaps].sort((a, b) => b - a));
    const config = rensara(1, { bpm: 150, scratchRhythm: '24' });
    expect(rensaraDivision(config)).toBeLessThan(24);
    expect(rensaraDivision({ ...config, scratchMinGapMs: 60 })).toBe(24);
  });

  it('1・2小節目は同じ形、3小節目は変化し、4小節目は拍で終わって4拍目を空ける', () => {
    for (const level of LEVELS)
      for (let seed = 1; seed <= 20; seed++) {
        const config = rensara(level, { seed });
        for (const phrase of [0, 1, 3, 4, 5, 7]) {
          const [first, second, third, last] = Array.from({ length: PHRASE_MEASURES }, (_, place) =>
            buildRensaraMeasure(config, config.bpm, phrase, place, false).flatMap(runBeats)
          );
          expect(first[0]! % 1).toBe(0);
          expect(second).toEqual(first);
          expect(third).not.toEqual(first);
          expect(last.at(-1)! % 1).toBeCloseTo(0);
          expect(last.at(-1)).toBeLessThanOrEqual(3);
        }
      }
  });

  it('16小節の中に、休みの区間と濃い区間がある', () => {
    for (const level of LEVELS) {
      const counts = bars(generateChart(rensara(level))).map((b) => b.length);
      const sum = (from: number) => counts.slice(from, from + 4).reduce((a, b) => a + b, 0);
      expect(counts.slice(8, 10)).toEqual([0, 0]);
      expect(sum(8)).toBeLessThan(sum(0));
      expect(sum(4)).toBeGreaterThan(sum(0));
    }
  });

  it('連皿の間の鍵盤は、皿と同時に来て、皿のない所より薄い', () => {
    for (const level of LEVELS) {
      const chart = generateChart(rensara(level));
      const scratch = chart.notes.filter((n) => n.l === 0).map((n) => n.timeMs);
      const near = chart.notes.filter(
        (n) => n.l !== 0 && scratch.some((t) => Math.abs(t - n.timeMs) > 1 && Math.abs(t - n.timeMs) < 45)
      );
      expect(near).toEqual([]);
      const keysIn = (from: number) =>
        chart.notes.filter((n) => n.l !== 0 && Math.floor((n.t - chart.leadInBeats) / 16) === from).length;
      expect(keysIn(1)).toBeLessThan(keysIn(2));
    }
  });

  it('無限モードで継ぎ足しても、最初から長く作ったときと皿の並びが同じ', () => {
    const chart = generateChart(rensara(8, { infinite: true }));
    while (chart.totalMeasures < 96) appendInfiniteMeasures(chart, 16);
    const long = generateChart(rensara(8, { measures: 96 }));
    expect(bars(chart).slice(0, 96)).toEqual(bars(long));
  });

  it('ほかの傾向と混ぜても連皿が残る', () => {
    for (const level of LEVELS)
      for (const other of ['randa', 'scratch'] as const) {
        const { missing } = configForTraits(DEFAULT_GENERATOR_CONFIG, level, ['rensara', other]);
        expect(missing, `Lv${level} ${other}`).not.toContain('rensara');
      }
  });

  it('最小間隔は範囲に収め、指定しなければ項目を持たない', () => {
    const { min, max } = { min: 40, max: 200 };
    expect(sanitizeGeneratorConfig({ ...rensara(5), scratchMinGapMs: 5 }).scratchMinGapMs).toBe(min);
    expect(sanitizeGeneratorConfig({ ...rensara(5), scratchMinGapMs: 999 }).scratchMinGapMs).toBe(max);
    expect('scratchMinGapMs' in sanitizeGeneratorConfig(rensara(5))).toBe(false);
  });
});
