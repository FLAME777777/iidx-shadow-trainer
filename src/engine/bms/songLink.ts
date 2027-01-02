import { kindOf, readZip, safePath } from './archive';
import { isBmsFileName, readBmsSong } from './bmsFile';
import { decodeBms, parseBms } from './parseBms';
import { isOldMovieName, isSongFileName, isSoundName, locate } from './soundFiles';
import type { StoredChart, StoredFile } from './songStore';

/** ページの中で見つけた、曲の書庫らしいリンク */
export interface PageLink {
  url: string;
  text: string;
  /** リンクのすぐ前に書いてある文。前のリンクとの境は「|」。曲名と照らすのに使う */
  near: string;
  /** リンクのすぐ後ろに書いてある文。「DL 曲名」と並べるページのため */
  tail: string;
  /** そのまま読めそうか。false は、ブラウザで開くしかない場所 */
  direct: boolean;
}

const ARCHIVE = /\.(zip|rar|7z|lzh)$/i;
const CHART = /\.(bms|bme|bml)$/i;
/** ログイン・確認の画面・専用の仕組みが要る所。読みに行かず、ブラウザで開いてもらう */
const BY_HAND = /(^|\.)(mega\.nz|mega\.co\.nz|mediafire\.com|onedrive\.live\.com|skydrive\.live\.com|1drv\.ms|axfc\.net|getuploader\.com|gigafile\.nu|firestorage\.jp|bowlroll\.net|box\.com|pcloud\.link|icloud\.com)$/i;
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
  // 終わった公開フォルダ（/u/…）は、難易度表も使っている写しから読む
  if (/^dl\.dropbox(usercontent)?\.com$/i.test(u.hostname) && u.pathname.startsWith('/u/')) return `https://dropbox.bms.ms${u.pathname}`;
  if (DROPBOX.test(u.hostname)) u.searchParams.set('dl', '1');
  // 保存庫は、そのままだと案内のページで包んで返す。中身だけを返す書き方にする
  if (/^web\.archive\.org$/i.test(u.hostname)) return u.href.replace(/^http:/i, 'https:').replace(/(\/web\/\d{4,14})(?:[a-z]{2}_)?\//i, '$1id_/');
  const id = driveId(u);
  if (id) return `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`;
  return u.href;
}

export const isDrive = (url: string): boolean => DRIVE.test(parse(url)?.hostname ?? '');
export const mustOpenByHand = (url: string): boolean => BY_HAND.test(parse(url)?.hostname ?? '');

const plain = (html: string): string => html.replace(/<[^>]*>/g, ' ').replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&nbsp;', ' ').replace(/\s+/g, ' ').trim();

/** 前の文を取る長さ（タグを含む） */
const NEAR = 1500;

