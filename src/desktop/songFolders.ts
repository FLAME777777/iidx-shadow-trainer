import { setFolderSongs } from '../bmsSongs';
import { readBmsSong } from '../engine/bms/bmsFile';
import type { BmsSong } from '../engine/bms/bmsFile';
import { STORAGE_NAMESPACE } from '../engine/identity';
import { openDatabase } from '../platform/database';
import { bytesOf } from '../platform/files';
import type { ReadableFile, SongFile, SongFolder, SongFolders } from '../platform/files';

export interface Found {
  /** 登録したフォルダから見た場所。区切りは / */
  path: string;
  size: number;
  modifiedMs: number;
}

/** フォルダを実際に読む側 */
export interface FolderHost {
  folders: () => Promise<{ id: number; path: string }[]>;
  /** 選ぶ窓を出す。やめたら null */
  pick: () => Promise<{ id: number; path: string } | null>;
  forget: (id: number) => Promise<void>;
  /** 譜面だけの一覧。フォルダがなければ null */
  scan: (id: number) => Promise<Found[] | null>;
  /** 1つの場所にあるファイルの名前 */
  names: (id: number, folder: string) => Promise<string[]>;
  url: (id: number, path: string) => string;
}

/** 前に読んだ譜面。大きさと更新日時が同じなら、読み直さない */
interface Known extends Found {
  /** 読めなかった譜面は null */
  song: Omit<BmsSong, 'file'> | null;
  /** 難しさの解析まで終えたか。途中で閉じたら、次に続きをする */
  analyzed?: boolean;
}

const READING = 32;
/** 譜面の中身の行が1つもないものは、譜面ではない */
const HAS_NOTES = /^\s*#\d{3}[0-9A-Z]{2}:/im;

const openCache = () => openDatabase(`${STORAGE_NAMESPACE}-song-folders-v1`, 1, (db) => void db.createObjectStore('folders'), '曲フォルダの控えを開けませんでした');
async function cache<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openCache();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('folders', mode);
      const request = run(tx.objectStore('folders'));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('控えを使えませんでした'));
    });
  } finally {
    db.close();
  }
}

export function createSongFolders(host: FolderHost, analyze: (files: ReadableFile[]) => Promise<void>): SongFolders & { start: () => Promise<void> } {
  let list: readonly SongFolder[] = [];
  const songs = new Map<number, BmsSong[]>();
  const listeners = new Set<() => void>();
  const publish = (next: readonly SongFolder[]) => {
    list = next;
    setFolderSongs(new Map([...songs.values()].flat().map((s) => [s.md5, s])));
    for (const l of listeners) l();
  };
  const patch = (id: number, change: Partial<SongFolder>) => publish(list.map((f) => (f.id === id ? { ...f, ...change } : f)));

  const fileOf = (id: number, path: string): SongFile => ({
    name: path.slice(path.lastIndexOf('/') + 1),
    path: `${id}/${path}`,
    arrayBuffer: () => bytesOf({ name: path, url: host.url(id, path) }),
    url: host.url(id, path),
    list: async (folder) => {
      const inside = folder.slice(folder.indexOf('/') + 1);
      const at = folder.includes('/') ? `${inside}/` : '';
      return (await host.names(id, at)).map((name) => fileOf(id, at + name));
    },
  });

  const readOne = async (id: number, found: Found): Promise<Known> => {
    try {
      const file = fileOf(id, found.path);
      const bytes = await file.arrayBuffer();
      if (!HAS_NOTES.test(new TextDecoder('latin1').decode(bytes))) return { ...found, song: null };
      const { md5, title, artist, level } = await readBmsSong({ ...file, arrayBuffer: async () => bytes });
      return { ...found, song: { md5, title, artist, level } };
    } catch {
      return { ...found, song: null };
    }
  };

  /** 同じフォルダを続けて読み直しても、後から始めた方だけが残る */
  const runs = new Map<number, number>();
  const read = async ({ id, path }: { id: number; path: string }): Promise<void> => {
    const run = (runs.get(id) ?? 0) + 1;
    runs.set(id, run);
    const stale = () => runs.get(id) !== run;
    patch(id, { state: 'reading' });
    const found = await host.scan(id).catch(() => null);
    if (stale()) return;
    if (!found) {
      songs.delete(id);
      return patch(id, { state: 'missing', charts: 0, broken: 0 });
    }
    const before = new Map(((await cache<Known[] | undefined>('readonly', (s) => s.get(path)).catch(() => undefined)) ?? []).map((k) => [k.path, k]));
    const now: Known[] = [];
    const changed: Found[] = [];
    for (const f of found) {
      const old = before.get(f.path);
      if (old && old.size === f.size && old.modifiedMs === f.modifiedMs) now.push(old);
      else changed.push(f);
    }
    const show = (state: SongFolder['state']) => {
      const good = now.flatMap(({ path: at, song }) => (song ? [{ ...song, file: fileOf(id, at) }] : []));
      songs.set(id, good);
      patch(id, { state, charts: good.length, broken: now.length - good.length });
    };
    show(changed.length > 0 ? 'reading' : 'ready');
    let next = 0;
    await Promise.all(
      Array.from({ length: READING }, async () => {
        while (next < changed.length && !stale()) now.push(await readOne(id, changed[next++]));
      })
    );
    if (stale()) return;
    show('ready');
    const keep = () => cache('readwrite', (s) => s.put(now, path)).catch(() => undefined);
    if (changed.length > 0 || before.size !== now.length) await keep();
    const left = now.filter((k) => k.song && !k.analyzed);
    if (left.length === 0) return;
    await analyze(left.map((k) => ({ name: k.path.slice(k.path.lastIndexOf('/') + 1), url: host.url(id, k.path) })));
    if (stale()) return;
    for (const k of left) k.analyzed = true;
    await keep();
  };

  return {
    list: () => list,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    start: async () => {
      const known = await host.folders();
      publish(known.map((f) => ({ ...f, state: 'reading', charts: 0, broken: 0 })));
      await Promise.all(known.map(read));
    },
    add: async () => {
      const added = await host.pick();
      if (!added) return;
      if (!list.some((f) => f.id === added.id)) publish([...list, { ...added, state: 'reading', charts: 0, broken: 0 }]);
      await read(added);
    },
    remove: async (id) => {
      const gone = list.find((f) => f.id === id);
      runs.set(id, (runs.get(id) ?? 0) + 1);
      await host.forget(id);
      songs.delete(id);
      publish(list.filter((f) => f.id !== id));
      if (gone) await cache('readwrite', (s) => s.delete(gone.path)).catch(() => undefined);
    },
    reload: async () => void (await Promise.all(list.map(read))),
  };
}
