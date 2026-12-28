import { getAll, putAll, withStores } from './bmsDb';
import { DEFAULT_TABLES, loadTable } from './difficultyTable';
import type { DifficultyTable } from './difficultyTable';

/** 初期セットを読み終えた URL。消した表を、次の起動で勝手に戻さないために持つ */
const SEEDED = 'seededUrls';

export const listTables = (): Promise<DifficultyTable[]> => getAll<DifficultyTable>('tables');
export const saveTable = (table: DifficultyTable): Promise<void> => putAll('tables', [table]);
export const removeTable = (source: string): Promise<undefined> =>
  withStores('tables', 'readwrite', (tx) => tx.objectStore('tables').delete(source));

export interface SeedProgress {
  url: string;
  state: 'loading' | 'done' | 'failed';
  error?: string;
}

/** まだ読めていない初期セットを1つずつ読む。失敗した表だけ、次の起動でもう一度試す */
export async function seedDefaultTables(onProgress: (p: SeedProgress) => void): Promise<void> {
  const seeded = new Set((await withStores('meta', 'readonly', (tx) => tx.objectStore('meta').get(SEEDED) as IDBRequest<string[] | undefined>)) ?? []);
  for (const { url } of DEFAULT_TABLES) {
    if (seeded.has(url)) continue;
    onProgress({ url, state: 'loading' });
    try {
      await saveTable(await loadTable(url));
      seeded.add(url);
      await withStores('meta', 'readwrite', (tx) => tx.objectStore('meta').put([...seeded], SEEDED));
      onProgress({ url, state: 'done' });
    } catch (e) {
      onProgress({ url, state: 'failed', error: e instanceof Error ? e.message : String(e) });
    }
  }
}
