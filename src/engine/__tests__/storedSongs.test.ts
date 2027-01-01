import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bmsSongs, loadOwnChart, packOwnSong, setFolderSongs, songOf } from '../../bmsSongs';
import { setLinks } from '../../platform/links';
import type { LinkHost } from '../../platform/links';
import { setStore } from '../../platform/storage';
import { dropReceived, keepReceived, loadStoredSongs, openLink, removeSongs, setKeepsArenaSongs, storedSongs } from '../../storedSongs';
import { CHART_PATH } from '../arena/songParts';
import { md5 } from '../bms/md5';
import type { ChartSource } from '../types';

vi.mock('../bms/library', () => ({ requestLibrary: () => Promise.resolve() }));

const text = (s: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(s);
const chart = (title: string) => text(`#TITLE ${title}\n#ARTIST X\n#PLAYLEVEL 5\n#BPM 150\n#WAV01 k.wav\n#00111:01000100\n#00118:00010001\n`);
const sourceOf = (bytes: Uint8Array<ArrayBuffer>, title: string): ChartSource & { kind: 'bms' } => ({ kind: 'bms', md5: md5(bytes), title, artist: 'X', level: '5' }) as never;
const partsOf = (bytes: Uint8Array<ArrayBuffer>) => [{ path: CHART_PATH, bytes }, { path: 'a/b/c/d/k.ogg', bytes: text('oto') }];
const noop = () => {};
const yes = () => Promise.resolve(true);

describe('アプリの中に置く曲', () => {
  beforeEach(async () => {
    const kept = new Map<string, string>();
    setStore({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v), removeItem: (k) => void kept.delete(k) });
    await removeSongs(storedSongs.get().map((s) => s.id));
    setKeepsArenaSongs(true);
    setFolderSongs(new Map());
  });

  it('対戦で受け取った曲は、開き直しても遊べるが、選曲の一覧に出ず、ほかの人へも渡せない', async () => {
    const a = chart('A');
    await keepReceived(sourceOf(a, 'A'), partsOf(a));
    dropReceived();
    storedSongs.set([]);
    await loadStoredSongs();
    expect((await loadOwnChart({ md5: md5(a) }))?.notes).toHaveLength(4);
    const { file } = songOf(md5(a))!;
    const folder = file.path.slice(0, file.path.lastIndexOf('/'));
    expect((await file.list!(folder)).map((f) => f.name)).toEqual(['chart.bms', 'k.ogg']);
    expect(bmsSongs.get().size).toBe(0);
    await expect(packOwnSong({ md5: md5(a) })).rejects.toThrow('手元に');
  });

  it('頼んだ譜面と違う中身は、しまわない', async () => {
    await expect(keepReceived(sourceOf(chart('A'), 'A'), partsOf(chart('B')))).rejects.toThrow('違います');
    expect(storedSongs.get()).toEqual([]);
  });

  it('初めは残さない。その部屋にいる間だけ使え、部屋を出るか次の曲で手放す', async () => {
    setStore({ getItem: () => null, setItem: noop, removeItem: noop });
    const [c, d] = [chart('C'), chart('D')];
    await keepReceived(sourceOf(c, 'C'), partsOf(c));
    expect(await loadOwnChart({ md5: md5(c) })).not.toBeNull();
    expect(storedSongs.get()).toEqual([]);
    await keepReceived(sourceOf(d, 'D'), partsOf(d));
    expect(songOf(md5(c))).toBeUndefined();
    expect(songOf(md5(d))).toBeDefined();
    dropReceived();
    expect(songOf(md5(d))).toBeUndefined();
    await loadStoredSongs();
    expect(storedSongs.get()).toEqual([]);
  });

  it('リンクから読み込んだ曲は一覧に出て、アリーナで渡せる。消すと一覧からも消える', async () => {
    const page = text('<html><a href="song.rar">DL</a></html>');
    const host = (files: { path: string; bytes: Uint8Array<ArrayBuffer> }[]): LinkHost => ({
      cancel: noop,
      open: () => Promise.resolve(),
      fetch: (url) => Promise.resolve({ url, type: '', bytes: url.endsWith('.rar') ? text('Rar!') : page }),
      unpack: () => Promise.resolve(files),
    });
    const e = chart('E');
    setLinks(host([{ path: '曲/e.bms', bytes: e }, { path: '曲/k.ogg', bytes: text('oto') }]));
    expect(await openLink('http://example.com/e/', noop, yes)).toMatchObject({ kind: 'page', links: [{ url: 'http://example.com/e/song.rar' }] });
    expect(await openLink('http://example.com/e/song.rar', noop, yes)).toMatchObject({ kind: 'added', silent: false });
    expect([...bmsSongs.get().values()].map((s) => s.title)).toEqual(['E']);
    expect((await packOwnSong({ md5: md5(e) })).map((p) => p.path)).toEqual([CHART_PATH, 'a/b/c/d/k.ogg']);

    // 差分だけを読むと、前に読み込んだ曲の音が合えば、そのまま足りる
    const e2 = chart('E [ANOTHER]');
    setLinks(host([{ path: 'e2.bms', bytes: e2 }]));
    expect(await openLink('http://example.com/e2.rar', noop, yes)).toMatchObject({ kind: 'added', silent: false });
    expect(storedSongs.get().map((s) => s.charts.length)).toEqual([2]);
    expect((await packOwnSong({ md5: md5(e2) })).map((p) => p.path)).toEqual([CHART_PATH, 'a/b/c/d/k.ogg']);

    await removeSongs(storedSongs.get().map((s) => s.id));
    expect(bmsSongs.get().size).toBe(0);
    // 元の曲がなければ、続けて読み込む
    const need = await openLink('http://example.com/e2.rar', noop, yes);
    if (need.kind !== 'need-base') throw new Error(need.kind);
    setLinks(host([{ path: '曲/e.bms', bytes: e }, { path: '曲/k.ogg', bytes: text('oto') }]));
    expect(await openLink('http://example.com/e.rar', noop, yes, need.diff)).toMatchObject({ kind: 'added', charts: [{ title: 'E' }, { title: 'E [ANOTHER]' }] });
    await expect(openLink('https://mega.nz/file/x', noop, yes)).rejects.toThrow('ブラウザで開いて');
    setLinks(null);
  });
});
