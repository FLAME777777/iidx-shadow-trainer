import { describe, expect, it } from 'vitest';
import { analyzeChart, noteUnits, speedPointsFromBpm } from '../chartTraits';
import type { NoteUnit } from '../chartTraits';
import { generateChart } from '../generator';
import { PlaySession } from '../playSession';
import { createRng } from '../prng';
import { completeRuns } from '../runStore';
import type { RunBundle } from '../runTypes';
import { DEFAULT_GENERATOR_CONFIG, DEFAULT_PLAY_SETTINGS } from '../share';
import { configForTraits } from '../traitGenerator';
import type { ChartData, ChartNote, GeneratorConfig } from '../types';
import { MIN_CHARTS, findWeaknesses, samplePlay } from '../weakness';
import type { PlaySample } from '../weakness';

type MissRate = (note: ChartNote, units: readonly NoteUnit[]) => number;

/** missRate の割合で叩き逃すプレイを記録する */
function play(chart: ChartData, missRate: MissRate, seed: number, rate = 1, stopAtMs = Infinity): RunBundle {
  const bundles: RunBundle[] = [];
  const session = new PlaySession(
    () => ({ settings: DEFAULT_PLAY_SETTINGS, rate, gamepadId: null, estimatedHz: 60, appVersion: 'test' }),
    (b) => bundles.push(b)
  );
  session.loadChart(chart, 'regular', 1, 'normal');
  session.resume(0);
  const rng = createRng(seed);
  const units = noteUnits(chart.notes, speedPointsFromBpm(chart.bpmTimeline), rate);
  const events = chart.notes
    .filter((n) => n.timeMs < stopAtMs && rng() >= missRate(n, units.get(n.id) ?? []))
    .flatMap((n) => [
      { lane: n.l, kind: 'press' as const, chartMs: n.timeMs },
      { lane: n.l, kind: 'release' as const, chartMs: n.type === 1 ? n.endTimeMs! : n.timeMs + 15 },
    ])
    .sort((a, b) => a.chartMs - b.chartMs);
  for (const e of events) session.input({ ...e, source: 'keyboard', perfMs: e.chartMs, quantMs: 0 }, true);
  session.finish('end', chart.totalDurationMs, 0);
  return bundles[0];
}

const chartOf = (seed: number, patch: Partial<GeneratorConfig> = {}) =>
  generateChart({
    ...configForTraits({ ...DEFAULT_GENERATOR_CONFIG, seed }, 9, ['randa', 'scratch']).config,
    ...patch,
  });

const samplesOf = (count: number, missRate: MissRate): PlaySample[] =>
  Array.from({ length: count }, (_, i) => samplePlay(play(chartOf(i + 1), missRate, i + 100))!);

const verdictOf = (samples: PlaySample[], unit: NoteUnit) =>
  findWeaknesses(samples).find((r) => r.unit === unit)!.verdict;

const total = (sample: PlaySample) => {
  let notes = 0;
  let misses = 0;
  for (const cell of sample.cells.values())
    for (const t of cell.values()) {
      notes += t.notes;
      misses += t.misses;
    }
  return { notes, misses };
};

