import { STORAGE_NAMESPACE } from '../identity';
import { DEFAULT_TABLES, loadTable } from './difficultyTable';
import type { DifficultyTable } from './difficultyTable';

const DB_NAME = `${STORAGE_NAMESPACE}-bms-v1`;
const TABLES = 'tables';
const META = 'meta';
/** 初期セットを読み終えた URL。消した表を、次の起動で勝手に戻さないために持つ */
const SEEDED = 'seededUrls';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(TABLES, { keyPath: 'source' });
      request.result.createObjectStore(META);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('保存領域を開けませんでした'));
  });
}

async function withStore<T>(name: string, mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(name, mode);
      const request = run(tx.objectStore(name));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error ?? new Error('難易度表を保存できませんでした'));
    });
  } finally {
    db.close();
  }
}

export const listTables = (): Promise<DifficultyTable[]> =>
  withStore(TABLES, 'readonly', (s) => s.getAll() as IDBRequest<DifficultyTable[]>);
export const saveTable = (table: DifficultyTable) => withStore(TABLES, 'readwrite', (s) => s.put(table));
export const removeTable = (source: string) => withStore(TABLES, 'readwrite', (s) => s.delete(source));

export interface SeedProgress {
  url: string;
  state: 'loading' | 'done' | 'failed';
  error?: string;
}

/** まだ読めていない初期セットを1つずつ読む。失敗した表だけ、次の起動でもう一度試す */
export async function seedDefaultTables(onProgress: (p: SeedProgress) => void): Promise<void> {
  const seeded = new Set((await withStore(META, 'readonly', (s) => s.get(SEEDED) as IDBRequest<string[] | undefined>)) ?? []);
  for (const { url } of DEFAULT_TABLES) {
    if (seeded.has(url)) continue;
    onProgress({ url, state: 'loading' });
    try {
      await saveTable(await loadTable(url));
      seeded.add(url);
      await withStore(META, 'readwrite', (s) => s.put([...seeded], SEEDED));
      onProgress({ url, state: 'done' });
    } catch (e) {
      onProgress({ url, state: 'failed', error: e instanceof Error ? e.message : String(e) });
    }
  }
}
