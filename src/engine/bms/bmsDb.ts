import { STORAGE_NAMESPACE } from '../identity';

const DB_NAME = `${STORAGE_NAMESPACE}-bms-v1`;
/**
 * 1 … 難易度表だけ
 * 2 … プレイ記録・譜面の情報・譜面の解析結果を足した。難易度表はそのまま引き継ぐ
 * 3 … ライバルカードと、受け取った挑戦状を足した
 * 4 … 参加している大会を足した
 * 5 … IIDX の成績とレーダー値を足した
 */
const DB_VERSION = 5;

export type BmsStoreName = 'tables' | 'meta' | 'plays' | 'charts' | 'analyses' | 'rivals' | 'challenges' | 'tournaments' | 'iidxScores' | 'iidxRadars';
const KEY_PATHS: Record<BmsStoreName, string | null> = {
  tables: 'source', meta: null, plays: 'id', charts: 'md5', analyses: 'md5', rivals: 'id', challenges: 'id', tournaments: 'id', iidxScores: 'id', iidxRadars: 'id',
};

export function openBmsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      for (const [name, keyPath] of Object.entries(KEY_PATHS)) {
        if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name, { keyPath });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('保存領域を開けませんでした'));
  });
}

/** 毎回閉じるので、別のタブで版が上がっても待たせない */
export async function withStores<T>(
  names: BmsStoreName | readonly BmsStoreName[],
  mode: IDBTransactionMode,
  run: (tx: IDBTransaction) => IDBRequest<T> | void
): Promise<T> {
  const db = await openBmsDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(names as string | string[], mode);
      const request = run(tx);
      tx.oncomplete = () => resolve(request?.result as T);
      tx.onabort = () => reject(tx.error ?? new Error('端末に保存できませんでした'));
    });
  } finally {
    db.close();
  }
}

export const getAll = <T>(name: BmsStoreName): Promise<T[]> =>
  withStores(name, 'readonly', (tx) => tx.objectStore(name).getAll() as IDBRequest<T[]>);

export const putAll = (name: BmsStoreName, rows: readonly unknown[]): Promise<void> =>
  withStores<void>(name, 'readwrite', (tx) => {
    const store = tx.objectStore(name);
    for (const row of rows) store.put(row);
  });
