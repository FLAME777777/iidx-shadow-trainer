import { describe, expect, it } from 'vitest';
import { chartFromNotes } from '../chartFromNotes';
import { computeChartHash } from '../chartHash';
import { generateChart } from '../generator';
import { analyzePlay, exAt, scoreGap } from '../playAnalysis';
import { buildPlayChart, laneOrderOf } from '../playChart';
import { PlaySession } from '../playSession';
import { ReplayPlayer, buildDigest, replayRun } from '../replay';
import type { RunBundle } from '../runTypes';
import { DEFAULT_GENERATOR_CONFIG, DEFAULT_PLAY_SETTINGS } from '../share';
import type { ChartData } from '../types';
import { bestSummary, songKeyOf, termsOf } from '../runIndex';
import { toPlayHistory } from '../runStore';
import type { RunRecord } from '../runTypes';

const config = { ...DEFAULT_GENERATOR_CONFIG, measures: 16, cnEnabled: true, cnRate: 0.2, seed: 77 };

/** ずらし方を決めて、譜面を最後まで叩いた記録を作る */
function play(chart: ChartData, deltaOf: (i: number) => number | null): RunBundle {
  let saved: RunBundle | null = null;
  const session = new PlaySession(
    () => ({ settings: DEFAULT_PLAY_SETTINGS, rate: 1, gamepadId: null, estimatedHz: 120, appVersion: 'test' }),
    (b) => { saved = b; }
  );
  session.loadChart(chart, 'regular', 1, 'normal');
  session.resume(0);
  const events = chart.notes.flatMap((n, i) => {
    const d = deltaOf(i);
    if (d === null) return [];
    const up = n.type === 1 ? n.endTimeMs! : n.timeMs + 30;
    return [{ ms: n.timeMs + d, lane: n.l, kind: 'press' as const }, { ms: Math.max(n.timeMs + d + 5, up), lane: n.l, kind: 'release' as const }];
  }).sort((a, b) => a.ms - b.ms);
  for (const e of events) {
    session.frame(e.ms, e.ms);
    session.input({ lane: e.lane, kind: e.kind, source: 'keyboard', chartMs: e.ms, perfMs: e.ms, quantMs: 0 }, true);
  }
  session.finish('end', chart.totalDurationMs, 0);
  return saved!;
}

const chart = buildPlayChart(generateChart(config), 'regular', 1).chart;
const bundle = play(chart, (i) => (i % 11 === 0 ? null : i % 3 === 0 ? -30 : i % 3 === 1 ? 25 : 0));
const judge = replayRun(bundle);

describe('プレーアナライズ', () => {
  const analysis = analyzePlay(chart, judge.getRecords());
  const snap = judge.getSnapshot();

  it('内訳の合計が、成績の件数と一致する', () => {
    const sum = (key: 'fast' | 'slow') => analysis.splits.reduce((n, s) => n + s[key], 0);
    for (const s of analysis.splits) expect(s.fast + s.slow + s.none).toBe(snap.counts[s.judge]);
    const pg = analysis.splits.find((s) => s.judge === 'PGREAT')!;
    // 本体の FAST・SLOW は PGREAT を数えないが、内訳では分ける
    expect(sum('fast') - pg.fast).toBe(snap.fastCount);
    expect(sum('slow') - pg.slow).toBe(snap.slowCount);
    expect(analysis.missCount).toBe(snap.counts.BAD + snap.counts.POOR);
    expect(analysis.comboBreak).toBeGreaterThan(0);
  });

  it('小節別・レーン別・伸び方の合計が、どれも最後のスコアになる', () => {
    const ex = (x: { rate: number | null; judged: number }) => Math.round((x.rate ?? 0) * x.judged * 2);
    expect(analysis.measures.reduce((n, m) => n + ex(m), 0)).toBe(snap.exScore);
    expect(analysis.lanes.reduce((n, l) => n + ex(l), 0)).toBe(snap.exScore);
    expect(exAt(analysis.curve, chart.totalDurationMs)).toBe(snap.exScore);
    expect(exAt(analysis.curve, 0)).toBe(0);
    expect(analysis.measures.length).toBeLessThanOrEqual(chart.totalMeasures);
  });
});

describe('リプレイ', () => {
  it('細かく刻んで流しても、戻ってやり直しても、記録と同じ成績になる', () => {
    const player = new ReplayPlayer(bundle);
    for (let ms = 0; ms < chart.totalDurationMs / 2; ms += 7.3) player.advance(ms, ms);
    player.seek(3000);
    for (let ms = 3000; ms < chart.totalDurationMs + 100; ms += 16.7) player.advance(ms, ms);
    player.finish();
    expect(buildDigest(player.judge)).toEqual(bundle.record.digest);
  });

  it('途中では、その時刻までの打鍵だけが反映される', () => {
    const player = new ReplayPlayer(bundle);
    const half = chart.totalDurationMs / 2;
    player.advance(half, 0);
    const done = player.judge.getRecords();
    expect(done.length).toBeGreaterThan(10);
    expect(done.length).toBeLessThan(judge.getRecords().length);
    expect(Math.max(...done.map((r) => r.targetTimeMs))).toBeLessThan(half + 300);
  });

  it('保存した譜面から、流せる譜面を作り直せる', () => {
    const rebuilt = chartFromNotes({ config: bundle.record.config, ...bundle.chart });
    expect(computeChartHash(rebuilt)).toBe(bundle.record.chartHash);
    expect(rebuilt.measureStats.reduce((n, m) => n + m.total, 0)).toBe(chart.notes.length);
    expect(rebuilt.referenceBpm).toBe(chart.referenceBpm);
  });
});

