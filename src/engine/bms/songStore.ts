import { openDatabase } from '../../platform/database';
import { STORAGE_NAMESPACE } from '../identity';

/**
 * アプリの中に置く曲。曲フォルダとは別で、元のファイルには触れない。
 * arena … 対戦相手から受け取った曲（SHARE-002）。link … 配布元から自分で読み込んだ曲（LINK-003）
 */
export interface StoredChart {
  md5: string;
  title: string;
  artist: string;
  level: string;
  path: string;
  /** 表に md5 がなく、sha256 だけのときに照らす */
  sha256?: string;
}
export interface StoredSong {
  id: string;
  origin: 'arena' | 'link';
  charts: StoredChart[];
  bytes: number;
  addedAt: number;
  usedAt: number;
  /** 読み込んだ所 */
  from: string | null;
  /** 難易度表に書かれた、この曲の場所。同じ曲の別の譜面を選んだときに、取り直さないため */
  sources?: string[];
}
export interface StoredFile {
  path: string;
  bytes: Uint8Array<ArrayBuffer>;
}

/** 受け取った曲を置いておく大きさ。超えたら、使っていない曲から消す */
export const MAX_ARENA_BYTES = 2 * 1024 * 1024 * 1024;

const open = () =>
  openDatabase(`${STORAGE_NAMESPACE}-songs-v1`, 1, (db) => {
    db.createObjectStore('songs', { keyPath: 'id' });
    // 一覧を出すたびに中身まで読まないよう、分けて置く
    db.createObjectStore('files');
  }, '曲の保存領域を開けませんでした');

async function run<T>(mode: IDBTransactionMode, task: (songs: IDBObjectStore, files: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(['songs', 'files'], mode);
      const request = task(tx.objectStore('songs'), tx.objectStore('files'));
      tx.oncomplete = () => resolve(request?.result as T);
      tx.onabort = () => reject(tx.error ?? new Error('曲を保存できませんでした。端末の空きを確かめてください'));
    });
  } finally {
    db.close();
  }
}

export const listStored = (): Promise<StoredSong[]> => run('readonly', (songs) => songs.getAll() as IDBRequest<StoredSong[]>);
export const readStored = (id: string): Promise<StoredFile[] | undefined> => run('readonly', (_, files) => files.get(id) as IDBRequest<StoredFile[] | undefined>);
export const removeStored = (ids: readonly string[]): Promise<void> => run<void>('readwrite', (songs, files) => {
  for (const id of ids) {
    songs.delete(id);
    files.delete(id);
  }
});
export const putStored = (song: StoredSong, list: readonly StoredFile[]): Promise<void> => run<void>('readwrite', (songs, files) => {
  songs.put(song);
  files.put(list, song.id);
});
export const touchStored = (song: StoredSong): Promise<void> => run<void>('readwrite', (songs) => void songs.put(song));

/** 上限を超えた分の、消す曲。最後に使ったのが古い順。keep は残す */
export function overflow(songs: readonly StoredSong[], keep: string, max = MAX_ARENA_BYTES): string[] {
  const arena = songs.filter((s) => s.origin === 'arena').sort((a, b) => b.usedAt - a.usedAt || a.id.localeCompare(b.id));
  let total = 0;
  const out: string[] = [];
  for (const s of [...arena.filter((s) => s.id === keep), ...arena.filter((s) => s.id !== keep)]) {
    total += s.bytes;
    if (total > max && s.id !== keep) out.push(s.id);
  }
  return out;
}
