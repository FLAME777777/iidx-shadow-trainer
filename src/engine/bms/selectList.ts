import { computeDjLevel } from '../judge';
import type { RunRecord } from '../runTypes';
import { ARENA_PLACEMENTS } from '../arena/protocol';
import { BMS_LAMPS, lampRank } from './bmsPlay';
import type { BmsLamp, ChartHistory } from './bmsPlay';
import { BMS_AXIS_LABELS, BMS_RADAR_AXES } from './bmsRadar';
import type { BmsRadarAxis, BmsRadarValues } from './bmsRadar';

const DAY_MS = 86_400_000;
export const PLAYED_DAYS = 7;
export const LAMP_DAYS = 30;
/** 「○○が多い」に入れる割合 */
const TRAIT_SHARE = 0.2;

export const DJ_LEVELS = ['AAA', 'AA', 'A', 'B', 'C', 'D', 'E', 'F'] as const;
export type DjLevel = (typeof DJ_LEVELS)[number];

/** 選曲画面で見せる、1譜面の成績 */
export interface ChartRecord {
  lamp: BmsLamp;
  /** 今のランプに初めて届いた日時 */
  lampAt: number | null;
  /** EX スコアの割合。分からなければ null */
  scoreRate: number | null;
  bp: number | null;
  playCount: number;
  lastPlayedAt: number | null;
}

export const NO_RECORD: ChartRecord = { lamp: 'NO PLAY', lampAt: null, scoreRate: null, bp: null, playCount: 0, lastPlayedAt: null };

/** BMS プレイヤーから取り込んだ記録 */
export function recordOfHistory(h: ChartHistory): ChartRecord {
  const notes = h.plays.reduce((m, p) => Math.max(m, p.notes ?? 0), 0);
  return {
    lamp: h.best.lamp,
    lampAt: h.best.achievedAt,
    scoreRate: h.bestExScore !== null && notes > 0 ? h.bestExScore / (notes * 2) : null,
    bp: h.bestBp,
    playCount: h.playCount,
    lastPlayedAt: h.lastPlayedAt,
  };
}

const APP_LAMPS: Partial<Record<string, BmsLamp>> = { FAILED: 'FAILED', 'ASSIST CLEAR': 'ASSIST', 'EASY CLEAR': 'EASY', CLEAR: 'CLEAR', 'HARD CLEAR': 'HARD', 'EX-HARD CLEAR': 'EX-HARD', 'FULL COMBO': 'FULL COMBO' };

/** アシスト扱いの配置や、遅くしたプレイは、クリアしても ASSIST までにする。スコアにも数えない */
const isAssisted = (r: RunRecord): boolean => !ARENA_PLACEMENTS.includes(r.placement) || r.initialRate < 1 || r.controls.some((c) => c.type === 'rate');

/** このアプリで通して遊んだ記録を、譜面ごとにまとめる */
export function recordsOfRuns(runs: readonly RunRecord[]): Map<string, ChartRecord> {
  const out = new Map<string, ChartRecord>();
  // 古い順に見ると、ランプに初めて届いた日時がそのまま残る
  for (const r of [...runs].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))) {
    if (!r.source) continue;
    const at = Date.parse(r.startedAt);
    const assisted = isAssisted(r);
    const raw = APP_LAMPS[r.entry.clearLamp] ?? 'NO PLAY';
    const lamp: BmsLamp = assisted && lampRank(raw) > lampRank('ASSIST') ? 'ASSIST' : raw;
    const now = out.get(r.source.md5) ?? NO_RECORD;
    const up = lampRank(lamp) > lampRank(now.lamp);
    const max = r.digest.totalJudgements * 2;
    const rate = assisted || max === 0 ? null : r.digest.exScore / max;
    const bp = assisted ? null : r.digest.counts.BAD + r.digest.counts.POOR;
    out.set(r.source.md5, {
      lamp: up ? lamp : now.lamp,
      lampAt: up ? at : now.lampAt,
      scoreRate: rate === null ? now.scoreRate : Math.max(rate, now.scoreRate ?? 0),
      bp: bp === null ? now.bp : Math.min(bp, now.bp ?? Infinity),
      playCount: now.playCount + 1,
      lastPlayedAt: at,
    });
  }
  return out;
}

export interface SelectItem {
  md5: string;
  title: string;
  level: string;
  record: ChartRecord;
  favorite: boolean;
  radar: BmsRadarValues | null;
}

export type FolderId = string;
export interface FolderOption {
  id: FolderId;
  label: string;
  group: string;
}

const UNDER = [['EASY', 'EASY 未満'], ['CLEAR', 'CLEAR 未満'], ['HARD', 'HARD 未満'], ['EX-HARD', 'EX-HARD 未満'], ['FULL COMBO', 'フルコンボ未満']] as const;