describe('ミスが多い配置', () => {
  it('決まった配置だけミスが多いと、その配置を見つける', () => {
    const samples = samplesOf(8, (_, units) => (units.includes('scratch') ? 0.2 : 0.04));
    const results = findWeaknesses(samples);
    const weak = results.filter((r) => r.verdict === 'weak');
    expect(weak.map((r) => r.unit)).toEqual(['scratch']);
    expect(weak[0].missRate).toBeGreaterThan(weak[0].peerMissRate * 2);
  });

  it('どこも同じようにミスするときは、苦手を出さない', () => {
    const samples = samplesOf(8, () => 0.08);
    expect(findWeaknesses(samples).filter((r) => r.verdict === 'weak')).toEqual([]);
    expect(verdictOf(samples, 'scratch')).toBe('even');
  });

  it('同じ鍵が続く所で1回打ち損ねても、後に連なる BAD は数えない', () => {
    const chart = generateChart(configForTraits({ ...DEFAULT_GENERATOR_CONFIG, measures: 64 }, 9, ['jack']).config);
    let omitted = 0;
    const bundle = play(chart, (n, units) => {
      const omit = n.id % 4 === 0 && units.includes('jack');
      if (omit) omitted++;
      return omit ? 1 : 0;
    }, 1);
    const { counts } = bundle.record.digest;
    expect(omitted).toBeGreaterThan(5);
    expect(counts.BAD + counts.POOR - counts.emptyPoor).toBeGreaterThan(omitted);
    expect(total(samplePlay(bundle)!).misses).toBe(omitted);
  });

  it('密度が高いほどミスが増えるだけなら、苦手とはしない', () => {
    const samples = Array.from({ length: 8 }, (_, i) => {
      const chart = chartOf(i + 1);
      const times = chart.notes.map((n) => n.timeMs);
      const near = (t: number) => times.filter((x) => Math.abs(x - t) <= 1000).length / 2;
      return samplePlay(play(chart, (n) => Math.max(0, near(n.timeMs) - 8) * 0.02, i + 50))!;
    });
    expect(findWeaknesses(samples).filter((r) => r.verdict === 'weak')).toEqual([]);
  });

  it('件数が少ないうちは判断しない。同じ譜面を繰り返しても増えない', () => {
    const missRate: MissRate = (_, units) => (units.includes('scratch') ? 0.3 : 0.02);
    expect(findWeaknesses([]).every((r) => r.verdict === 'unknown')).toBe(true);
    expect(verdictOf(samplesOf(MIN_CHARTS - 1, missRate), 'scratch')).toBe('unknown');
    const chart = chartOf(1);
    const repeated = Array.from({ length: 10 }, (_, i) => samplePlay(play(chart, missRate, i))!);
    const result = findWeaknesses(repeated).find((r) => r.unit === 'scratch')!;
    expect(result).toMatchObject({ verdict: 'unknown', charts: 1 });
  });

  it('途中から弾くのをやめた部分は数えない', () => {
    const chart = chartOf(3);
    const half = chart.notes[Math.floor(chart.notes.length / 2)].timeMs;
    const { notes, misses } = total(samplePlay(play(chart, () => 0, 1, 1, half))!);
    expect(notes).toBeLessThan(chart.notes.length * 0.65);
    expect(misses).toBeLessThan(notes * 0.2);
  });

  it('倍率を変えたプレイは、実際に弾いた速さで密度を測る', () => {
    const chart = chartOf(4);
    const top = (rate: number) => Math.max(...samplePlay(play(chart, () => 0, 1, rate))!.cells.keys());
    expect(top(1.5)).toBeGreaterThan(top(1));
  });

  it('記録と合わないプレイは使わない', () => {
    const bundle = play(chartOf(5), () => 0.1, 1);
    const digest = { ...bundle.record.digest, recordsHash: 'x' };
    expect(samplePlay({ ...bundle, record: { ...bundle.record, digest } })).toBeNull();
  });

  it('途中で止めたプレイ・鍵盤を減らした譜面・旧履歴は対象にしない', () => {
    const { record } = play(chartOf(6), () => 0.1, 1);
    expect(record.outcome).toBe('full');
    expect(
      completeRuns([
        record,
        { ...record, outcome: 'interrupted' },
        { ...record, outcome: 'loop' },
        { ...record, config: { ...record.config, arrange: { thin: 1 } } },
        { kind: 'legacy', id: 'old', startedAt: record.startedAt, entry: record.entry },
      ])
    ).toEqual([record]);
  });
});

describe('ノーツごとの配置の種類', () => {
  it('派生に入るノーツは元の種類に入れず、連皿の皿は「皿」に入れない', () => {
    for (const tags of [['stairs'], ['jack'], ['randa'], ['scratch', 'rensara']] as const) {
      const { config } = configForTraits(DEFAULT_GENERATOR_CONFIG, 12, tags);
      const chart = generateChart(config);
      const all = [...noteUnits(chart.notes, speedPointsFromBpm(chart.bpmTimeline)).values()];
      expect(all.length).toBe(chart.notes.length);
      for (const [a, b] of [['stairs', 'slope'], ['jack', 'microJack'], ['scratch', 'rensara']] as const) {
        expect(all.some((u) => u.includes(a) && u.includes(b))).toBe(false);
      }
    }
  });

  it('皿と連皿を合わせると、皿の割合と同じになる', () => {
    const chart = generateChart(configForTraits(DEFAULT_GENERATOR_CONFIG, 8, ['rensara']).config);
    const speeds = speedPointsFromBpm(chart.bpmTimeline);
    const units = [...noteUnits(chart.notes, speeds).values()];
    const count = units.filter((u) => u.includes('scratch') || u.includes('rensara')).length;
    expect(count / chart.notes.length).toBeCloseTo(analyzeChart(chart.notes, speeds).shares.scratch);
  });
});
