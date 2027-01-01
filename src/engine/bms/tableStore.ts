import { getAll, putAll, withStores } from './bmsDb';
import { loadTable } from './difficultyTable';
import type { DifficultyTable } from './difficultyTable';
import { TABLE_PRESETS } from './tablePresets';

/** 利用者がリストから選んだ表の URL。まだ選んでいないうちは、値がない */
const CHOICE = 'tableChoice';

export const listTables = (): Promise<DifficultyTable[]> => getAll<DifficultyTable>('tables');
export const saveTable = (table: DifficultyTable): Promise<void> => putAll('tables', [table]);
/** 表を外す。選んだ表からも外すので、次の起動で勝手に戻らない */
export const removeTable = (source: string): Promise<void> =>
  withStores<void>(['tables', 'meta'], 'readwrite', (tx) => {
    tx.objectStore('tables').delete(source);
    editChoice(tx, (choice) => choice.filter((url) => url !== source));
  });

function editChoice(tx: IDBTransaction, edit: (choice: string[]) => string[]): void {
  const meta = tx.objectStore('meta');
  const request = meta.get(CHOICE) as IDBRequest<string[] | undefined>;
  request.onsuccess = () => {
    if (request.result) meta.put(edit(request.result), CHOICE);
  };
}

/** 選んだ表に加える。まだ選んでいない人の「選んでいない」は、そのまま残す */
export const addToChoice = (url: string): Promise<void> =>
  withStores<void>('meta', 'readwrite', (tx) => editChoice(tx, (choice) => [...new Set([...choice, url])]));

export const loadChoice = (): Promise<string[] | undefined> => getMeta<string[]>(CHOICE);

/** 選び直しを保存し、選ばれなかったリストの表を消す。利用者が自分で足した表には触らない */
export const saveChoice = (urls: readonly string[]): Promise<void> =>
  withStores<void>(['tables', 'meta'], 'readwrite', (tx) => {
    tx.objectStore('meta').put([...urls], CHOICE);
    for (const { url } of TABLE_PRESETS) if (!urls.includes(url)) tx.objectStore('tables').delete(url);
  });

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

/** 段位を読む前の版が保存した表は、すぐに読み直す。ファイルから入れた表には読み込み元がないので、更新しない */
export const needsUpdate = (table: Pick<DifficultyTable, 'source' | 'fetchedAt' | 'courses'>, now: number): boolean =>
  !table.source.startsWith('file:') && (table.courses === undefined || now - table.fetchedAt >= UPDATE_INTERVAL_MS);

export const sameContents = (a: DifficultyTable, b: DifficultyTable): boolean =>
  JSON.stringify([a.name, a.symbol, a.levels, a.entries, a.courses]) === JSON.stringify([b.name, b.symbol, b.levels, b.entries, b.courses]);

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

/** 選んだのにまだ読めていない表を1つずつ読む。選ぶ前は何も読まない。失敗した表は、次の起動でもう一度試す */
export async function loadChosenTables(onProgress: (p: SeedProgress) => void): Promise<void> {
  const have = new Set((await listTables()).map((t) => t.source));
  for (const url of (await loadChoice()) ?? []) {
    if (have.has(url)) continue;
    onProgress({ url, state: 'loading' });
    try {
      const table = await loadTable(url);
      // 読んでいる間に選び直されていたら、入れない
      if ((await loadChoice())?.includes(url)) await saveTable(table);
      onProgress({ url, state: 'done' });
    } catch (e) {
      onProgress({ url, state: 'failed', error: e instanceof Error ? e.message : String(e) });
    }
  }
}