/** 配布ページから、書庫のリンクと、よく使われる置き場所へのリンクを抜き出す。その先は、利用者が選んだものだけを読む */
export function pageLinks(html: string, pageUrl: string): PageLink[] {
  const found = new Map<string, PageLink>();
  const add = (raw: string, text: string, at: number, end = at) => {
    const u = parse(raw.replaceAll('&amp;', '&').trim(), pageUrl);
    if (!u) return;
    u.hash = '';
    const file = ARCHIVE.test(u.pathname) || CHART.test(u.pathname) || ARCHIVE.test(u.search);
    const place = driveId(u) !== null || DROPBOX.test(u.hostname) || /(^|\.)dropboxusercontent\.com$/i.test(u.hostname);
    const byHand = BY_HAND.test(u.hostname) || (DRIVE.test(u.hostname) && u.pathname.includes('/folders/'));
    if ((!file && !place && !byHand) || found.has(u.href)) return;
    found.set(u.href, { url: u.href, text: text.slice(0, 80) || u.href, near: plain(html.slice(Math.max(0, at - NEAR), at).replace(/<\/a>/gi, ' | ')).slice(-300), tail: end === at ? '' : plain(html.slice(end, end + NEAR).split(/<a\b|<\/li|<\/tr|<br|<\/p|<\/div|<h\d/i)[0]).slice(0, 80), direct: !byHand });
  };
  for (const m of html.matchAll(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi)) add(m[1] ?? m[2] ?? m[3], plain(m[4]), m.index, m.index + m[0].length);
  // ボタンや地図の形のリンク
  for (const m of html.matchAll(/<(?:area|button|form|input|div|span)\b[^>]*?\b(?:href|action|data-href|data-url|onclick)\s*=\s*("[^"]*"|'[^']*')[^>]*>/gi)) {
    const raw = m[1].slice(1, -1);
    add(/['"(]((?:https?:)?[^'"()\s]+)['")]/.exec(raw)?.[1] ?? raw, '', m.index);
  }
  // リンクになっていない、文字だけの URL。先頭の h を抜いた書き方（ttp://）もある
  // タグを同じ長さの空白にして、文に書かれたアドレスを位置ごと拾う
  const words = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]*>/gi, (t) => ' '.repeat(t.length));
  for (const m of words.matchAll(/h?ttps?:\/\/[\w\-./?%&=~+:;,@!$'()*#]+/g)) add((m[0].startsWith('h') ? m[0] : `h${m[0]}`).replaceAll('&amp;', '&'), '', m.index);
  return [...found.values()].sort((a, b) => Number(b.direct) - Number(a.direct)).slice(0, 300);
}

/** 枠（frame）や自動の転送だけのページが、中身として指す場所 */
export function innerPages(html: string, pageUrl: string): string[] {
  const at = (tag: string, name: string) => new RegExp(`${name}\\s*=\\s*["']?([^"'\\s>]+)`, 'i').exec(tag)?.[1];
  const found = [...html.matchAll(/<frame\b[^>]*>/gi)].map((m) => at(m[0], 'src'));
  const beside = new Set([...html.matchAll(/<iframe\b[^>]*>/gi)].map((m) => at(m[0], 'src')));
  for (const [tag] of html.matchAll(/<meta\b[^>]*http-equiv\s*=\s*["']?refresh[^>]*>/gi)) found.push(at(tag, 'url'));
  const { hostname } = new URL(pageUrl);
  const small = plain(html.replace(/<(script|style|title)[\s\S]*?<\/\1>/gi, '')).length < 200;
  if (small) for (const m of html.matchAll(/location(?:\.href)?\s*=\s*["']([^"']+)["']|location\.replace\(\s*["']([^"']+)["']/gi)) found.push(m[1] ?? m[2]);
  return [...new Set([...found, ...beside].flatMap((raw) => {
    const u = raw ? parse(raw.replaceAll('&amp;', '&'), pageUrl) : null;
    // 広告の枠は読まない。転送だけのページと、枠だけのページは、別の場所を指していても開く
    return u && u.href !== pageUrl && (u.hostname === hostname || (small && !beside.has(raw))) ? [u.href] : [];
  }))].slice(0, 3);
}

/** 配布ページの先として開かない、投稿や販売の場所 */
const ELSEWHERE = /(^|\.)(twitter\.com|x\.com|youtube\.com|youtu\.be|nicovideo\.jp|nico\.ms|soundcloud\.com|facebook\.com|amazon\.co\.jp|bandcamp\.com|booth\.pm)$/i;

/** 書庫のリンクがないページから、次に開くページ。曲名のリンクか、「ダウンロード」と書かれたもの。同じ配布元のものを先にする */
export function nextPages(html: string, pageUrl: string, title: string): string[] {
  const want = songTitle(title);
  const { hostname } = new URL(pageUrl);
  const found: { url: string; score: number }[] = [];
  for (const m of html.matchAll(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi)) {
    const u = parse((m[1] ?? m[2] ?? m[3]).replaceAll('&amp;', '&').trim(), pageUrl);
    if (!u || ELSEWHERE.test(u.hostname)) continue;
    u.hash = '';
    if (u.href === pageUrl.split('#')[0] || /\.(jpe?g|png|gif|mp3|wav|ogg|css|js|pdf|txt)$/i.test(u.pathname)) continue;
    const text = plain(m[4]);
    const named = want.length > 1 && squash(text).includes(want);
    if (named || /^(download|dl|ダウンロード|bms)s?$/i.test(text)) found.push({ url: u.href, score: (named ? 1 : 0) + (u.hostname === hostname ? 2 : 0) });
  }
  return [...new Set(found.sort((a, b) => b.score - a.score).map((f) => f.url))].slice(0, 2);
}

/** 「移転しました」と書かれたページの、移転先。すぐ前の文に書かれているリンクだけを見る */
export function movedTo(html: string, pageUrl: string): string | null {
  for (const m of html.matchAll(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi)) {
    const u = parse((m[1] ?? m[2] ?? m[3]).replaceAll('&amp;', '&').trim(), pageUrl);
    if (!u || ELSEWHERE.test(u.hostname) || u.hostname === new URL(pageUrl).hostname) continue;
    const before = plain(html.slice(Math.max(0, m.index - 300), m.index).replace(/^[^<]*>/, ''));
    if (/移転|引っ?越|has moved/i.test(`${before.slice(-60)} ${plain(m[4])}`)) return u.href;
  }
  return null;
}

/** Google Drive の「大きくてウイルスを調べられない」という確認の画面。利用者が続けると決めたときに開く場所を返す */
export function driveQuestion(html: string): { name: string; url: string } | null {
  const form = /<form\b[^>]*id="download-form"[^>]*>([\s\S]*?)<\/form>/i.exec(html);
  const action = form && /action="([^"]+)"/i.exec(form[0])?.[1];
  const u = action ? parse(action.replaceAll('&amp;', '&')) : null;
  if (!u || !/(^|\.)google(usercontent)?\.com$/i.test(u.hostname)) return null;
  for (const [tag] of form![1].matchAll(/<input\b[^>]*type="hidden"[^>]*>/gi)) {
    const name = /name="([^"]*)"/i.exec(tag)?.[1];
    if (name) u.searchParams.set(name, plain(/value="([^"]*)"/i.exec(tag)?.[1] ?? ''));
  }
  return { name: plain(/<span class="uc-name-size">([\s\S]*?)<\/span>/i.exec(html)?.[1] ?? ''), url: u.href };
}

const squash = (s: string): string => s.normalize('NFKC').toLowerCase().replace(/[\s_\-‐－~〜～.,!?'"’・:;/\\()[\]【】（）「」『』<>|+&%#@*=]/g, '');
/** 難易度名を除いた曲名。「Aria [ANOTHER]」と「Aria (7keys)」は同じ曲とみなす */
export const songTitle = (title: string): string => {
  const cut = title.replace(/\s*(\[[^\]]*\]|\([^)]*\)|（[^）]*）|【[^】]*】|<[^>]*>|-[^-]+-|～[^～]+～)\s*$/, '').trim();
  return squash(cut) || squash(title);
};

/** 曲名と、～ ～ や - - で添えた副題。「華獄 ～kagoku～」のファイル名は「kagoku」だけのことがある */
const songNames = (title: string): string[] => {
  const side = /(?:-([^-]+)-|[～〜~]([^～〜~]+)[～〜~])\s*$/.exec(title.replace(/\s*(\[[^\]]*\]|\([^)]*\))\s*$/, ''));
  const name = squash(side?.[1] ?? side?.[2] ?? '');
  const isLevel = /^(beginner|light|normal|hyper|another|insane|extra|hard|easy|black|leggendaria|spn|sph|spa|[57]keys?|.*(mix|ver|version|edit))$/.test(name);
  return [songTitle(title), ...(name.length >= 4 && !isLevel ? [name] : [])].filter((n) => n.length > 1);
};

