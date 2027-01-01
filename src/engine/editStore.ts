import { openDatabase } from '../platform/database';
import { STORAGE_NAMESPACE } from './identity';

/** 譜面創作モードで作った譜面。音は元の曲のものを使うので、持つのは譜面の文だけ（EDIT-004） */
export interface EditedChart {
  id: string;
  /** 元の曲の、譜面の md5。音はこの曲の隣にある */
  base: string;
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
export const listEdits = (): Promise<EditedChart[]> => run('readonly', (s) => s.getAll() as IDBRequest<EditedChart[]>);
export const putEdit = (edit: EditedChart): Promise<IDBValidKey> => run('readwrite', (s) => s.put(edit));
export const deleteEdit = (id: string): Promise<undefined> => run('readwrite', (s) => s.delete(id));

/** ファイルから読んだ行を確かめる。id はファイル名に使うので、決まった字だけ */
export const isEdit = (v: unknown): v is EditedChart => {
  if (typeof v !== 'object' || v === null) return false;
  const e = v as Record<string, unknown>;
  return ['id', 'base', 'baseTitle', 'title', 'artist', 'level', 'text'].every((k) => typeof e[k] === 'string') && typeof e.updatedAt === 'number' && /^[0-9a-z-]{1,64}$/i.test(e.id as string) && (e.text as string).length < 20_000_000;
};
