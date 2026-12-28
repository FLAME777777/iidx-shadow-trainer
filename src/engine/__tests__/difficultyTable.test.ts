import { describe, expect, it } from 'vitest';
import { buildTable, headerUrlOf, loadTable, tableFromFiles } from '../bms/difficultyTable';

const MD5 = 'a'.repeat(32);
const page = '<html><head><META content="./h.json" name="bmstable"></head></html>';
const header = JSON.stringify({ name: '表', symbol: '★', data_url: 'd.json', level_order: ['1', '2', '10', 'X'] });
const data = JSON.stringify([
  { level: 10, title: 'c', md5: MD5.toUpperCase(), url: 'javascript:alert(1)', url_diff: 'https://example.com/x' },
  { level: '1', title: 'a', artist: 'b' },
  { level: '2.5', title: 'd' },
  { title: '段なし' },
]);
const site = (files: Record<string, string>) => async (url: string) => {
  if (!(url in files)) throw new Error('HTTP 404');
  return files[url];
};

describe('難易度表の読み込み', () => {
  it('ページからヘッダ、譜面一覧へとたどる', async () => {
    const table = await loadTable(
      'https://example.com/t/index.html',
      site({ 'https://example.com/t/index.html': page, 'https://example.com/t/h.json': `\uFEFF${header}`, 'https://example.com/t/d.json': data }),
      1
    );
    expect(table).toMatchObject({ source: 'https://example.com/t/index.html', name: '表', symbol: '★', fetchedAt: 1 });
    expect(table.levels).toEqual(['1', '10', '2.5']);
    expect(table.entries).toHaveLength(3);
  });

  it('ヘッダの URL を直接渡しても読める', async () => {
    const table = await loadTable('https://example.com/h.json', site({ 'https://example.com/h.json': header, 'https://example.com/d.json': data }));
    expect(table.entries).toHaveLength(3);
  });

  it('譜面一覧が複数に分かれた表も読める', async () => {
    const split = JSON.stringify({ name: '表', symbol: '★', data_url: ['d.json', 'e.json'] });
    const files = { 'https://example.com/h.json': split, 'https://example.com/d.json': data, 'https://example.com/e.json': '[{"level":"5","title":"e"}]' };
    expect((await loadTable('https://example.com/h.json', site(files))).entries).toHaveLength(4);
  });

  it('ハッシュは小文字にそろえ、http(s) でないリンクは捨てる', () => {
    const [entry] = buildTable('x', JSON.parse(header), JSON.parse(data), 0).entries;
    expect(entry).toMatchObject({ level: '10', md5: MD5, url: '', urlDiff: 'https://example.com/x' });
  });

  it('読めないときは、理由を日本語で伝える', async () => {
    await expect(loadTable('ftp://x', site({}))).rejects.toThrow('http または https');
    await expect(loadTable('https://example.com/', site({}))).rejects.toThrow('HTTP 404');
    await expect(loadTable('https://example.com/', site({ 'https://example.com/': '<html></html>' }))).rejects.toThrow('bmstable');
    await expect(loadTable('https://example.com/', () => Promise.reject(new TypeError('Failed to fetch')))).rejects.toThrow('許可していません');
  });

  it('保存しておいた JSON からも作れる', () => {
    const files = [{ name: 'score.json', text: data }, { name: 'header.json', text: header }];
    expect(tableFromFiles(files, 0)).toMatchObject({ source: 'file:score.json', name: '表' });
    expect(tableFromFiles(files.slice(0, 1), 0).name).toBe('score');
    expect(() => tableFromFiles(files.slice(1), 0)).toThrow('譜面一覧');
  });

  it('meta の書き方の違いを受け入れる', () => {
    for (const meta of ['<meta name="bmstable" content="h.json" />', "<meta name='bmstable' content='h.json'>", '<meta name=bmstable content=h.json>']) {
      expect(headerUrlOf(meta, 'https://example.com/a/')).toBe('https://example.com/a/h.json');
    }
    expect(headerUrlOf('<meta name="bmstable-alt" content="h.json">', 'https://example.com/')).toBeNull();
  });

  it('記号付きの段を数の順に並べる', () => {
    const rows = ['dl10', 'subdl1', '保留', 'dl2', 'dl-1'].map((level) => ({ level, title: level }));
    expect(buildTable('x', {}, rows, 0).levels).toEqual(['dl-1', 'dl2', 'dl10', 'subdl1', '保留']);
  });

  it('一覧のかわりに HTML が返ってきたら、公開元の不具合だと伝える', async () => {
    const files = { 'https://example.com/h.json': header, 'https://example.com/d.json': '<!DOCTYPE html><title>エラー</title>' };
    await expect(loadTable('https://example.com/h.json', site(files))).rejects.toThrow('エラーのページ');
  });
});
