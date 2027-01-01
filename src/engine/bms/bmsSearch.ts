import { songTitle } from './songLink';

/**
 * BMS SEARCH（bmssearch.net）の公開 API から、作品の配布先を引く（LINK-009）。
 * 鍵はいらない。公式の案内は「良識の範囲でご利用ください」なので、利用者が1曲を選んだときだけ、3回まで聞く
 */
const API = 'https://api.bmssearch.net/v1';

export interface Work {
  title: string;
  artist: string;
  downloads: { url: string; note: string }[];
}
type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const linksOf = (v: unknown): { url: string; note: string }[] =>
  (Array.isArray(v) ? v : []).filter(isObject).flatMap((l) => (/^https?:\/\//i.test(text(l.url)) ? [{ url: text(l.url).trim(), note: text(l.description) }] : []));

/** http と https、引数の順のちがいを同じとみなす */
const place = (url: string): string => {
  try {
    const u = new URL(url);
    u.searchParams.sort();
    return `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/$/, '')}?${u.searchParams}`.toLowerCase();
  } catch {
    return url;
  }
};

const words = (artist: string): string[] => artist.normalize('NFKC').toLowerCase().split(/[\s/／,、&()[\]:：.]+|\bobj\b|\bbga\b|\bfeat\b/).filter((w) => w.length > 1);

/** 見出しの後ろの [HARD] などを除いた、検索に使う曲名 */
export const searchTitle = (title: string): string => title.replace(/\s*(\[[^\]]*\]|【[^】]*】|\([^)]*\))\s*$/, '').trim() || title;

interface Wanted {
  title: string;
  artist: string;
  md5: string;
  sha256: string;
  url: string;
}

/** 検索の答えから、同じ作品だと言えるものを選ぶ。表のリンクと同じ場所を載せているか、曲名と作者の両方が合うもの */
export function sameWork(list: unknown, want: Pick<Wanted, 'title' | 'artist' | 'url'>): Work | null {
  const works = (Array.isArray(list) ? list : []).filter(isObject).map((w) => ({
    title: text(w.title), artist: text(w.artist), downloads: linksOf(w.downloads), related: linksOf(w.relatedLinks),
  }));
  const at = want.url && place(want.url);
  const linked = at ? works.find((w) => [...w.related, ...w.downloads].some((l) => place(l.url) === at)) : undefined;
  const mine = words(want.artist);
  const named = works.filter((w) => songTitle(w.title) === songTitle(want.title) && words(w.artist).some((a) => mine.includes(a)));
  const found = linked ?? (named.length === 1 ? named[0] : undefined);
  return found ? { title: found.title, artist: found.artist, downloads: found.downloads } : null;
}

/** 映像だけの配布は後ろへ、ogg を先に */
const order = ({ url, note }: { url: string; note: string }): number => {
  const all = `${url} ${note}`;
  return (/bga|movie|video|映像|動画/i.test(all) ? 2 : 0) + (/ogg/i.test(all) ? -1 : 0);
};

export async function findWork(want: Wanted, getText: (url: string) => Promise<string>): Promise<Work | null> {
  const ask = async (path: string): Promise<unknown> => JSON.parse(await getText(API + path));
  const chart = want.md5 ? `/patterns/${want.md5}` : want.sha256 && `/patterns/sha256/${want.sha256}`;
  const search = ask(`/bmses/search?title=${encodeURIComponent(searchTitle(want.title))}&limit=20`).then((r) => sameWork(r, want), () => null);
  // 譜面が作品に結び付いていれば、そちらが確か
  const known = chart ? await ask(chart).catch(() => null) : null;
  const id = isObject(known) && isObject(known.bms) ? text(known.bms.id) : '';
  const work = id ? await ask(`/bmses/${encodeURIComponent(id)}`).catch(() => null) : null;
  const found = isObject(work) ? { title: text(work.title), artist: text(work.artist), downloads: linksOf(work.downloads) } : await search;
  return found && { ...found, downloads: [...found.downloads].sort((a, b) => order(a) - order(b)) };
}
