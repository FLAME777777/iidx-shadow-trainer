import { bmsSongs, setExtraSongs } from './bmsSongs';
import { md5 } from './engine/bms/md5';
import type { BmsSong } from './engine/bms/bmsFile';
import { folderOf } from './engine/bms/soundFiles';
import { encodeBms } from './engine/bms/writeBms';
import { STORAGE_NAMESPACE } from './engine/identity';
import { LiveStore } from './liveStore';
import { openDatabase } from './platform/database';

/** 譜面創作モードで作った譜面。音は元の曲のものを使うので、持つのは譜面の文だけ（EDIT-004） */
export interface EditedChart {
  id: string;
  /** 元の曲の、譜面の md5。音はこの曲の隣にある */
  base: string;
  /** 元の曲が難易度表から取った物なら、もう一度取れるように */
  baseTitle: string;
  title: string;
  artist: string;
  level: string;
  text: string;
  updatedAt: number;
}

const open = () => openDatabase(`${STORAGE_NAMESPACE}-edits-v1`, 1, (db) => db.createObjectStore('edits', { keyPath: 'id' }), '作った譜面の保存領域を開けませんでした');
async function run<T>(mode: IDBTransactionMode, task: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('edits', mode);
      const request = task(tx.objectStore('edits'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error ?? new Error('作った譜面を保存できませんでした'));
    });
  } finally {
    db.close();
  }
}

export const editedCharts = new LiveStore<readonly EditedChart[]>([]);

/** 元の曲の隣にあるものとして扱う譜面。音のファイルを写さずに済む */
export function songOfEdit(edit: Pick<EditedChart, 'id' | 'title' | 'artist' | 'level' | 'text'>, base: BmsSong): BmsSong {
  const bytes = encodeBms(edit.text);
  const folder = folderOf(base.file.path);
  const name = `${edit.id}.bms`;
  return {
    md5: md5(bytes), title: edit.title, artist: edit.artist, level: edit.level,
    file: { name, path: folder ? `${folder}/${name}` : name, arrayBuffer: () => Promise.resolve(bytes.slice().buffer), ...(base.file.list ? { list: base.file.list } : {}) },
  };
}

/** 試しに遊んでいる、まだ保存していない譜面 */
let draft: BmsSong | null = null;
let shown = '';
/** 元の曲が手元にあるものだけを、選曲の一覧に出す */
function refresh(): void {
  const all = bmsSongs.get();
  const edits = editedCharts.get().flatMap((e) => {
    const base = all.get(e.base);
    return base ? [[e, base] as const] : [];
  });
  const key = `${draft?.md5}|${edits.map(([e, b]) => `${e.id}${e.updatedAt}${b.md5}${b.file.path}`).join()}`;
  // setExtraSongs が一覧を変えるので、中身が同じなら終わる
  if (key === shown) return;
  shown = key;
  setExtraSongs(edits.map(([e, base]) => songOfEdit(e, base)), draft);
}
bmsSongs.subscribe(refresh);
editedCharts.subscribe(refresh);

export function setDraft(song: BmsSong | null): void {
  draft = song;
  refresh();
}
export const loadEdits = async (): Promise<void> => editedCharts.set(await run<EditedChart[]>('readonly', (s) => s.getAll() as IDBRequest<EditedChart[]>).catch(() => []));
export async function saveEdit(edit: EditedChart): Promise<void> {
  await run('readwrite', (s) => s.put(edit));
  editedCharts.set([...editedCharts.get().filter((e) => e.id !== edit.id), edit]);
}
export async function removeEdit(id: string): Promise<void> {
  await run('readwrite', (s) => s.delete(id));
  editedCharts.set(editedCharts.get().filter((e) => e.id !== id));
}
