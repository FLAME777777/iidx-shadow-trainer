import { kindOf, readZip, safePath } from './archive';
import { isBmsFileName, readBmsSong } from './bmsFile';
import { decodeBms, parseBms } from './parseBms';
import { isSoundName, locate } from './soundFiles';
import type { StoredChart, StoredFile } from './songStore';

/** ページの中で見つけた、曲の書庫らしいリンク */
export interface PageLink {
  url: string;
  text: string;
  /** そのまま読めそうか。false は、ブラウザで開くしかない場所 */
  direct: boolean;
}

const ARCHIVE = /\.(zip|rar|7z|lzh)$/i;
const CHART = /\.(bms|bme|bml)$/i;
/** ログイン・確認の画面・専用の仕組みが要る所。読みに行かず、ブラウザで開いてもらう */
const BY_HAND = /(^|\.)(mega\.nz|mega\.co\.nz|mediafire\.com|onedrive\.live\.com|skydrive\.live\.com|1drv\.ms|axfc\.net|getuploader\.com|gigafile\.nu|firestorage\.jp)$/i;
const DRIVE = /(^|\.)(drive|docs)\.google\.com$/i;
const DROPBOX = /(^|\.)dropbox\.com$/i;

const parse = (url: string, base?: string): URL | null => {
  try {
    const u = new URL(url, base);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u : null;
  } catch {
    return null;
  }
};

const driveId = (u: URL): string | null => (DRIVE.test(u.hostname) ? (/\/file\/d\/([\w-]+)/.exec(u.pathname)?.[1] ?? u.searchParams.get('id')) : null);

/** 貼られたリンクを、ファイルそのものを指す書き方に直す。公開されている書き方だけを使い、確認の画面は飛ばさない */
export function directUrl(text: string): string {
  const u = parse(text.trim());
  if (!u) throw new Error('http か https のリンクを入れてください');
  if (DROPBOX.test(u.hostname)) u.searchParams.set('dl', '1');
  const id = driveId(u);
  if (id) return `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`;
  return u.href;
}

export const isDrive = (url: string): boolean => DRIVE.test(parse(url)?.hostname ?? '');
export const mustOpenByHand = (url: string): boolean => BY_HAND.test(parse(url)?.hostname ?? '');

const plain = (html: string): string => html.replace(/<[^>]*>/g, ' ').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&nbsp;', ' ').replace(/\s+/g, ' ').trim();

