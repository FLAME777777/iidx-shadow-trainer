import { storage } from '../platform/storage';
import { getAll, withStores } from './bms/bmsDb';
import type { BmsStoreName } from './bms/bmsDb';
import type { BmsPlay } from './bms/bmsPlay';
import { savePlays } from './bms/playStore';
import { loadAutoUpdate, loadChoice, saveAutoUpdate, saveChoice } from './bms/tableStore';
import { isCourseRecord, mergeCourseRecords } from './course';
import { isEdit, listEdits, putEdit } from './editStore';
import type { EditedChart } from './editStore';
import { STORAGE_NAMESPACE, storageKey } from './identity';
import { loadMediaRows, putMediaRows } from './mediaStore';
import type { MediaRow, MediaStoreName } from './mediaStore';
import { RUNS_FORMAT, exportRunLines, importRunLines } from './runArchive';
import type { ImportReport } from './runArchive';

/** 記録と設定を、1つのファイルにまとめる。1行目が見出しで、以降は1行に1つ */
const FORMAT = `${STORAGE_NAMESPACE}/backup`;
const VERSION = 1;

/** そのまま持っていく設定。端末ごとに違うもの（音の出し方・画面の計測）と、控えの日付は入れない */
const SETTINGS = [
  'play-settings-v1', 'controller-mapping-v1', 'keyboard-mapping-v1', 'player', 'practice-log', 'refit-stats', 'daily-practice-v1',
  'arena-server', 'arena-opponent-lane', 'recommend-domain',
] as const;
/** 置き換えずに、今あるものへ足す */
const MERGED = ['bms-favorites', 'saved-charts-v1', 'tournament-draws', 'course-records-v1'] as const;
type SettingName = (typeof SETTINGS)[number] | (typeof MERGED)[number];

type Kind = 'string' | 'number' | 'object' | 'array';
/** 保存する行に、欠かせない項目 */
const ROWS: Partial<Record<BmsStoreName, Record<string, Kind>>> = {
  charts: { md5: 'string', sha256: 'string', title: 'string', artist: 'string', level: 'string' },
  analyses: { md5: 'string', version: 'string', radar: 'object', noteCount: 'number', speed: 'object' },
  plays: { id: 'string', source: 'string', kind: 'string', lamp: 'string' },
  tables: { source: 'string', name: 'string', symbol: 'string', levels: 'array', entries: 'array' },
  rivals: { id: 'string', name: 'string', records: 'array', traits: 'object', rivals: 'array' },
  challenges: { id: 'string', from: 'object', record: 'object', check: 'object' },
  tournaments: { id: 'string', tournament: 'object', entries: 'array' },
  iidxScores: { id: 'string', work: 'string', scores: 'array' },
  iidxRadars: { id: 'string', title: 'string', radar: 'object' },
};
const STORES = Object.keys(ROWS) as BmsStoreName[];
const MEDIA: readonly MediaStoreName[] = ['covers', 'sounds', 'judgeSkins'];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const kindOf = (v: unknown): string => (Array.isArray(v) ? 'array' : typeof v);
const isRow = (store: BmsStoreName, row: unknown): row is Record<string, unknown> =>
  isObject(row) && Object.entries(ROWS[store]!).every(([name, kind]) => kindOf(row[name]) === kind && row[name] !== null);

const toBase64 = (bytes: Uint8Array): string => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};
const fromBase64 = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export async function exportBackup(): Promise<Blob> {
  const lines: unknown[] = [{ format: FORMAT, version: VERSION, exportedAt: new Date().toISOString() }];
  for (const name of [...SETTINGS, ...MERGED]) {
    const value = storage.getItem(storageKey(name));
    if (value !== null) lines.push({ type: 'setting', name, value });
  }
  for (const row of await listEdits()) lines.push({ type: 'edit', row });
  const urls = await loadChoice();
  if (urls) lines.push({ type: 'tableChoice', urls, autoUpdate: await loadAutoUpdate() });
  for (const store of MEDIA) {
    for (const { blob, ...row } of await loadMediaRows(store)) {
      lines.push({ type: 'media', store, row, mime: blob.type, data: toBase64(new Uint8Array(await blob.arrayBuffer())) });
    }
  }
  for (const store of STORES) for (const row of await getAll(store)) lines.push({ type: 'row', store, row });
  return new Blob([...lines.map((line) => `${JSON.stringify(line)}\n`), ...(await exportRunLines())], { type: 'application/x-ndjson' });
}

export interface BackupReport extends ImportReport {
  /** 今の設定・カバー・音を、ファイルのものに置き換える。ファイルに入っていなければ null */
  replaceSettings: (() => Promise<void>) | null;
}

function parseLines(lines: readonly string[]): { rows: Record<string, unknown>[]; broken: number } {
  const rows: Record<string, unknown>[] = [];
  let broken = 0;
  for (const line of lines) {
    try {
      const raw: unknown = JSON.parse(line);
      if (!isObject(raw)) throw new Error();
      rows.push(raw);
    } catch {
      broken++;
    }
  }
  return { rows, broken };
}

