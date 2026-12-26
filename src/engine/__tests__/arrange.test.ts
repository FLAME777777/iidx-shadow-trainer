import { describe, expect, it } from 'vitest';
import { ALL_CHART_MODES } from '../analytics';
import { createArranger, densestSection, isReduced } from '../arrange';
import { validateChart } from '../chartValidator';
import {
  appendInfiniteMeasures,
  applyLevelScaling,
  createPlacementProcessor,
  generateChart,
  rebuildMeasureStats,
} from '../generator';
import {
  DEFAULT_GENERATOR_CONFIG,
  decodeShareCode,
  encodeShareCode,
  sanitizeGeneratorConfig,
} from '../share';
import type { ArrangeConfig, ChartData, ChartNote, GeneratorConfig } from '../types';

const base: GeneratorConfig = { ...DEFAULT_GENERATOR_CONFIG, measures: 16, seed: 20261226 };

function arranged(source: ChartData, arrange: ArrangeConfig): ChartData {
  const config = { ...source.config, arrange };
  const notes = createArranger(config, source.leadInBeats, config.sranGuardMs)(source.notes);
  return {
    ...source,
    config,
    notes,
    measureStats: rebuildMeasureStats(source.measureStats, notes, source.leadInBeats),
  };
}

const errors = (chart: ChartData) => validateChart(chart).filter((i) => i.severity === 'error');
const scratches = (chart: ChartData) => chart.notes.filter((n) => n.l === 0);
const timing = (chart: ChartData) => chart.notes.map((n) => n.timeMs);

function chords(notes: readonly ChartNote[]): ChartNote[][] {
  const map = new Map<number, ChartNote[]>();
  for (const n of notes) {
    if (n.l === 0) continue;
    map.set(n.timeMs, [...(map.get(n.timeMs) ?? []), n]);
  }
  return [...map.values()].filter((c) => c.length >= 2);
}

const symmetricShare = (notes: readonly ChartNote[]) => {
  const all = chords(notes);
  const ok = all.filter((c) => c.every((n) => c.some((m) => m.l === 8 - n.l)));
  return ok.length / all.length;
};

