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
  /** 前に読んだ表の読み直し。失敗しても、前の内容を使い続ける */
  update?: boolean;
  /** 読み直したが、中身は前と同じだった */
  same?: boolean;
}

const AUTO_UPDATE = 'tableAutoUpdate';
const getMeta = <T,>(key: string): Promise<T | undefined> =>
  withStores('meta', 'readonly', (tx) => tx.objectStore('meta').get(key) as IDBRequest<T | undefined>);

export const loadAutoUpdate = async (): Promise<boolean> => (await getMeta<boolean>(AUTO_UPDATE)) ?? true;
export const saveAutoUpdate = (on: boolean): Promise<void> =>
  withStores<void>('meta', 'readwrite', (tx) => void tx.objectStore('meta').put(on, AUTO_UPDATE));

/** 自動更新の間隔。公開元に負担をかけないよう、1つの表につき1日1回まで */
const UPDATE_INTERVAL_MS = 24 * 3_600_000;

/** ファイルから入れた表には読み込み元がないので、更新しない */
export const needsUpdate = (table: Pick<DifficultyTable, 'source' | 'fetchedAt'>, now: number): boolean =>
  !table.source.startsWith('file:') && now - table.fetchedAt >= UPDATE_INTERVAL_MS;

export const sameContents = (a: DifficultyTable, b: DifficultyTable): boolean =>
  JSON.stringify([a.name, a.symbol, a.levels, a.entries]) === JSON.stringify([b.name, b.symbol, b.levels, b.entries]);

/** 古くなった表を1つずつ読み直す */
export async function updateOldTables(onProgress: (p: SeedProgress) => void, now = Date.now()): Promise<void> {
  if (!(await loadAutoUpdate())) return;
  for (const old of (await listTables()).filter((t) => needsUpdate(t, now))) {
    const url = old.source;
    onProgress({ url, state: 'loading', update: true });
    try {
      const next = await loadTable(url);
      // 読んでいる間に外された表は、戻さない
      const kept = await withStores('tables', 'readonly', (tx) => tx.objectStore('tables').getKey(url));
      if (kept !== undefined) await saveTable(next);
      onProgress({ url, state: 'done', update: true, same: sameContents(old, next) });
    } catch (e) {
      onProgress({ url, state: 'failed', update: true, error: e instanceof Error ? e.message : String(e) });
    }
  }
}

/** まだ読めていない初期セットを1つずつ読む。失敗した表だけ、次の起動でもう一度試す */
export async function seedDefaultTables(onProgress: (p: SeedProgress) => void): Promise<void> {
  const seeded = new Set((await getMeta<string[]>(SEEDED)) ?? []);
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
