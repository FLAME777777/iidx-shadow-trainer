import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bmsSongs, loadBmsSound } from '../../bmsSongs';
import { createSongFolders } from '../songFolders';
import { mediaOf, watchMedia } from '../../songMedia';
import { holdMovies, setMovies } from '../../platform/movies';
import type { FolderHost, Found } from '../songFolders';

const chart = (title: string, sound = 'a.wav') => `#TITLE ${title}\r\n#WAV01 ${sound}\r\n#00111:01\r\n#00118:01\r\n`;
/** 登録したフォルダと、その中のファイル。null は、フォルダごと見えない */
let disk: Map<number, Map<string, { text: string; modifiedMs: number }> | null>;
let known: { id: number; path: string }[];
let reads: string[];
let analyzed: string[][];
let finishAnalysis: boolean;

const host: FolderHost = {
  folders: async () => [...known],
  pick: async () => {
    const next = { id: 2, path: 'E:/追加' };
    known.push(next);
    return next;
  },
  forget: async (id) => void (known = known.filter((k) => k.id !== id)),
  scan: async (id) => {
    const files = disk.get(id);
    return files ? [...files].filter(([path]) => /\.bm[sel]$/.test(path)).map(([path, f]): Found => ({ path, size: f.text.length, modifiedMs: f.modifiedMs })) : null;
  },
  names: async (id, folder) => [...(disk.get(id)?.keys() ?? [])].flatMap((p) => (p.toLowerCase().startsWith(folder) && !p.slice(folder.length).includes('/') ? [p.slice(folder.length)] : [])),
  url: (id, path) => `${id}/${path}`,
};
const boot = async () => {
  bmsSongs.set(new Map());
  reads = [];
  analyzed = [];
  const folders = createSongFolders(host, (files) => {
    analyzed.push(files.map((f) => f.name));
    return finishAnalysis ? Promise.resolve() : new Promise(() => undefined);
  });
  const started = folders.start();
  await (finishAnalysis ? started : new Promise((r) => setTimeout(r, 50)));
  return folders;
};
const titles = () => [...bmsSongs.get().values()].map((s) => s.title).sort();
const files = () => disk.get(1)!;