describe('分解・変形', () => {
  const variants: ArrangeConfig[] = [
    { shift: 2 },
    { symmetry: 'on' },
    { symmetry: 'alternate', shift: 1 },
    { thin: 1 },
    { keepLanes: [1, 2, 3], thin: 2 },
  ];

  it('全系統・使う鍵盤・皿絡みとの組み合わせで、壊れた譜面にならない', () => {
    for (const mode of ALL_CHART_MODES) {
      for (const level of [1, 8, 16] as const) {
        for (const extra of [{}, { keyLanes: [2, 4, 6] }, { scratchKeys: 'left' as const }]) {
          const config = applyLevelScaling({ ...base, mode, cnEnabled: true, ...extra }, level);
          const source = generateChart(config);
          for (const arrange of variants) {
            const chart = arranged(source, arrange);
            expect(errors(chart), `${mode} Lv${level} ${JSON.stringify(arrange)}`).toEqual([]);
            expect(scratches(chart)).toEqual(scratches(source));
          }
        }
      }
    }
  });

  it('少ない段階のノーツは、次の段階にも必ず含まれる', () => {
    const source = generateChart(applyLevelScaling(base, 10));
    const ids = ([1, 2, 3] as const).map(
      (thin) => new Set(arranged(source, { thin }).notes.map((n) => n.id))
    );
    expect([...ids[0]].every((id) => ids[1].has(id))).toBe(true);
    expect([...ids[1]].every((id) => ids[2].has(id))).toBe(true);
    expect(ids[0].size).toBeLessThan(ids[1].size);
    expect(ids[2].size).toBeLessThan(source.notes.length);
  });

  it('残す鍵盤だけにし、使わない鍵盤しか残らない指定は無視する', () => {
    const source = generateChart({ ...base, keyLanes: [1, 2, 3] });
    const kept = arranged(source, { keepLanes: [1, 5] });
    expect(new Set(kept.notes.map((n) => n.l).filter((l) => l !== 0))).toEqual(new Set([1]));
    expect(arranged(source, { keepLanes: [6, 7] }).notes).toEqual(source.notes);
  });

  it('ずらしても対称にしても、リズムとノーツ数は変わらない', () => {
    const source = generateChart(applyLevelScaling({ ...base, mode: 'chord' }, 8));
    expect(timing(arranged(source, { shift: 3 }))).toEqual(timing(source));
    const symmetric = arranged(source, { symmetry: 'on' });
    expect(timing(symmetric)).toEqual(timing(source));
    expect(symmetricShare(symmetric.notes)).toBeGreaterThan(0.8);
    expect(symmetricShare(symmetric.notes)).toBeGreaterThan(symmetricShare(source.notes));
  });

  it('切り替えでは、4小節ごとに元の形へ戻る', () => {
    const source = generateChart(applyLevelScaling({ ...base, mode: 'chord' }, 8));
    const chart = arranged(source, { symmetry: 'alternate' });
    const part = (c: ChartData, block: number) =>
      c.notes
        .filter((n) => Math.floor((n.t - c.leadInBeats) / 16) === block)
        .map((n) => `${n.timeMs}:${n.l}`);
    expect(part(chart, 0)).not.toEqual(part(source, 0));
    expect(part(chart, 1)).toEqual(part(source, 1));
  });

  it('無限モードで継ぎ足しても壊れない', () => {
    for (const arrange of variants) {
      const config = { ...applyLevelScaling({ ...base, mode: 'cn', cnEnabled: true }, 10), infinite: true, arrange };
      const chart = generateChart(config);
      const placer = createPlacementProcessor('s-random', 7, 60, chart.leadInBeats, config);
      const arrangeNotes = createArranger(config, chart.leadInBeats, 60);
      const proc = { process: (notes: ChartNote[]) => arrangeNotes(placer.process(notes)) };
      chart.notes = proc.process(chart.notes);
      chart.measureStats = rebuildMeasureStats(chart.measureStats, chart.notes, chart.leadInBeats);
      for (let i = 0; i < 3; i++) appendInfiniteMeasures(chart, 16, proc);
      expect(errors(chart), JSON.stringify(arrange)).toEqual([]);
    }
  });

  it('共有コードで往復し、使わなければ項目を持たない', () => {
    const arrange: ArrangeConfig = { shift: 2, symmetry: 'alternate', keepLanes: [1, 2], thin: 1 };
    expect(sanitizeGeneratorConfig({ ...base, arrange }).arrange).toEqual(arrange);
    const code = encodeShareCode({ ...base, arrange }, 't', '');
    expect(decodeShareCode(code).config.arrange).toEqual(arrange);
    expect('arrange' in sanitizeGeneratorConfig({ ...base })).toBe(false);
    const broken = { ...base, arrange: { shift: 9, symmetry: 'x', thin: 4, keepLanes: [] } };
    expect('arrange' in sanitizeGeneratorConfig(broken)).toBe(false);
  });

  it('鍵盤が減る指定だけを区別する', () => {
    expect(isReduced({ arrange: { shift: 1, symmetry: 'on' } })).toBe(false);
    expect(isReduced({ arrange: { thin: 3 } })).toBe(true);
    expect(isReduced({ arrange: { keepLanes: [1] } })).toBe(true);
  });

  it('最もノーツの多い4小節を選ぶ', () => {
    const stats = [1, 9, 2, 8, 9, 7, 1].map((total, i) => ({ measure: i + 1, total }));
    expect(densestSection(stats)).toEqual({ start: 2, end: 5 });
    expect(densestSection(stats.slice(0, 2))).toEqual({ start: 1, end: 2 });
    expect(densestSection([])).toBeNull();
  });
});
