import { describe, expect, it } from 'vitest';
import { chartFeatures, levelIndex } from '../ability/difficulty';
import { linkedLabel } from '../ability/tableScale';
import type { DifficultyTable } from '../bms/difficultyTable';
import { TABLE_PRESETS, UNREADABLE_TABLES, resolveTableUrl } from '../bms/tablePresets';
import { needsUpdate, sameContents } from '../bms/tableStore';

const md5 = (n: number) => n.toString(16).padStart(32, '0');
const table = (symbol: string, rows: [level: number, id: number][]): DifficultyTable => ({
  source: `https://example.com/${symbol}`,
  name: symbol,
  symbol,
  levels: [],
  fetchedAt: 0,
  entries: rows.map(([level, id]) => ({ level: String(level), title: '', artist: '', md5: md5(id), sha256: '', url: '', urlDiff: '' })),
});
/** ★ の n 段と sl の n/2 段に、同じ譜面が5つずつ載っている */
const star = table('★', Array.from({ length: 100 }, (_, i) => [Math.floor(i / 5) + 1, i]));
const sl = table('sl', [...Array.from({ length: 100 }, (_, i): [number, number] => [Math.floor((Math.floor(i / 5) + 1) / 2), i]), [5, 900]]);

describe('sl・st の目盛り', () => {
  it('両方の表に載っている譜面から合わせ、sl だけの譜面にも難易度が付く', () => {
    const { index, scales } = levelIndex([star, sl]);
    expect(scales).toHaveLength(1);
    expect(scales[0].step).toBeCloseTo(0.6, 1);
    expect(index.get(md5(900))).toMatchObject({ symbol: 'sl', level: '5' });
    expect(chartFeatures(index.get(md5(900))!, null).difficulty).toBeCloseTo(12 + 0.3 * 10.5, 1);
    // 前からある表の値は変えない
    expect(index.get(md5(0))).toMatchObject({ symbol: '★', level: '1' });
    expect(linkedLabel(scales, 12 + 0.3 * 10.5)).toMatch(/^sl[45]\.\d$/);
  });

  it('記号が段に書いてある統合版からも、単独の表と同じに読む', () => {
    const joined = { ...sl, source: 'https://example.com/slst', symbol: '', entries: sl.entries.map((e) => ({ ...e, level: `sl${e.level}` })) };
    expect(levelIndex([star, joined])).toEqual(levelIndex([star, sl]));
    // 両方あっても、同じ譜面は1回だけ数える
    expect(levelIndex([star, joined, sl]).scales).toEqual(levelIndex([star, sl]).scales);
  });

  it('表がない・重なりが足りないうちは、sl・st を出さない', () => {
    expect(levelIndex([star]).scales).toEqual([]);
    expect(levelIndex([star, table('sl', [[1, 0], [2, 20], [3, 901]])]).scales).toEqual([]);
    expect(linkedLabel([], 14)).toBeNull();
  });
});

describe('難易度表リスト', () => {
  it('読み込み元は https で重複がなく、おすすめに統合版と単独の sl・st を重ねない', () => {
    const urls = TABLE_PRESETS.map((t) => t.url);
    expect(urls.every((u) => u.startsWith('https://'))).toBe(true);
    expect(new Set(urls).size).toBe(urls.length);
    expect(TABLE_PRESETS.filter((t) => t.group === 'slst' && t.recommended)).toHaveLength(1);
  });

  it('表のページの URL は読み込み元に直し、読めない表は理由を伝える', () => {
    const second = TABLE_PRESETS.find((t) => t.symbol === '▽')!.url;
    expect(resolveTableUrl('https://rattoto10.jounin.jp/table.html')).toBe(second);
    expect(resolveTableUrl('http://bmsnormal2.syuriken.jp/index.html')).toBe(second);
    expect(resolveTableUrl('https://darksabun.github.io/table/archive/insane1/')).toBe(TABLE_PRESETS.find((t) => t.symbol === '★')!.url);
    expect(resolveTableUrl('https://lets-go-time-hell.github.io/Delay-joy-table')).toBe(TABLE_PRESETS.find((t) => t.name === 'ディレイjoy')!.url);
    expect(resolveTableUrl(' https://example.com/t ')).toBe('https://example.com/t');
    for (const { page } of UNREADABLE_TABLES) expect(() => resolveTableUrl(page)).toThrow();
    expect(() => resolveTableUrl('https://rattoto10.jounin.jp/index.html')).toThrow('入口');
  });

  it('1日以上たった表だけを更新し、ファイルから入れた表は更新しない', () => {
    const day = 24 * 3_600_000;
    expect(needsUpdate({ source: 'https://a', fetchedAt: 0, courses: [] }, day - 1)).toBe(false);
    expect(needsUpdate({ source: 'https://a', fetchedAt: 0, courses: [] }, day)).toBe(true);
    expect(needsUpdate({ source: 'file:a', fetchedAt: 0, courses: [] }, day * 9)).toBe(false);
    expect(sameContents(star, { ...star, fetchedAt: 5 })).toBe(true);
    expect(sameContents(star, sl)).toBe(false);
  });
});
