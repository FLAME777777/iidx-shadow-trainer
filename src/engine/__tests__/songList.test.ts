import { describe, expect, it } from 'vitest';
import { bmsTypical } from '../ability/difficulty';
import { RULERS } from '../ability/domains';
import { clearProbability, fitAbility } from '../ability/model';
import { ORIGINS } from '../ability/observations';
import type { Observation } from '../ability/observations';
import type { BmsRadarValues } from '../bms/bmsRadar';
import type { ChartRecord } from '../bms/selectList';
import { buildIidxProfile } from '../iidx/iidxProfile';
import type { IidxRadar } from '../iidx/radarCsv';
import type { IidxSnapshot } from '../iidx/scoreCsv';
import type { RunRecord } from '../runTypes';
import { buildCatalog, gapOf, songTitle, strengthFor } from '../song/catalog';
import type { CatalogChart } from '../song/catalog';
import { NO_FILTERS, filterCharts, foldersOf, levelsOf, sortCharts, withAppRecords } from '../song/songList';

const NOW = Date.UTC(2026, 11, 28);
const chart = (over: Partial<CatalogChart> & { id: string }): CatalogChart => ({
  ids: { song: over.id, chart: over.id, analysis: null }, md5: over.id, title: over.id, artist: '', aliases: [], kind: null, level: '★1', difficulty: 12.3, radar: null, tags: [],
  noteCount: null, density: null, peak: null, bpm: null, sofran: null, lamp: 'NO PLAY', playCount: 0, lastPlayedAt: null, next: null, fit: null, ...over,
});
const FLAT: BmsRadarValues = { NOTES: 0, PEAK: 0, CHORD: 0, gachi: 0, jack: 0, axis: 0, delay: 0, SCRATCH: 0, SOFRAN: 0, CHARGE: 0 };

/** 地力は 10 前後で、皿の濃い譜面だけ落とす人 */
const observations: Observation[] = Array.from({ length: 240 }, (_, i) => {
  const difficulty = 8 + (i % 9) * 0.5;
  const scratch = i % 2 === 0 ? 1.5 : 0;
  return { chart: `c${i}`, lamp: 'CLEAR', cleared: difficulty + scratch < 10.2, strength: 1, playedAt: NOW, origin: ORIGINS[0], difficulty, difficultySd: 0.3, traits: { ...FLAT, SCRATCH: scratch } };
});
const ability = fitAbility(observations, { now: NOW });
const features = (difficulty: number, traits: Partial<BmsRadarValues> = {}) => ({ difficulty, difficultySd: 0.3, levelLabel: null, traits: { ...FLAT, ...traits } });

describe('ボトルネック', () => {
  const level = ability.lamps.CLEAR.overall.value;
  it('力の足りている譜面では出さず、難しすぎる譜面では総合の地力を出す', () => {
    expect(gapOf('bms', ability, features(6)).bottleneck).toBeNull();
    expect(gapOf('bms', ability, features(13)).bottleneck).toMatchObject({ part: 'overall' });
  });
  it('届く難しさで苦手の濃い譜面では、その傾向を原因に挙げる', () => {
    expect(gapOf('bms', ability, features(level, { SCRATCH: 2 })).bottleneck).toMatchObject({ part: 'SCRATCH' });
    expect(gapOf('bms', ability, features(level, { CHORD: 2 })).drag).toBeNull();
  });
  it('苦手が濃くても、易しい譜面なら足りないとは言わない', () => {
    expect(gapOf('bms', ability, features(6, { SCRATCH: 1 }))).toMatchObject({ bottleneck: null, drag: { axis: 'SCRATCH' } });
  });
  it('不足が 0 になる境目は、見込みが半分になる所と一致する', () => {
    const at = features(level + 0.5, { SCRATCH: 1 });
    expect(gapOf('bms', ability, at).bottleneck).not.toBeNull();
    expect(clearProbability(ability, 'CLEAR', at)).toBeLessThan(0.5);
  });
  it('CLEAR の見込みから、最初の難しさを決める', () => {
    expect([0.1, 0.5, 0.95].map(strengthFor)).toEqual(['gentle', 'same', 'hard']);
  });
  it('ふつうは出てこない傾向には、比べる基準を作らない', () => {
    expect(bmsTypical('SOFRAN', 10)).toBeNull();
    expect(bmsTypical('NOTES', 12)!).toBeGreaterThan(bmsTypical('NOTES', 8)!);
    expect(RULERS.iidx.typical('gachi', 12)).toBeNull();
    expect(RULERS.iidx.typical('NOTES', 14)!).toBeGreaterThan(100);
  });
});

