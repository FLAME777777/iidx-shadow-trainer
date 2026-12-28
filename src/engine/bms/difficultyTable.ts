/**
 * BMS の難易度表。表のページ（meta の bmstable）→ ヘッダ JSON → 譜面一覧 JSON の順にたどる、広く使われている形式。
 * 表の中身はアプリに同梱せず、利用者の端末が公開元から読む。
 */
export interface TableEntry {
  level: string;
  title: string;
  artist: string;
  md5: string;
  sha256: string;
  url: string;
  urlDiff: string;
}

export interface DifficultyTable {
  /** 読み込み元。ファイルから読んだ表は file: で始まる */
  source: string;
  name: string;
  symbol: string;
  /** 易しい順 */
  levels: string[];
  entries: TableEntry[];
  fetchedAt: number;
}

export interface TablePreset {
  name: string;
  symbol: string;
  url: string;
  note: string;
}

/** 初期セットに入れると決めたが、読み込み元の URL をまだ受け取っていない表。url が決まったら DEFAULT_TABLES へ移す */
export type PendingTable = Omit<TablePreset, 'url'>;
export const PENDING_TABLES: readonly PendingTable[] = [
  { name: 'Satellite', symbol: 'sl', note: '読み込み元の URL を準備中' },
  { name: 'Stella', symbol: 'st', note: '読み込み元の URL を準備中' },
];

/** 初回に自動で読む表。ブラウザから直接読めることを確かめたものだけ。選び方は docs/bms-tables.md */
export const DEFAULT_TABLES: readonly TablePreset[] = [
  { name: '通常難易度表', symbol: '☆', url: 'https://darksabun.github.io/table/archive/normal1/header.json', note: '第1期の保存版' },
  { name: '発狂BMS難易度表', symbol: '★', url: 'https://darksabun.github.io/table/archive/insane1/header.json', note: '第1期の保存版' },
  { name: 'NEW GENERATION 通常難易度表', symbol: '▽', url: 'https://rattoto10.github.io/second_table/header.json', note: '第2期' },
  { name: 'NEW GENERATION 発狂難易度表', symbol: '▼', url: 'https://rattoto10.github.io/second_table/insane_header.json', note: '第2期' },
  { name: '第3期 Overjoy', symbol: '★★', url: 'https://rattoto10.github.io/second_table/overjoy_header.json', note: '発狂より上' },
  { name: 'Luminous', symbol: 'ln', url: 'https://ladymade-star.github.io/luminous/', note: 'LN 専門' },
];

/** 自動では読めない表。理由と、代わりの入れ方を画面で案内する */
export const MANUAL_TABLES: readonly TablePreset[] = [
  {
    name: 'LN難易度表', symbol: '◆', url: 'http://flowermaster.web.fc2.com/lrnanido/gla/LN.html',
    note: '公開元の都合でブラウザから直接は読めません。段は Luminous の ln と同じです',
  },
];

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');
const hash = (v: unknown, length: number): string => {
  const s = text(v).toLowerCase();
  return s.length === length && /^[0-9a-f]+$/.test(s) ? s : '';
};
/** 表は他人が書いた文書なので、リンクは http(s) だけを通す */
const link = (v: unknown): string => (/^https?:\/\//i.test(text(v)) ? text(v) : '');

/** 数字の段は数の順、それ以外は後ろへ */
function compareLevels(a: string, b: string): number {
  const [x, y] = [Number.parseFloat(a), Number.parseFloat(b)];
  if (Number.isNaN(x) || Number.isNaN(y)) return Number(Number.isNaN(x)) - Number(Number.isNaN(y)) || a.localeCompare(b);
  return x - y || a.localeCompare(b);
}

export function buildTable(source: string, header: unknown, data: unknown, fetchedAt: number): DifficultyTable {
  if (!isObject(header) || !Array.isArray(data)) throw new Error('難易度表の形式ではありません');
  const entries = data.filter(isObject).map((row): TableEntry => ({
    level: text(row.level),
    title: text(row.title) || '（曲名なし）',
    artist: text(row.artist),
    md5: hash(row.md5, 32),
    sha256: hash(row.sha256, 64),
    url: link(row.url),
    urlDiff: link(row.url_diff),
  })).filter((e) => e.level !== '');
  if (entries.length === 0) throw new Error('譜面が1つも載っていません');
  const order = Array.isArray(header.level_order) ? header.level_order.map(text) : [];
  const used = new Set(entries.map((e) => e.level));
  const known = order.filter((l) => used.has(l));
  const rest = [...used].filter((l) => !known.includes(l)).sort(compareLevels);
  return {
    source,
    name: text(header.name) || source,
    symbol: text(header.symbol),
    levels: [...known, ...rest],
    entries,
    fetchedAt,
  };
}

/** HTML から bmstable の指す先を読む */
export function headerUrlOf(html: string, pageUrl: string): string | null {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    if (!/name\s*=\s*["']?bmstable["'\s/>]/i.test(tag)) continue;
    const content = /content\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    const target = content?.[1] ?? content?.[2] ?? content?.[3];
    if (target) return new URL(target, pageUrl).href;
  }
  return null;
}

export type FetchText = (url: string) => Promise<string>;

const TIMEOUT_MS = 30_000;

const browserFetch: FetchText = async (url) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
};

const parseJson = (source: string): unknown => JSON.parse(source.replace(/^\uFEFF/, ''));

export async function loadTable(url: string, fetchText: FetchText = browserFetch, now = Date.now()): Promise<DifficultyTable> {
  if (!/^https?:\/\//i.test(url)) throw new Error('http または https の URL を入れてください');
  const get = async (target: string) => {
    try {
      return await fetchText(target);
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      if (reason.startsWith('HTTP ')) throw new Error(`公開元が ${reason} を返しました`, { cause: e });
      throw new Error('読み込めませんでした。通信が切れているか、公開元がほかのサイトからの読み込みを許可していません', { cause: e });
    }
  };
  const first = await get(url);
  let headerUrl = url;
  let headerText = first;
  if (!/^\uFEFF?\s*[{[]/.test(first)) {
    const found = headerUrlOf(first, url);
    if (!found) throw new Error('このページには難易度表の情報（bmstable）がありません');
    headerUrl = found;
    headerText = await get(found);
  }
  const header = parseJson(headerText);
  // 譜面一覧が複数に分かれている表もある
  const parts = (isObject(header) && Array.isArray(header.data_url) ? header.data_url : [isObject(header) && header.data_url]).map(text).filter(Boolean);
  if (parts.length === 0) throw new Error('難易度表のヘッダではありません');
  const data: unknown[] = [];
  for (const part of parts) {
    const rows = parseJson(await get(new URL(part, headerUrl).href));
    if (!Array.isArray(rows)) throw new Error('難易度表の形式ではありません');
    data.push(...rows);
  }
  return buildTable(url, header, data, now);
}

/** 保存しておいた JSON（ヘッダと譜面一覧の2つ、順不同）から読む */
export function tableFromFiles(files: readonly { name: string; text: string }[], now = Date.now()): DifficultyTable {
  const parsed = files.map((f) => ({ name: f.name, json: parseJson(f.text) }));
  const data = parsed.find((p) => Array.isArray(p.json));
  if (!data) throw new Error('譜面一覧の JSON（score.json など）を選んでください');
  const header = parsed.find((p) => isObject(p.json));
  return buildTable(`file:${data.name}`, header?.json ?? { name: data.name.replace(/\.json$/i, '') }, data.json, now);
}
