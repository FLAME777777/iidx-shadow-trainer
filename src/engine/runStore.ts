import { openDatabase } from '../platform/database';
import { isReduced } from './arrange';
import { isBmsCn } from './cnBms';
import { STORAGE_NAMESPACE } from './identity';
import { songKeyOf } from './runIndex';
import { RUN_SCHEMA_VERSION } from './runTypes';
import type { InputColumns, RunBundle, RunRecord, StoredChart, StoredRun } from './runTypes';
import type { PlayHistoryEntry } from './types';

const DB_NAME = `${STORAGE_NAMESPACE}-runs-v1`;
const DB_VERSION = 1;
const RUNS = 'runs'; // 一覧・分析用の軽い記録
const INPUTS = 'inputs'; // 入力ログ（重いので分離）
const CHARTS = 'charts'; // 譜面。同じ譜面は1つだけ持つ
const META = 'meta';
const LEGACY_FLAG = 'legacyHistoryImported';

interface InputRow {
  runId: string;
  inputs: InputColumns;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openRunDb(): Promise<IDBDatabase> {
  const addMissing = (db: IDBDatabase): void => {
    if (!db.objectStoreNames.contains(RUNS)) {
      db.createObjectStore(RUNS, { keyPath: 'id' }).createIndex('chartHash', 'chartHash');
    }
    if (!db.objectStoreNames.contains(INPUTS)) db.createObjectStore(INPUTS, { keyPath: 'runId' });
    if (!db.objectStoreNames.contains(CHARTS)) db.createObjectStore(CHARTS, { keyPath: 'hash' });
    if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
  };
  dbPromise ??= openDatabase(DB_NAME, DB_VERSION, addMissing, 'IndexedDB を開けませんでした。').then((db) => {
    const forget = () => {
      dbPromise = null;
    };
    db.onclose = forget;
    db.onversionchange = () => {
      db.close();
      forget();
    };
    return db;
  }).catch((err: unknown) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('プレイ記録の書き込みに失敗しました。'));
  });
}

function result<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** 同じ id の記録は上書きする（一時停止時の途中保存 → 完走時の確定）。 */
export function saveRun(bundle: RunBundle): Promise<void> {
  const saving = putRun(bundle);
  lastSave = Promise.allSettled([lastSave, saving]);
  return saving;
}

let lastSave: Promise<unknown> = Promise.resolve();
/** 頼まれた記録を、すべて書き終えるまで待つ */
export const runsSaved = (): Promise<unknown> => lastSave;

async function putRun({ record, chart, inputs }: RunBundle): Promise<void> {
  const db = await openRunDb();
  // 電源が落ちても残るように、機器に届いてから終わったことにする
  const tx = db.transaction([RUNS, INPUTS, CHARTS], 'readwrite', { durability: 'strict' });
  const finished = done(tx);
  const runs = tx.objectStore(RUNS);
  const prevReq = runs.get(record.id) as IDBRequest<StoredRun | undefined>;
  prevReq.onsuccess = () => {
    runs.put(record);
    tx.objectStore(INPUTS).put({ runId: record.id, inputs } satisfies InputRow);
    tx.objectStore(CHARTS).put(chart);
    // 無限モードは途中保存のたびに譜面が伸びるので、古い版を残さない
    const prev = prevReq.result;
    if (prev?.kind === 'run' && prev.chartHash !== record.chartHash) {
      dropChartIfUnused(tx, prev.chartHash);
    }
  };
  await finished;
}

function dropChartIfUnused(tx: IDBTransaction, hash: string): void {
  const req = tx.objectStore(RUNS).index('chartHash').count(hash);
  req.onsuccess = () => {
    if (req.result === 0) tx.objectStore(CHARTS).delete(hash);
  };
}

/** 新しい順。 */
export async function loadRuns(): Promise<StoredRun[]> {
  const db = await openRunDb();
  const rows = (await result(db.transaction(RUNS).objectStore(RUNS).getAll())) as StoredRun[];
  return rows.sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0));
}

export async function loadRunBundle(record: RunRecord): Promise<RunBundle | null> {
  const db = await openRunDb();
  const tx = db.transaction([INPUTS, CHARTS]);
  const [row, chart] = await Promise.all([
    result(tx.objectStore(INPUTS).get(record.id)) as Promise<InputRow | undefined>,
    result(tx.objectStore(CHARTS).get(record.chartHash)) as Promise<StoredChart | undefined>,
  ]);
  return row && chart ? { record, chart, inputs: row.inputs } : null;
}