describe('レーンの並び', () => {
  it('RANDOM の並びが、実際に流れる譜面と合う', () => {
    const base = generateChart(config);
    const order = laneOrderOf(config, 'random', 4242)!;
    const placed = buildPlayChart(base, 'random', 4242).chart;
    expect([...order].sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    base.notes.forEach((n, i) => {
      if (n.l !== 0) expect(order[placed.notes[i].l - 1]).toBe(n.l);
    });
    expect(laneOrderOf(config, 'mirror', 1)).toEqual([7, 6, 5, 4, 3, 2, 1]);
    expect(laneOrderOf(config, 's-random', 1)).toBeNull();
  });
});

describe('自己ベスト', () => {
  const run = (id: string, exScore: number, startedAt: string, patch: Partial<RunRecord> = {}): RunRecord =>
    ({ ...bundle.record, id, startedAt, digest: { ...bundle.record.digest, exScore }, ...patch });
  const key = songKeyOf(bundle.record);
  const terms = termsOf(bundle.record);

  it('同じ譜面・同じ条件の、いちばん高いスコアを選ぶ', () => {
    const easy = { judgeTiming: { ...bundle.record.judgeTiming!, id: 'easy' as const } };
    const runs = [run('d', 900, '2026-04', easy), run('e', 950, '2026-05', { initialRate: 0.5 }), run('f', 990, '2026-06', { placement: 'h-random' }), run('c', 500, '2026-03'), run('b', 700, '2026-02'), run('a', 700, '2026-01')];
    expect(bestSummary(runs, key, terms)).toMatchObject({ record: { id: 'a' }, count: 3 });
    expect(bestSummary(runs, 'other', terms)).toBeNull();
    // その記録より前だけを比べる
    expect(bestSummary(runs, key, terms, runs[4])?.record.id).toBe('a');
    expect(bestSummary(runs, key, terms, runs[5])).toBeNull();
  });

  it('RANDOM を引き直しても同じ曲とみなし、配置後のハッシュでは分けない', () => {
    const runs = [run('new', 600, '2026-02', { placement: 'random', placementSeed: 2, chartHash: '2'.repeat(16) }), run('old', 800, '2026-01', { placement: 'random', placementSeed: 1, chartHash: '1'.repeat(16) })];
    expect(bestSummary(runs, key, { ...terms, placement: 'mirror' })).toMatchObject({ record: { id: 'old' }, count: 2 });
    expect(toPlayHistory(runs).map((e) => e.playCount)).toEqual([2, 2]);
    // 設定（Seed を含む）か生成の版が違えば、別の譜面
    expect(songKeyOf(run('x', 0, '', { config: { ...bundle.record.config, seed: 99 } }))).not.toBe(key);
    expect(songKeyOf(run('x', 0, '', { versions: { ...bundle.record.versions, generator: '1.0.0' } }))).not.toBe(key);
    const bms = (md5: string, chartHash: string) => songKeyOf(run('x', 0, '', { source: { kind: 'bms', md5, title: '', artist: '', level: '' }, chartHash }));
    expect(bms('a', '1')).toBe(bms('a', '2'));
    expect(bms('a', '1')).not.toBe(bms('b', '1'));
  });

  it('1万件の記録があっても、引くのに時間がかからない', () => {
    const many = Array.from({ length: 10_000 }, (_, i) => run(`m${i}`, i % 900, '2026-01', { config: { ...bundle.record.config, seed: i % 500 } }));
    const first = performance.now();
    bestSummary(many, key, terms);
    const built = performance.now() - first;
    const again = performance.now();
    for (let i = 0; i < 1000; i++) bestSummary(many, key, terms);
    expect((performance.now() - again) / 1000).toBeLessThan(1);
    expect(built).toBeLessThan(500);
  });
});

describe('段の境目との差', () => {
  it('いちばん近い境目を選び、足りないと −、越えていると + にする', () => {
    expect(scoreGap(1600, 1800)).toBe('AAA+0');
    expect(scoreGap(1580, 1800)).toBe('AAA-20');
    expect(scoreGap(1650, 1800)).toBe('AAA+50');
    expect(scoreGap(1790, 1800)).toBe('MAX-10');
    expect(scoreGap(0, 1800)).toBe('E-400');
    expect(scoreGap(0, 0)).toBe('');
  });
});
