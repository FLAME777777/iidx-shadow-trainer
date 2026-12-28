import { describe, expect, it } from 'vitest';
import { chartFeatures, levelIndex } from '../ability/difficulty';
import { linkedLabel } from '../ability/tableScale';
import type { DifficultyTable } from '../bms/difficultyTable';
import { DEFAULT_TABLES, PENDING_TABLES } from '../bms/difficultyTable';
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

  it('表がない・重なりが足りないうちは、sl・st を出さない', () => {
    expect(levelIndex([star]).scales).toEqual([]);
    expect(levelIndex([star, table('sl', [[1, 0], [2, 20], [3, 901]])]).scales).toEqual([]);
    expect(linkedLabel([], 14)).toBeNull();
  });
});

describe('難易度表リスト', () => {
  it('URL を受け取っていない表は、名前だけを出して読みに行かない', () => {
    expect(PENDING_TABLES.map((t) => t.symbol)).toEqual(['sl', 'st']);
    expect(DEFAULT_TABLES.some((t) => ['sl', 'st'].includes(t.symbol))).toBe(false);
  });

  it('1日以上たった表だけを更新し、ファイルから入れた表は更新しない', () => {
    const day = 24 * 3_600_000;
    expect(needsUpdate({ source: 'https://a', fetchedAt: 0 }, day - 1)).toBe(false);
    expect(needsUpdate({ source: 'https://a', fetchedAt: 0 }, day)).toBe(true);
    expect(needsUpdate({ source: 'file:a', fetchedAt: 0 }, day * 9)).toBe(false);
    expect(sameContents(star, { ...star, fetchedAt: 5 })).toBe(true);
    expect(sameContents(star, sl)).toBe(false);
  });
});