/** 1曲だけを紹介するページか。イベントの作品ページか、ページの題に曲名があるもの */
export const isOneSong = (html: string, url: string, title: string): boolean => {
  const want = songTitle(title);
  const head = squash(plain(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? ''));
  return /[?&]action=More_def\b/.test(url) || (want.length > 1 && head.includes(want));
};

const readable = (url: string): string => {
  try {
    return decodeURIComponent(url);
  } catch {
    return url;
  }
};
/** 映像だけの書庫らしいもの。曲の音は入っていない */
export const isMovieOnly = ({ url, text, tail }: PageLink): boolean => /bga|movie|video|mpe?g|wmv|mp4|動画|映像/i.test(`${text} ${readable(url)} ${tail}`);

/** 候補から選んでもらうときの名前。「DL」だけでは見分けられないので、ファイル名と後ろの文を添える */
export function linkLabel({ url, text, tail }: PageLink): string {
  const u = new URL(url);
  const file = readable(u.pathname).split('/').at(-1)!;
  return [text === url ? '' : text, tail, ARCHIVE.test(file) ? `（${file}）` : `（${u.hostname}）`].filter(Boolean).join(' ');
}

/**
 * ページの候補を、ほしい曲らしい順に並べる。sure は、その曲だと言えそうなもの。
 * 曲がいくつも並ぶページで、関係のない曲を次々に落とさないために使う
 */