export async function deleteRun(id: string): Promise<void> {
  const db = await openRunDb();
  const tx = db.transaction([RUNS, INPUTS, CHARTS], 'readwrite');
  const finished = done(tx);
  const runs = tx.objectStore(RUNS);
  const req = runs.get(id) as IDBRequest<StoredRun | undefined>;
  req.onsuccess = () => {
    runs.delete(id);
    tx.objectStore(INPUTS).delete(id);
    if (req.result?.kind === 'run') dropChartIfUnused(tx, req.result.chartHash);
  };
  await finished;
}

export async function clearRuns(): Promise<void> {
  const db = await openRunDb();
  const tx = db.transaction([RUNS, INPUTS, CHARTS], 'readwrite');
  for (const name of [RUNS, INPUTS, CHARTS]) tx.objectStore(name).clear();
  await done(tx);
}

/** localStorage 時代の履歴を一度だけ取り込む。取り込んだ件数を返す。 */
export async function importLegacyHistory(entries: readonly PlayHistoryEntry[]): Promise<number> {
  // 空のときに取り込み済みにすると、後から見つかった旧履歴を拾えなくなる
  if (entries.length === 0) return 0;
  const db = await openRunDb();
  const tx = db.transaction([RUNS, META], 'readwrite');
  const finished = done(tx);
  let added = 0;
  const flag = tx.objectStore(META).get(LEGACY_FLAG);
  flag.onsuccess = () => {
    if (flag.result) return;
    for (const entry of entries) {
      tx.objectStore(RUNS).put({
        kind: 'legacy',
        id: entry.id,
        startedAt: entry.playedAt,
        entry,
      } satisfies StoredRun);
      added++;
    }
    tx.objectStore(META).put(true, LEGACY_FLAG);
  };
  await finished;
  return added;
}

export async function putLegacyRun(run: Extract<StoredRun, { kind: 'legacy' }>): Promise<void> {
  const db = await openRunDb();
  const tx = db.transaction(RUNS, 'readwrite');
  tx.objectStore(RUNS).put(run);
  await done(tx);
}

/** 途中からノーツが反応しなくなったプレイ。残りの見逃しは、腕前を表さない */
const wasFrozen = (r: RunRecord): boolean => r.gaugeShift === 'freeze' && r.digest.gaugeDeadAtMs !== null;

/** 最初から最後まで通したプレイ。鍵盤を減らした譜面は、元の譜面と比べられないので除く */
const isComplete = (r: RunRecord): boolean =>
  r.schemaVersion <= RUN_SCHEMA_VERSION && r.outcome === 'full' && !wasFrozen(r) && !r.course && !r.source && !isReduced(r.config);

/** 通しで遊んだ BMS。段位の曲は、ゲージが違うので混ぜない。生成した譜面の分析には混ぜない */
export const bmsRuns = (runs: readonly StoredRun[]): RunRecord[] =>
  runs.filter((r): r is RunRecord => r.kind === 'run' && r.schemaVersion <= RUN_SCHEMA_VERSION && r.outcome === 'full' && r.source !== undefined && !r.course);

/** 分析と履歴一覧の対象になる成績（通しプレイと旧履歴のみ）。後から足した項目は、残っている記録から補う */
export function toPlayHistory(runs: readonly StoredRun[]): PlayHistoryEntry[] {
  const counts = new Map<string, number>();
  for (const r of runs) {
    if (r.kind === 'run' && isComplete(r)) counts.set(songKeyOf(r), (counts.get(songKeyOf(r)) ?? 0) + 1);
  }
  return runs.filter((r) => r.kind === 'legacy' || isComplete(r)).map((r) =>
    r.kind === 'legacy'
      ? r.entry
      : {
          ...r.entry,
          ...(isBmsCn(r.config) ? { cnRange: 'bms' as const } : {}),
          chartHash: r.chartHash,
          bp: r.digest.counts.BAD + r.digest.counts.POOR,
          maxCombo: r.digest.maxCombo,
          playCount: counts.get(songKeyOf(r)),
        }
  );
}

/** 打鍵まで残っている通しプレイ。並び順は変えない */
export function completeRuns(runs: readonly StoredRun[]): RunRecord[] {
  return runs.filter((r): r is RunRecord => r.kind === 'run' && isComplete(r));
}