beforeEach(() => {
  indexedDB = new IDBFactory();
  finishAnalysis = true;
  known = [{ id: 1, path: 'D:/曲' }];
  disk = new Map([[1, new Map([['a/a.bms', { text: chart('A'), modifiedMs: 1 }], ['a/b.bme', { text: chart('B'), modifiedMs: 1 }], ['a/A.WAV', { text: 'x', modifiedMs: 1 }]])]]);
  vi.stubGlobal('fetch', async (url: string) => {
    reads.push(url);
    const file = disk.get(Number(url[0]))?.get(url.slice(2));
    return file ? new Response(file.text) : new Response(null, { status: 404 });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('覚えている曲フォルダ', () => {
  it('次に開いたときは、変わったファイルだけを読む', async () => {
    await boot();
    expect(titles()).toEqual(['A', 'B']);
    expect(analyzed).toEqual([['a.bms', 'b.bme']]);
    await boot();
    expect([titles(), reads, analyzed]).toEqual([['A', 'B'], [], []]);
    files().set('a/a.bms', { text: chart('A2'), modifiedMs: 2 });
    files().set('c.bml', { text: chart('C'), modifiedMs: 1 });
    await boot();
    expect(titles()).toEqual(['A2', 'B', 'C']);
    expect(reads.sort()).toEqual(['1/a/a.bms', '1/c.bml']);
  });

  it('消したファイルは一覧から消え、動かしたファイルは残る', async () => {
    await boot();
    files().delete('a/a.bms');
    files().set('z/b.bme', files().get('a/b.bme')!);
    files().delete('a/b.bme');
    const folders = await boot();
    expect(titles()).toEqual(['B']);
    expect(folders.list()[0]).toMatchObject({ state: 'ready', charts: 1, broken: 0 });
    expect([...bmsSongs.get().values()][0].file.path).toBe('1/z/b.bme');
  });

  it('フォルダが見えなくなっても登録は残り、戻せば読み直さずに戻る', async () => {
    await boot();
    const kept = disk.get(1)!;
    disk.set(1, null);
    const folders = await boot();
    expect(folders.list()).toEqual([{ id: 1, path: 'D:/曲', state: 'missing', charts: 0, broken: 0 }]);
    expect(titles()).toEqual([]);
    disk.set(1, kept);
    await folders.reload();
    expect([titles(), reads]).toEqual([['A', 'B'], []]);
  });

  it('壊れた譜面は飛ばして数え、毎回は読み直さない', async () => {
    files().set('x.bms', { text: '\u0000\u0001 壊れている', modifiedMs: 1 });
    expect((await boot()).list()[0]).toMatchObject({ charts: 2, broken: 1 });
    expect((await boot()).list()[0]).toMatchObject({ charts: 2, broken: 1 });
    expect(reads).toEqual([]);
  });

  it('足す・外すは、ほかのフォルダに影響しない', async () => {
    const folders = await boot();
    disk.set(2, new Map([['d.bms', { text: chart('D'), modifiedMs: 1 }]]));
    await folders.add();
    expect([titles(), folders.list().length]).toEqual([['A', 'B', 'D'], 2]);
    await folders.remove(1);
    expect([titles(), known.map((k) => k.id)]).toEqual([['D'], [2]]);
  });

  it('解析の途中で閉じたら、次に続きをする', async () => {
    finishAnalysis = false;
    await boot();
    finishAnalysis = true;
    await boot();
    expect([reads, analyzed]).toEqual([[], [['a.bms', 'b.bme']]]);
  });

  it('音は、選んだ譜面のフォルダから探す', async () => {
    await boot();
    const song = [...bmsSongs.get().values()].find((s) => s.title === 'A')!;
    const got = await loadBmsSound(song.md5, { decode: async (b) => ({ duration: b.byteLength, length: 1, numberOfChannels: 1 }) }, () => false, () => undefined);
    expect(got?.sound?.buffers.size).toBe(1);
  });

  it('変換の済んでいない映像があれば、次に開いたときに読み直す（MED-005）', async () => {
    const body = `${chart('M')}#BMP01 bga.mpg\n#00104:01\n`;
    disk.set(1, new Map([['M/m.bms', { text: body, modifiedMs: 1 }], ['M/bga.mpg', { text: 'old', modifiedMs: 1 }]]));
    const folders = await boot();
    setMovies({ set: async () => undefined, convert: async (b) => b, state: async () => ({ left: 0, bytes: 0, done: 0 }) });
    try {
      const [md5] = [...bmsSongs.get().keys()];
      const seen = async () => [...(await mediaOf(md5))!.files.values()].map((f) => f.name);
      expect(await seen()).toEqual([]);
      disk.get(1)!.set('M/bga.mp4', { text: 'new', modifiedMs: 1 });
      expect(await seen()).toEqual(['bga.mp4']);
    } finally {
      setMovies(null);
    }
    expect(folders.list()).toHaveLength(1);
  });

  it('開いている間に変換が済めば、もう一度知らせる。ほかの曲が済んだだけでは、知らせない（MED-005）', async () => {
    const body = `${chart('N')}#BMP01 bga.mpg\n#00104:01\n`;
    disk.set(1, new Map([['M/m.bms', { text: body, modifiedMs: 1 }], ['M/bga.mpg', { text: 'old', modifiedMs: 1 }]]));
    await boot();
    let done = 0;
    setMovies({ set: async () => undefined, convert: async (b) => b, state: async () => ({ left: 0, bytes: 0, done }) });
    const told: string[][] = [];
    const stop = watchMedia([...bmsSongs.get().keys()][0], (m) => told.push([...m!.files.values()].map((f) => f.name)));
    try {
      await vi.waitFor(() => expect(told).toEqual([[]]));
      done = 1;
      await new Promise((r) => setTimeout(r, 700));
      expect(told).toEqual([[]]);
      disk.get(1)!.set('M/bga.mp4', { text: 'new', modifiedMs: 1 });
      done = 2;
      await vi.waitFor(() => expect(told).toEqual([[], ['bga.mp4']]), 2000);
    } finally {
      stop();
      setMovies(null);
    }
  });

  it('流れている場所が1つでもあれば、変換を止める。同じことは2度伝えない（MED-005）', () => {
    const set = vi.fn(async () => undefined);
    setMovies({ set, convert: async (b) => b, state: async () => ({ left: 0, bytes: 0, done: 0 }) });
    try {
      for (const phase of ['starting', 'starting', 'playing'] as const) holdMovies('play', phase);
      holdMovies('replay', 'playing');
      holdMovies('play', 'free');
      holdMovies('replay', 'free');
      expect((set.mock.calls as unknown as [{ phase: string }][]).map(([s]) => s.phase)).toEqual(['free', 'starting', 'playing', 'free']);
    } finally {
      setMovies(null);
    }
  });
});