describe('IIDX の一覧', () => {
  const radar = { NOTES: 120, PEAK: 110, SCRATCH: 40, SOFRAN: 0, CHARGE: 0, CHORD: 90 };
  const row = (title: string, difficulty: IidxRadar['difficulty']): IidxRadar => ({ id: `${title}|${difficulty}`, title, difficulty, level: 12, notes: 1500, radar, bpm: { min: 150, max: 150 } });
  const score = (title: string, difficulty: 'ANOTHER' | 'HYPER') => ({ title, artist: 'a', difficulty, level: 12, lamp: 'CLEAR' as const, exScore: null, miss: null, playedAt: null });
  const snapshot: IidxSnapshot = { id: 's', work: 'w', takenAt: NOW, scores: [score('曲い', 'ANOTHER'), score('曲い', 'HYPER')] };
  const { charts, capacity } = buildCatalog(buildIidxProfile({ snapshots: [snapshot], radars: [row('曲い', 'ANOTHER'), row('曲ろ', 'LEGGENDARIA')], now: NOW }));
  const byTitle = (t: string) => charts.filter((c) => c.title === t);

  it('A と L だけを、曲と譜面の ID を分けて並べ、重ねて出さない', () => {
    expect(byTitle('曲い')).toHaveLength(1);
    expect(byTitle('曲い')[0]).toMatchObject({ kind: 'A', lamp: 'CLEAR', ids: { song: 'iidx:曲い', chart: 'iidx:曲い:ANOTHER' } });
    expect(byTitle('曲ろ')[0]).toMatchObject({ kind: 'L', sofran: false, noteCount: 1500, bpm: { min: 150, max: 150 } });
    expect(byTitle('曲ろ')[0].ids.analysis).toMatch(/@radar$/);
  });
  it('曲メモのある曲は、記録がなくても出て、通称で探せる', () => {
    const [mei] = filterCharts(charts, { ...NO_FILTERS, query: 'めい' });
    expect(mei).toMatchObject({ title: '冥', ids: { chart: 'iidx:mei:ANOTHER' }, sofran: true });
  });
  it('記録が足りなければ、力に関わる表示を何も出さない', () => {
    expect(capacity).toBeNull();
    expect(charts.every((c) => c.fit === null && c.next === null)).toBe(true);
  });
});

describe('絞り込み・並べ替え・フォルダ', () => {
  const list = [
    chart({ id: 'a', title: 'Ｂｅｔａ！', artist: 'Föö', level: '★2', difficulty: 12.6, density: 9, tags: ['SCRATCH'] }),
    chart({ id: 'b', title: 'Alpha', level: '★1', density: 12, lamp: 'HARD', lastPlayedAt: NOW - 86_400_000, next: { lamp: 'EX-HARD', chance: 0.6 } }),
    chart({ id: 'c', title: 'Gamma', level: '≒★1.4', difficulty: 12.42 }),
  ];
  const ids = (l: readonly CatalogChart[]) => l.map((c) => c.md5).join('');
  it('全角・半角・記号・アクセントの違いを気にせずに探す', () => {
    expect(ids(filterCharts(list, { ...NO_FILTERS, query: 'beta foo' }))).toBe('a');
    expect(ids(filterCharts(list, { ...NO_FILTERS, tag: 'SCRATCH' }))).toBe('a');
    expect(ids(filterCharts(list, { ...NO_FILTERS, level: '★1' }))).toBe('b');
    expect(filterCharts(list, NO_FILTERS)).toHaveLength(3);
  });
  it('値の分からない譜面は、どちら向きに並べても後ろに置く', () => {
    expect(ids(sortCharts(list, { column: 'density', descending: true }))).toBe('bac');
    expect(ids(sortCharts(list, { column: 'density', descending: false }))).toBe('abc');
  });
  it('自動のフォルダと、易しい順のレベルのフォルダを作る', () => {
    expect(levelsOf(list)).toEqual(['★1', '★2']);
    expect(foldersOf(list, NOW).map((f) => [f.id, f.charts.length])).toEqual([['aim', 1], ['recent', 1], ['level:★1', 1], ['level:★2', 1], ['loose', 1]]);
  });
  it('難所ドリルは最後に練習した日にだけ数え、ランプは高いほうを残す', () => {
    const run = { startedAt: new Date(NOW).toISOString(), source: { kind: 'bms', md5: 'x', practiceOf: 'a', title: '', artist: '', level: '' } } as unknown as RunRecord;
    const own: ChartRecord = { lamp: 'CLEAR', lampAt: 1, scoreRate: null, bp: null, playCount: 2, lastPlayedAt: 1 };
    const [a, b, c] = withAppRecords(list, new Map([['b', own], ['c', own]]), [run]);
    expect(a).toMatchObject({ lamp: 'NO PLAY', playCount: 0, lastPlayedAt: NOW });
    expect(b.lamp).toBe('HARD');
    expect(c).toMatchObject({ lamp: 'CLEAR', playCount: 2 });
  });
  it('曲名から、譜面の名前を外す', () => {
    expect(['曲 [ANOTHER]', '曲(HYPER)', '[曲]', '曲'].map(songTitle)).toEqual(['曲', '曲', '[曲]', '曲']);
  });
});