/** 配布ページから、書庫のリンクと、よく使われる置き場所へのリンクを抜き出す。その先は、利用者が選んだものだけを読む */
export function pageLinks(html: string, pageUrl: string): PageLink[] {
  const found = new Map<string, PageLink>();
  const add = (raw: string, text: string) => {
    const u = parse(raw.replaceAll('&amp;', '&').trim(), pageUrl);
    if (!u) return;
    u.hash = '';
    const file = ARCHIVE.test(u.pathname) || CHART.test(u.pathname) || ARCHIVE.test(u.search);
    const place = driveId(u) !== null || DROPBOX.test(u.hostname) || /(^|\.)dropboxusercontent\.com$/i.test(u.hostname);
    const byHand = BY_HAND.test(u.hostname) || (DRIVE.test(u.hostname) && u.pathname.includes('/folders/'));
    if ((!file && !place && !byHand) || found.has(u.href)) return;
    found.set(u.href, { url: u.href, text: text.slice(0, 80) || u.href, direct: !byHand });
  };
  for (const m of html.matchAll(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi)) add(m[1] ?? m[2] ?? m[3], plain(m[4]));
  // リンクになっていない、文字だけの URL
  for (const m of plain(html).matchAll(/https?:\/\/[\w\-./?%&=~+:;,@!$'()*#]+/g)) add(m[0], '');
  return [...found.values()].sort((a, b) => Number(b.direct) - Number(a.direct)).slice(0, 30);
}

const isWanted = (path: string): boolean => isBmsFileName(path) || isSoundName(path);

export type Opened = { kind: 'page'; html: string } | { kind: 'files'; files: StoredFile[] };

/** 読んだ中身を開く。画像・動画・プログラムは取り出さない */
export async function openArchive(bytes: Uint8Array<ArrayBuffer>, name: string, unpack: ((bytes: Uint8Array<ArrayBuffer>) => Promise<StoredFile[]>) | null): Promise<Opened> {
  const kind = kindOf(bytes);
  if (kind === 'html') return { kind: 'page', html: decodeBms(bytes) };
  if (kind === 'bms') {
    const last = safePath(decodeURIComponentSafe(name.split(/[?#]/)[0].split('/').at(-1) ?? '')) ?? 'chart.bms';
    return { kind: 'files', files: [{ path: isBmsFileName(last) ? last : `${last}.bms`, bytes }] };
  }
  if (kind === 'other') throw new Error('BMS でも、開ける書庫（zip・rar・7z・lzh）でもありません');
  if (kind === 'zip') return { kind: 'files', files: await readZip(bytes, isWanted) };
  if (!unpack) throw new Error(`${kind} は、ブラウザでは開けません。手元で展開して「フォルダを読み込む」を使うか、PC版で開いてください`);
  const files = (await unpack(bytes)).flatMap((f) => {
    const path = safePath(f.path);
    return path !== null && isWanted(path) && f.bytes.length > 0 ? [{ path, bytes: f.bytes }] : [];
  });
  return { kind: 'files', files };
}

const decodeURIComponentSafe = (text: string): string => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** 7鍵として読める譜面だけを並べる */
export async function chartsIn(files: readonly StoredFile[]): Promise<StoredChart[]> {
  const out: StoredChart[] = [];
  for (const { path, bytes } of files) {
    if (!isBmsFileName(path)) continue;
    if (!playable(bytes)) continue;
    try {
      const { md5, title, artist, level } = await readBmsSong({ name: path.slice(path.lastIndexOf('/') + 1), path, arrayBuffer: () => Promise.resolve(bytes.buffer) });
      if (!out.some((c) => c.md5 === md5)) out.push({ md5, title, artist, level, path });
    } catch {
      // 見出しを読めない譜面
    }
  }
  return out;
}

const playable = (bytes: Uint8Array): boolean => {
  try {
    return parseBms(decodeBms(bytes)).notes.length > 0;
  } catch {
    // 7鍵でない譜面
    return false;
  }
};

const stem = (path: string): string => path.toLowerCase().replace(/\.[^./]*$/, '');

/** 譜面が鳴らす音のうち、そのフォルダに置いたときに見つかる割合 */
export function soundShare(chart: Uint8Array, folder: string, files: readonly StoredFile[]): number {
  const names = [...parseBms(decodeBms(chart)).sound.files.values()];
  if (names.length === 0) return 0;
  // 書庫の一番上に置かれた曲でも同じに扱えるよう、1段下げて比べる
  const have = new Set(files.filter((f) => isSoundName(f.path)).map((f) => stem(`top/${f.path}`)));
  return names.filter((n) => have.has(locate(folder ? `top/${folder}` : 'top', n) ?? '')).length / names.length;
}

/** 差分の譜面を、元の曲の音のあるフォルダへ入れる。半分以上の音が合う所がなければ null */
export function joinDiff(base: readonly StoredFile[], diff: readonly StoredFile[]): StoredFile[] | null {
  const charts = diff.filter((f) => isBmsFileName(f.path) && playable(f.bytes));
  if (charts.length === 0) return null;
  const folders = [...new Set(base.filter((f) => isSoundName(f.path)).map((f) => f.path.slice(0, Math.max(0, f.path.lastIndexOf('/')))))];
  const added: StoredFile[] = [];
  for (const chart of charts) {
    const best = folders.map((folder) => ({ folder, share: soundShare(chart.bytes, folder.toLowerCase(), base) })).sort((a, b) => b.share - a.share)[0];
    if (!best || best.share < 0.5) return null;
    const name = chart.path.slice(chart.path.lastIndexOf('/') + 1);
    const at = (n: string) => (best.folder ? `${best.folder}/${n}` : n);
    // 同じ名前の別の譜面があっても、消さない
    const taken = [...base, ...added].some((f) => f.path.toLowerCase() === at(name).toLowerCase());
    added.push({ path: at(taken ? `diff-${added.length + 1}-${name}` : name), bytes: chart.bytes });
  }
  // 差分に付いている追加の音
  const extra = added.length > 0 ? diff.filter((f) => isSoundName(f.path)).map((f) => ({ path: `${folderOfCase(added[0].path)}${f.path.slice(f.path.lastIndexOf('/') + 1)}`, bytes: f.bytes })) : [];
  const have = new Set([...base, ...added].map((f) => f.path.toLowerCase()));
  return [...base, ...added, ...extra.filter((f) => !have.has(f.path.toLowerCase()))];
}

const folderOfCase = (path: string): string => path.slice(0, path.lastIndexOf('/') + 1);
