import { lampRank } from '../bms/bmsPlay';
import type { BmsRadarAxis } from '../bms/bmsRadar';
import type { ChartRecord } from '../bms/selectList';
import { titleKey } from '../iidx/radarCsv';
import type { RunRecord } from '../runTypes';
import { AIM, noteOfChart } from './catalog';
import type { CatalogChart, ChartKind } from './catalog';

/** 選曲リストの絞り込み・並べ替え・フォルダ。画面には依存しない */
export interface Filters {
  query: string;
  kind: ChartKind | null;
  level: string | null;
  tag: BmsRadarAxis | null;
  weakOnly: boolean;
}
export const NO_FILTERS: Filters = { query: '', kind: null, level: null, tag: null, weakOnly: false };

/** 記号や全角・半角の違いを気にせずに探せる形 */
const words = (query: string): string[] => query.split(/[\s　]+/).filter(Boolean).map(titleKey);
const searchKeys = new WeakMap<CatalogChart, string>();
function searchKey(c: CatalogChart): string {
  let key = searchKeys.get(c);
  if (key === undefined) searchKeys.set(c, (key = [c.title, c.artist, ...c.aliases].map(titleKey).join('\n')));
  return key;
}

export function filterCharts(charts: readonly CatalogChart[], f: Filters): CatalogChart[] {
  const wanted = words(f.query);
  return charts.filter(
    (c) =>
      (f.kind === null || c.kind === f.kind) && (f.level === null || c.level === f.level) && (f.tag === null || c.tags.includes(f.tag)) &&
      (!f.weakOnly || (c.fit?.weak.length ?? 0) > 0) && wanted.every((w) => searchKey(c).includes(w))
  );
}

/** レベルの一覧。易しい順。推定だけの譜面（≒）は1つずつ違うので、まとめの対象にしない */
export function levelsOf(charts: readonly CatalogChart[]): string[] {
  const sums = new Map<string, { total: number; count: number }>();
  for (const { level, difficulty } of charts) {
    if (level.startsWith('≒')) continue;
    const s = sums.get(level) ?? { total: 0, count: 0 };
    sums.set(level, { total: s.total + difficulty, count: s.count + 1 });
  }
  return [...sums].sort(([, a], [, b]) => a.total / a.count - b.total / b.count).map(([l]) => l);
}

export const COLUMNS = {
  title: { label: '曲名', value: null },
  kind: { label: '種別', value: (c: CatalogChart) => (c.kind === null ? null : c.kind === 'A' ? 0 : 1) },
  level: { label: '難易度', value: (c: CatalogChart) => c.difficulty },
  density: { label: '平均密度', value: (c: CatalogChart) => c.density },
  peak: { label: '最大密度', value: (c: CatalogChart) => c.peak },
  sofran: { label: 'ソフラン', value: (c: CatalogChart) => (c.sofran === null ? null : c.sofran ? 1 : 0) },
  lamp: { label: 'ランプ', value: (c: CatalogChart) => lampRank(c.lamp) },
  recent: { label: '最終プレイ', value: (c: CatalogChart) => c.lastPlayedAt },
  worth: { label: '練習推奨度', value: (c: CatalogChart) => c.fit?.worth ?? null },
} as const;
export type ColumnId = keyof typeof COLUMNS;
export interface Sort { column: ColumnId; descending: boolean }

/** 値の分からない譜面は、どちら向きでも後ろに置く */
export function sortCharts(charts: readonly CatalogChart[], { column, descending }: Sort): CatalogChart[] {
  const collator = new Intl.Collator('ja');
  const sign = descending ? -1 : 1;
  const byTitle = (a: CatalogChart, b: CatalogChart) => collator.compare(a.title, b.title);
  const { value } = COLUMNS[column];
  if (!value) return [...charts].sort((a, b) => sign * byTitle(a, b));
  return [...charts].sort((a, b) => {
    const [x, y] = [value(a), value(b)];
    if (x === null || y === null) return x === y ? byTitle(a, b) : x === null ? 1 : -1;
    return sign * (x - y) || byTitle(a, b);
  });
}

const DAY = 86_400_000;
export const RECENT_DAYS = 14;
export interface SongFolder {
  id: string;
  label: string;
  smart: boolean;
  charts: CatalogChart[];
}

/** 自動で作るフォルダと、レベルごとのフォルダ */
export function foldersOf(charts: readonly CatalogChart[], now: number): SongFolder[] {
  const smart: [string, string, (c: CatalogChart) => boolean, Sort][] = [
    ['aim', '狙える課題曲', (c) => c.next !== null && c.next.chance >= AIM.min && c.next.chance <= AIM.max, { column: 'worth', descending: true }],
    ['weak', '弱点に刺さる曲', (c) => (c.fit?.weak.length ?? 0) > 0, { column: 'worth', descending: true }],
    ['recent', '最近遊んだ曲', (c) => c.lastPlayedAt !== null && now - c.lastPlayedAt <= RECENT_DAYS * DAY, { column: 'recent', descending: true }],
    ['noted', '曲メモのある曲', (c) => noteOfChart(c.ids.chart) !== null, { column: 'level', descending: false }],
  ];
  const folders = smart.map(([id, label, test, sort]) => ({ id, label, smart: true, charts: sortCharts(charts.filter(test), sort) }));
  const byLevel = new Map<string, CatalogChart[]>();
  for (const c of charts) {
    const list = byLevel.get(c.level);
    if (list) list.push(c);
    else byLevel.set(c.level, [c]);
  }
  const levels = levelsOf(charts).map((l) => ({ id: `level:${l}`, label: l, smart: false, charts: sortCharts(byLevel.get(l)!, { column: 'title', descending: false }) }));
  const loose = charts.filter((c) => c.level.startsWith('≒'));
  return [...folders, ...levels, { id: 'loose', label: '表にない譜面（推定の難しさ順）', smart: false, charts: sortCharts(loose, { column: 'level', descending: false }) }].filter((f) => f.charts.length > 0);
}

/** このアプリでの記録を足す。ランプは高いほう、日時は新しいほう。難所ドリルは「最後に練習した日」にだけ数える */
export function withAppRecords(charts: readonly CatalogChart[], records: ReadonlyMap<string, ChartRecord>, runs: readonly RunRecord[]): CatalogChart[] {
  const drilled = new Map<string, number>();
  for (const r of runs) {
    if (r.source?.practiceOf) drilled.set(r.source.practiceOf, Math.max(drilled.get(r.source.practiceOf) ?? 0, Date.parse(r.startedAt)));
  }
  return charts.map((c) => {
    const own = records.get(c.md5);
    const last = Math.max(c.lastPlayedAt ?? 0, own?.lastPlayedAt ?? 0, drilled.get(c.ids.chart) ?? 0);
    if (!own && last === (c.lastPlayedAt ?? 0)) return c;
    return { ...c, lamp: own && lampRank(own.lamp) > lampRank(c.lamp) ? own.lamp : c.lamp, playCount: c.playCount + (own?.playCount ?? 0), lastPlayedAt: last || null };
  });
}