/** お気に入り・保存した譜面・大会の配置の回数は、両方の分を残す */
function mergeSetting(name: (typeof MERGED)[number], value: string): void {
  const read = (text: string | null): unknown => {
    try {
      return JSON.parse(text ?? 'null');
    } catch {
      return null;
    }
  };
  const key = storageKey(name);
  const [now, next] = [read(storage.getItem(key)), read(value)];
  if (name === 'tournament-draws') {
    if (!isObject(next)) return;
    const counts = { ...(isObject(now) ? now : {}) };
    for (const [k, v] of Object.entries(next)) if (typeof v === 'number') counts[k] = Math.max(v, Number(counts[k]) || 0);
    return storage.setItem(key, JSON.stringify(counts));
  }
  if (name === 'course-records-v1') {
    if (!isObject(next)) return;
    const own = isObject(now) ? now : {};
    const both = Object.entries(next).flatMap(([k, v]) => (isCourseRecord(v) ? [[k, isCourseRecord(own[k]) ? mergeCourseRecords(own[k], v) : v]] : []));
    return storage.setItem(key, JSON.stringify({ ...own, ...Object.fromEntries(both) }));
  }
  if (!Array.isArray(next)) return;
  const idOf = (item: unknown) => (isObject(item) ? item.id : item);
  const all = new Map([...next, ...(Array.isArray(now) ? now : [])].map((item) => [idOf(item), item]));
  storage.setItem(key, JSON.stringify([...all.values()]));
}

/** 今ある行は、そのまま残す */
const addRows = (store: BmsStoreName, rows: readonly Record<string, unknown>[]): Promise<void> =>
  withStores<void>(store, 'readwrite', (tx) => {
    const target = tx.objectStore(store);
    for (const row of rows) {
      const found = target.getKey(row[target.keyPath as string] as string);
      found.onsuccess = () => {
        if (found.result === undefined) target.put(row);
      };
    }
  });

/**
 * 記録を足し、設定は置き換えずに返す。前の形式（記録だけのファイル）も読める。
 * 同じ記録は増やさない。読めない行は飛ばして数える。
 */
export async function importBackup(text: string): Promise<BackupReport> {
  const [head, ...lines] = text.split('\n').filter((l) => l.trim() !== '');
  const [header] = parseLines([head ?? '']).rows;
  if (header?.format === RUNS_FORMAT) return { ...(await importRunLines(lines)), replaceSettings: null };
  if (header?.format !== FORMAT) throw new Error('このアプリで書き出したファイルではありません。');
  if (typeof header.version !== 'number' || header.version > VERSION) throw new Error('新しい版のアプリで書き出したファイルです。アプリを新しくしてから読み込んでください。');

  const isRun = (line: string) => /^\{"type":"(run|legacy)"/.test(line);
  const { rows, broken } = parseLines(lines.filter((l) => !isRun(l)));
  let rejected = broken;
  const settings = new Map<SettingName, string>();
  const media: { store: MediaStoreName; row: MediaRow }[] = [];
  const edits: EditedChart[] = [];
  const byStore = new Map(STORES.map((store) => [store, [] as Record<string, unknown>[]]));
  let choice: { urls: string[]; autoUpdate: boolean } | null = null;
  const names: readonly string[] = [...SETTINGS, ...MERGED];
  for (const line of rows) {
    const store = line.store as BmsStoreName & MediaStoreName;
    if (line.type === 'setting' && typeof line.value === 'string' && names.includes(line.name as string)) settings.set(line.name as SettingName, line.value);
    else if (line.type === 'tableChoice' && Array.isArray(line.urls)) choice = { urls: line.urls.filter((u) => typeof u === 'string'), autoUpdate: line.autoUpdate !== false };
    else if (line.type === 'edit' && isEdit(line.row)) edits.push(line.row);
    else if (line.type === 'row' && STORES.includes(store) && isRow(store, line.row)) byStore.get(store)!.push(line.row);
    else if (line.type === 'media' && MEDIA.includes(store) && isObject(line.row) && typeof line.row.name === 'string' && typeof line.data === 'string') {
      try {
        media.push({ store, row: { ...line.row, blob: new Blob([fromBase64(line.data)], { type: String(line.mime) }) } as MediaRow });
      } catch {
        rejected++;
      }
    } else rejected++;
  }

  for (const [store, list] of byStore) if (list.length > 0) await (store === 'plays' ? savePlays(list as unknown as BmsPlay[]) : addRows(store, list));
  const ownEdits = new Map((edits.length > 0 ? await listEdits() : []).map((e) => [e.id, e]));
  // 両方にあれば、後に直したほうを残す
  for (const e of edits) if (e.updatedAt > (ownEdits.get(e.id)?.updatedAt ?? -1)) await putEdit(e);
  for (const name of MERGED) if (settings.has(name)) mergeSetting(name, settings.get(name)!);
  const report = await importRunLines(lines.filter(isRun));
  const replaced = SETTINGS.filter((name) => settings.has(name));
  return {
    ...report,
    rejected: report.rejected + rejected,
    replaceSettings:
      replaced.length === 0 && media.length === 0
        ? null
        : async () => {
            for (const store of MEDIA) await putMediaRows(store, media.filter((m) => m.store === store).map((m) => m.row));
            if (choice) {
              await saveChoice([...new Set([...((await loadChoice()) ?? []), ...choice.urls])]);
              await saveAutoUpdate(choice.autoUpdate);
            }
            for (const name of replaced) storage.setItem(storageKey(name), settings.get(name)!);
          },
  };
}
