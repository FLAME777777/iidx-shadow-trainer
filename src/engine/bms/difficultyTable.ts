import { coursesOf } from '../course';
import type { Course } from '../course';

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
  /** 段位などのコース。読めるようになる前に保存した表にはない */
  courses?: Course[];
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');
const hash = (v: unknown, length: number): string => {
  const s = text(v).toLowerCase();
  return s.length === length && /^[0-9a-f]+$/.test(s) ? s : '';
};
/** 表は他人が書いた文書なので、リンクは http(s) だけを通す */
const link = (v: unknown): string => (/^https?:\/\//i.test(text(v)) ? text(v) : '');

/** 「sl12」「dl-2」のように、記号まで段に書いてある表の段を分ける。数字で終わらない段は null */
export function splitLevel(level: string): { prefix: string; n: number } | null {
  const m = /^(.*?)(-?\d+(?:\.\d+)?)$/.exec(level);
  return m && { prefix: m[1], n: Number(m[2]) };
}

/** 数字の段は数の順、それ以外は後ろへ。記号付きの段は、譜面の多い記号から */
function sortLevels(levels: string[], entries: readonly TableEntry[]): string[] {
  const sizes = new Map<string, number>();
  for (const e of entries) {
    const prefix = splitLevel(e.level)?.prefix;
    if (prefix !== undefined) sizes.set(prefix, (sizes.get(prefix) ?? 0) + 1);
  }
  return levels.sort((a, b) => {
    const [x, y] = [splitLevel(a), splitLevel(b)];
    if (!x || !y) return Number(!x) - Number(!y) || a.localeCompare(b, 'ja');
    return sizes.get(y.prefix)! - sizes.get(x.prefix)! || x.prefix.localeCompare(y.prefix) || x.n - y.n;
  });
}

export function buildTable(source: string, header: unknown, data: unknown, fetchedAt: number): DifficultyTable {
  if (!isObject(header) || !Array.isArray(data)) throw new Error('難易度表の形式ではありません');
  const entries = data.filter(isObject).map((row): TableEntry => ({
    level: text(row.level),
    title: text(row.title) || '（曲名なし）',
    artist: text(row.artist) || text(row.song_artist),
    md5: hash(row.md5, 32),
    sha256: hash(row.sha256, 64),
    url: link(row.url) || link(row['本体URL']),
    urlDiff: link(row.url_diff) || link(row['差分URL']),
  })).filter((e) => e.level !== '');
  if (entries.length === 0) throw new Error('譜面が1つも載っていません');
  const order = Array.isArray(header.level_order) ? header.level_order.map(text) : [];
  const used = new Set(entries.map((e) => e.level));
  const known = order.filter((l) => used.has(l));
  const rest = sortLevels([...used].filter((l) => !known.includes(l)), entries);
  return {
    source,
    name: text(header.name) || source,
    symbol: text(header.symbol),
    levels: [...known, ...rest],
    entries,
    fetchedAt,
    courses: coursesOf(header),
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
    const body = await get(new URL(part, headerUrl).href);
    if (/^\uFEFF?\s*</.test(body)) throw new Error('公開元が、譜面一覧のかわりにエラーのページを返しました');
    const rows = parseJson(body);
    if (!Array.isArray(rows)) throw new Error('難易度表の形式ではありません');
    // 大きな表を ...rows で渡すと、引数が多すぎて落ちる
    for (const row of rows) data.push(row);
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