/** 記録や特徴から自動で作るフォルダ */
export const FOLDERS: readonly FolderOption[] = [
  { id: 'all', label: 'すべて', group: '' },
  { id: 'favorite', label: 'お気に入り', group: '' },
  { id: 'recent', label: `最近${PLAYED_DAYS}日に遊んだ`, group: '最近' },
  { id: 'lamp-up', label: `最近${LAMP_DAYS}日にランプが伸びた`, group: '最近' },
  { id: 'noplay', label: '未プレイ', group: 'これから' },
  ...UNDER.map(([lamp, label]) => ({ id: `under:${lamp}`, label, group: 'これから' })),
  ...BMS_LAMPS.map((l) => ({ id: `lamp:${l}`, label: l, group: 'ランプ' })),
  ...DJ_LEVELS.map((l) => ({ id: `dj:${l}`, label: l, group: 'スコアランク' })),
  ...BMS_RADAR_AXES.map((a) => ({ id: `trait:${a}`, label: `${BMS_AXIS_LABELS[a]}が多い（上位${TRAIT_SHARE * 100}%）`, group: '特徴' })),
];

export const djOf = (r: ChartRecord): DjLevel | null => (r.scoreRate === null ? null : computeDjLevel(r.scoreRate));

/** フォルダに入る譜面だけにする。「上位○%」は、渡した一覧の中で決める */
export function inFolder<T extends SelectItem>(items: readonly T[], folder: FolderId, now: number): T[] {
  const [kind, value] = folder.split(':');
  const within = (at: number | null, days: number) => at !== null && now - at <= days * DAY_MS;
  if (kind === 'trait') {
    const axis = value as BmsRadarAxis;
    const values = items.flatMap((i) => (i.radar && i.radar[axis] > 0 ? [i.radar[axis]] : [])).sort((a, b) => b - a);
    if (values.length === 0) return [];
    const border = values[Math.max(0, Math.ceil(values.length * TRAIT_SHARE) - 1)];
    return items.filter((i) => i.radar !== null && i.radar[axis] >= border);
  }
  const test: Record<string, (i: T) => boolean> = {
    all: () => true,
    favorite: (i) => i.favorite,
    recent: (i) => within(i.record.lastPlayedAt, PLAYED_DAYS),
    'lamp-up': (i) => within(i.record.lampAt, LAMP_DAYS),
    noplay: (i) => i.record.lamp === 'NO PLAY',
    under: (i) => lampRank(i.record.lamp) < lampRank(value as BmsLamp),
    lamp: (i) => i.record.lamp === value,
    dj: (i) => djOf(i.record) === value,
  };
  return items.filter(test[kind] ?? test.all);
}

export const SORTS = { default: '標準', title: '曲名', lamp: 'ランプ', score: 'スコア', bp: 'BP', recent: '最近遊んだ順', count: '回数' } as const;
export type SortId = keyof typeof SORTS;

/** 記録のない譜面は、どの並べ方でも後ろに置く */
export function sortItems<T extends SelectItem>(items: readonly T[], sort: SortId): T[] {
  const byTitle = (a: T, b: T) => a.title.localeCompare(b.title, 'ja');
  const by = (value: (r: ChartRecord) => number | null) => (a: T, b: T) => {
    const [x, y] = [value(a.record), value(b.record)];
    if (x === null || y === null) return x === y ? byTitle(a, b) : x === null ? 1 : -1;
    return y - x || byTitle(a, b);
  };
  const compare: Record<Exclude<SortId, 'default'>, (a: T, b: T) => number> = {
    title: byTitle,
    lamp: by((r) => (r.lamp === 'NO PLAY' ? null : lampRank(r.lamp))),
    score: by((r) => r.scoreRate),
    bp: by((r) => (r.bp === null ? null : -r.bp)),
    recent: by((r) => r.lastPlayedAt),
    count: by((r) => r.playCount || null),
  };
  return sort === 'default' ? [...items] : [...items].sort(compare[sort]);
}

export interface Share {
  id: FolderId;
  label: string;
  count: number;
}

/** 一覧の内訳。強いほうから並べる */
export function distribution(items: readonly SelectItem[], by: 'lamp' | 'dj'): Share[] {
  const count = (test: (i: SelectItem) => boolean) => items.filter(test).length;
  if (by === 'lamp') return [...BMS_LAMPS].reverse().map((l) => ({ id: `lamp:${l}`, label: l, count: count((i) => i.record.lamp === l) }));
  return [
    ...DJ_LEVELS.map((l) => ({ id: `dj:${l}`, label: l, count: count((i) => djOf(i.record) === l) })),
    { id: 'dj:', label: '記録なし', count: count((i) => djOf(i.record) === null) },
  ];
}
