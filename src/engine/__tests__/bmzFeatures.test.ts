import { describe, expect, it } from 'vitest';
import { FOLDERS, NO_RECORD, distribution, inFolder, recordsOfRuns, sortItems } from '../bms/selectList';
import type { ChartRecord, SelectItem } from '../bms/selectList';
import { gaugeOutcomes } from '../gaugeOutcomes';
import { generateChart } from '../generator';
import { buildPlayChart, laneOrderOf } from '../playChart';
import { PlaySession } from '../playSession';
import { mirrored, parseOrder, seedForOrder, shifted, shuffleByColor } from '../randomTrainer';
import type { RunBundle, RunRecord } from '../runTypes';
import { DEFAULT_GENERATOR_CONFIG, DEFAULT_PLAY_SETTINGS } from '../share';

const NOW = 1_700_000_000_000;
const DAY = 86_400_000;
const CONFIG = { ...DEFAULT_GENERATOR_CONFIG, measures: 8, seed: 3 };

function play(gaugeType: 'normal' | 'hard', skip: number): RunBundle {
  const out: RunBundle[] = [];
  const { chart } = buildPlayChart(generateChart(CONFIG), 'regular', 1);
  const s = new PlaySession(() => ({ settings: { ...DEFAULT_PLAY_SETTINGS, gaugeType }, rate: 1, gamepadId: null, estimatedHz: 60, appVersion: 't' }), (b) => out.push(b));
  s.loadChart(chart, 'regular', 1, gaugeType);
  s.resume(0);
  chart.notes.forEach((n, i) => i % skip !== 0 && s.input({ lane: n.l, kind: 'press', source: 'gamepad', chartMs: n.timeMs, perfMs: n.timeMs, quantMs: 1 }, true));
  s.finish('end', chart.totalDurationMs, 0);
  return out[0];
}

const item = (title: string, record: Partial<ChartRecord> = {}, rest: Partial<SelectItem> = {}): SelectItem => ({
  md5: title, title, level: '1', favorite: false, radar: null, record: { ...NO_RECORD, ...record }, ...rest,
});
const names = (items: readonly SelectItem[]) => items.map((i) => i.title).join('');

describe('選曲のフォルダ', () => {
  const items = [
    item('a'),
    item('b', { lamp: 'FAILED', playCount: 2, lastPlayedAt: NOW - DAY, lampAt: NOW - 40 * DAY, scoreRate: 0.5, bp: 90 }),
    item('c', { lamp: 'HARD', playCount: 9, lastPlayedAt: NOW - 8 * DAY, lampAt: NOW - 8 * DAY, scoreRate: 0.9, bp: 10 }, { favorite: true }),
  ];
  it('ランプ・日付・お気に入りで分ける。「未満」には未プレイも入る', () => {
    const of = (id: string) => names(inFolder(items, id, NOW));
    expect([of('all'), of('favorite'), of('recent'), of('lamp-up'), of('noplay')]).toEqual(['abc', 'c', 'b', 'c', 'a']);
    expect([of('under:EASY'), of('under:HARD'), of('under:EX-HARD'), of('lamp:FAILED'), of('dj:AAA')]).toEqual(['ab', 'ab', 'abc', 'b', 'c']);
    expect(new Set(FOLDERS.map((f) => f.id)).size).toBe(FOLDERS.length);
  });
  it('特徴のフォルダは、その要素が多い上位2割だけになる', () => {
    const radar = (scratch: number) => ({ radar: Object.fromEntries(['NOTES', 'PEAK', 'SCRATCH'].map((k) => [k, scratch])) as never });
    const many = Array.from({ length: 10 }, (_, i) => item(String(i), {}, radar(i)));
    expect(names(inFolder([...many, item('x')], 'trait:SCRATCH', NOW))).toBe('89');
    expect(inFolder([item('x')], 'trait:SCRATCH', NOW)).toEqual([]);
  });
  it('並べ替えは、記録のない譜面を後ろに置く', () => {
    expect([sortItems(items, 'lamp'), sortItems(items, 'bp'), sortItems(items, 'recent'), sortItems(items, 'title')].map(names)).toEqual(['cba', 'cba', 'bca', 'abc']);
  });
  it('内訳の合計は、一覧の数と同じになる', () => {
    for (const by of ['lamp', 'dj'] as const) expect(distribution(items, by).reduce((s, x) => s + x.count, 0)).toBe(3);
  });
  it('アシスト扱いのプレイはランプを ASSIST までにし、スコアに数えない', () => {
    const base = { source: { kind: 'bms', md5: 'm', title: '', artist: '', level: '' }, startedAt: new Date(NOW).toISOString(), placement: 'regular', initialRate: 1, controls: [], entry: { clearLamp: 'HARD CLEAR' }, digest: { exScore: 90, totalJudgements: 50, counts: { BAD: 1, POOR: 2 } } } as unknown as RunRecord;
    expect(recordsOfRuns([base]).get('m')).toMatchObject({ lamp: 'HARD', scoreRate: 0.9, bp: 3, playCount: 1 });
    expect(recordsOfRuns([{ ...base, placement: 'h-random' }]).get('m')).toMatchObject({ lamp: 'ASSIST', scoreRate: null, bp: null });
    expect(recordsOfRuns([{ ...base, initialRate: 0.8 }]).get('m')).toMatchObject({ lamp: 'ASSIST', scoreRate: null });
  });
});

describe('RANDOM の並びの指定', () => {
  it('指定した並びになる Seed を見つけ、その Seed で遊ぶと本当にその並びになる', () => {
    for (const text of ['1234567', '7654321', '7312645', '2461357']) {
      const order = parseOrder(text)!;
      const seed = seedForOrder(order, CONFIG)!;
      expect(laneOrderOf(CONFIG, 'random', seed)).toEqual(order);
    }
  });
  it('おかしな並びは読まない。鏡・ずらし・色ごとの入れ替えができる', () => {
    expect([parseOrder('1234566'), parseOrder('123456'), parseOrder('12345678')]).toEqual([null, null, null]);
    expect(parseOrder('７３１２６４５')).toEqual([7, 3, 1, 2, 6, 4, 5]);
    const o = [7, 3, 1, 2, 6, 4, 5];
    expect(mirrored(o)).toEqual([5, 4, 6, 2, 1, 3, 7]);
    expect(shifted(shifted(o, 1), -1)).toEqual(o);
    const s = shuffleByColor([1, 2, 3, 4, 5, 6, 7], 5);
    expect(s.map((k) => k % 2)).toEqual([1, 0, 1, 0, 1, 0, 1]);
    expect([...s].sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});

describe('ほかのゲージでの結果', () => {
  it('遊んだゲージの結果は記録と一致し、ほかのゲージはそのゲージで遊んだときと同じになる', () => {
    const [normal, hard] = [play('normal', 4), play('hard', 4)];
    const outcomes = gaugeOutcomes(normal);
    expect(outcomes.map((o) => o.gaugeType)).toEqual(['assist-easy', 'easy', 'normal', 'hard', 'ex-hard']);
    expect(outcomes[2]).toMatchObject({ gauge: normal.record.digest.gauge, lamp: normal.record.entry.clearLamp });
    expect(outcomes[3]).toMatchObject({ gauge: hard.record.digest.gauge, deadAtMs: hard.record.digest.gaugeDeadAtMs, lamp: hard.record.entry.clearLamp });
  });
});