export function rankLinks(links: readonly PageLink[], title: string, { isDiff = false, oneSong = false } = {}): { link: PageLink; sure: boolean }[] {
  const direct = links.filter((l) => l.direct);
  const wants = songNames(title);
  const scored = direct.map((link, i) => {
    const name = squash(`${link.text} ${readable(link.url)} ${link.tail}`);
    const named = wants.some((w) => name.includes(w));
    const near = squash(link.near);
    const nearby = wants.some((w) => near.includes(w));
    const words = `${link.text} ${readable(link.url)} ${link.tail} ${link.near.split('|').at(-1)!.slice(-40)}`;
    // 映像だけの書庫と、差分だけの書庫は後ろへ。同じ曲なら、小さい ogg を先に
    const extra = (/bga|movie|video|mpe?g|wmv|mp4|動画|映像/i.test(words) ? -3 : 0) + (!isDiff && /差分|sabun/i.test(words) ? -2 : 0) + (/ogg/i.test(words) ? 1 : 0);
    return { link, sure: named || nearby || oneSong || direct.length <= 3, score: (named ? 8 : nearby ? 4 : 0) + extra, i };
  });
  return scored.sort((a, b) => b.score - a.score || a.i - b.i).map(({ link, sure }) => ({ link, sure }));
}

/** ページの文字。書かれた文字コードに従い、なければ中身から見分ける */
export function decodePage(bytes: Uint8Array): string {
  const name = /charset\s*=\s*["']?([\w-]+)/i.exec(new TextDecoder('latin1').decode(bytes.subarray(0, 4096)))?.[1];
  try {
    if (name && !/shift|sjis|utf-?8/i.test(name)) return new TextDecoder(name).decode(bytes);
  } catch {
    // 知らない名前
  }
  return decodeBms(bytes);
}

/** 旧い映像は、しまうときに変換するか、捨てる（storedSongs の addSong） */
const isWanted = (path: string): boolean => isBmsFileName(path) || isSongFileName(path) || isOldMovieName(path);

export type Opened = { kind: 'page'; html: string } | { kind: 'files'; files: StoredFile[] };

/** 読んだ中身を開く。譜面・音・絵・再生できる映像だけを取り出す */
export async function openArchive(bytes: Uint8Array<ArrayBuffer>, name: string, unpack: ((bytes: Uint8Array<ArrayBuffer>) => Promise<StoredFile[]>) | null): Promise<Opened> {
  const kind = kindOf(bytes);
  if (kind === 'html') return { kind: 'page', html: decodePage(bytes) };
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
