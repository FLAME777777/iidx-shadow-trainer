import { bmsSongs, soundsFor } from './bmsSongs';
import type { BmsSong } from './engine/bms/bmsFile';
import type { DifficultyTable, TableEntry } from './engine/bms/difficultyTable';
import { md5 as md5Of } from './engine/bms/md5';
import { chartsIn, innerPages, isOneSong, joinDiff, mustOpenByHand, pageLinks, rankLinks, songTitle } from './engine/bms/songLink';
import type { PageLink } from './engine/bms/songLink';
import { readStored } from './engine/bms/songStore';
import type { StoredFile } from './engine/bms/songStore';
import { isBmsFileName } from './engine/bms/bmsFile';
import { listTables } from './engine/bms/tableStore';
import { storageKey } from './engine/identity';
import { LiveStore } from './liveStore';
import { storage } from './platform/storage';
import { addSong, checkRoom, inTurn, readLink, sha256Of, storedSongs } from './storedSongs';
import type { OnProgress } from './storedSongs';

/** 難易度表から選んだ、持っていない譜面を、表のリンクから手に入れる（LINK-005〜008） */
export interface TableFetch {
  state: 'waiting' | 'loading' | 'drive' | 'choose' | 'failed';
  text: string;
  done: number;
  total: number | null;
  /** choose では選ぶ候補、failed ではブラウザで開く先 */
  links: PageLink[];
}
type Tables = readonly DifficultyTable[];

export const keyOf = (e: Pick<TableEntry, 'md5' | 'sha256'>): string => e.md5 || e.sha256;
/** 進んでいるものと、失敗したもの。手に入ると消える */
export const tableFetches = new LiveStore<ReadonlyMap<string, TableFetch>>(new Map());

export const percentOf = ({ done, total }: Pick<TableFetch, 'done' | 'total'>): number | null => (total ? Math.min(100, Math.floor((done / total) * 100)) : null);

/** 一覧の行に出す、短い印 */
export function fetchMark(f: TableFetch | undefined): string {
  if (!f) return '';
  const percent = percentOf(f);
  return { waiting: '順番待ち', loading: percent === null ? '取得中' : `取得中 ${percent}%`, drive: '確認待ち', choose: '選んでください', failed: '取得できず' }[f.state];
}

interface Job {
  stop: AbortController;
  promise: Promise<BmsSong>;
  answer: ((value: unknown) => void) | null;
}
const jobs = new Map<string, Job>();

const DRIVE_KEY = storageKey('drive-large-ok');
const driveAllowed = (): boolean => {
  try {
    return storage.getItem(DRIVE_KEY) === 'yes';
  } catch {
    return false;
  }
};

function show(key: string, next: Partial<TableFetch> | null): void {
  const map = new Map(tableFetches.get());
  if (next) map.set(key, { state: 'loading', text: '', done: 0, total: null, links: [], ...next });
  else map.delete(key);
  tableFetches.set(map);
}

/** 手元にある譜面。表に md5 がなければ sha256 で探す */
export function ownedEntry(entry: Pick<TableEntry, 'md5' | 'sha256'>, owned: ReadonlyMap<string, BmsSong> = bmsSongs.get()): BmsSong | undefined {
  if (entry.md5) return owned.get(entry.md5);
  const found = storedSongs.get().filter((s) => s.origin === 'link').flatMap((s) => s.charts).find((c) => c.sha256 && c.sha256 === entry.sha256);
  return found && owned.get(found.md5);
}

export const findEntry = (tables: Tables, md5: string): TableEntry | undefined => {
  const found = tables.flatMap((t) => t.entries.filter((e) => e.md5 === md5));
  return found.find((e) => e.url || e.urlDiff) ?? found[0];
};

/** 元の曲がありそうな場所。同じ譜面・同じ曲名で、ほかの表に書かれたリンクも使う */
export function sourcesOf(entry: TableEntry, tables: Tables): { base: string[]; diff: string[] } {
  const all = tables.flatMap((t) => t.entries);
  const same = all.filter((e) => (entry.md5 !== '' && e.md5 === entry.md5) || (entry.sha256 !== '' && e.sha256 === entry.sha256));
  const title = songTitle(entry.title);
  const known = [entry, ...same];
  const alike = known.some((e) => e.url) ? [] : all.filter((e) => e.url && title.length > 1 && songTitle(e.title) === title);
  const unique = (list: string[]) => [...new Set(list.filter(Boolean))];
  return { base: unique([...known, ...alike].map((e) => e.url)).slice(0, 3), diff: unique(known.map((e) => e.urlDiff)).slice(0, 2) };
}

/** 1ページから、確かめずに続けて落としてよい数。これで見つからなければ、利用者に選んでもらう */
const AUTO_TRIES = 3;

class NotThere extends Error {}

/** entry の譜面を手に入れる。中身が表と同じかは、md5（なければ sha256）で確かめる */
async function obtain(entry: TableEntry, tables: Tables, show: (next: Partial<TableFetch>) => void, stop: AbortSignal, wait: <T>(shown: Partial<TableFetch>) => Promise<T>): Promise<void> {
  checkRoom();
  const { base, diff } = sourcesOf(entry, tables);
  if (base.length + diff.length === 0) throw new Error('この譜面は、難易度表に入手先が書かれていません');
  const byHand: PageLink[] = [];
  const problems: string[] = [];
  const isWanted = async (f: StoredFile) => isBmsFileName(f.path) && (entry.md5 ? md5Of(f.bytes) === entry.md5 : (await sha256Of(f.bytes)) === entry.sha256);
  const wantedIn = async (files: readonly StoredFile[]) => {
    for (const f of files) if (await isWanted(f)) return f;
    return null;
  };
  const ask = async (name: string) => {
    if (driveAllowed()) return true;
    const said = await wait<'yes' | 'always' | null>({ state: 'drive', text: name });
    if (said === 'always') {
      try {
        storage.setItem(DRIVE_KEY, 'yes');
      } catch {
        // 次も聞くだけ
      }
    }
    return said !== null && said !== undefined;
  };

  /** 1つの場所から、good を満たすものを探す。ページなら、中の候補を順に試す */
  const search = async <T>(url: string, what: string, isDiff: boolean, good: (files: StoredFile[]) => Promise<T | null>): Promise<T | null> => {
    const progress: OnProgress = (done, total) => show({ text: what, done, total });
    show({ text: what });
    const page = (at: string): PageLink => ({ url: at, text: '配布元のページ', near: '', tail: '', direct: false });
    if (mustOpenByHand(url)) {
      byHand.push({ ...page(url), text: what });
      problems.push('確認の画面や専用の仕組みがある置き場所なので、直接読めません');
      return null;
    }
    let first;
    try {
      first = await readLink(url, progress, ask, stop);
    } catch (e) {
      if (stop.aborted) throw e;
      byHand.push(page(url));
      problems.push(e instanceof Error ? e.message : String(e));
      return null;
    }
    if (first.opened.kind === 'files') return good(first.opened.files);

    let found = pageLinks(first.opened.html, first.got.url);
    if (found.length === 0) {
      for (const inner of innerPages(first.opened.html, first.got.url)) {
        const next = await readLink(inner, progress, ask, stop).catch(() => null);
        if (next?.opened.kind === 'page') found = [...found, ...pageLinks(next.opened.html, next.got.url)];
      }
    }
    byHand.push(page(first.got.url), ...found.filter((l) => !l.direct));
    if (found.length === 0) problems.push('配布ページの中に、書庫へのリンクが見つかりません');
    else if (found.every((l) => !l.direct)) problems.push('配布ページのリンク先は、直接読めない置き場所です');
    const attempt = async (link: PageLink) => {
      try {
        const { opened } = await readLink(link.url, progress, ask, stop);
        const got = opened.kind === 'files' ? await good(opened.files) : null;
        if (!got) problems.push(opened.kind === 'files' ? '読んだ書庫は、別の曲でした' : 'リンクの先は、書庫ではありませんでした');
        return got;
      } catch (e) {
        if (stop.aborted) throw e;
        problems.push(e instanceof Error ? e.message : String(e));
        return null;
      }
    };
    const ranked = rankLinks(found, entry.title, { isDiff, oneSong: isOneSong(first.opened.html, first.got.url, entry.title) });
    const tried = new Set<string>();
    for (const { link } of ranked.filter((r) => r.sure).slice(0, AUTO_TRIES)) {
      tried.add(link.url);
      const got = await attempt(link);
      if (got) return got;
    }
    // どれか分からないときは、当てずっぽうで落とさず、利用者に選んでもらう
    let rest = ranked.map((r) => r.link).filter((l) => !tried.has(l.url));
    while (rest.length > 0) {
      const picked = await wait<PageLink | null>({ state: 'choose', text: what, links: rest });
      if (!picked) return null;
      const got = await attempt(picked);
      if (got) return got;
      rest = rest.filter((l) => l.url !== picked.url);
    }
    return null;
  };

  let diffFiles: StoredFile[] | null | undefined;
  /** 差分の譜面。同じものを2度は取りに行かない */
  const wantedDiff = async (): Promise<StoredFile[] | null> => {
    if (diffFiles !== undefined) return diffFiles;
    diffFiles = null;
    for (const url of diff) {
      if (base.includes(url)) continue;
      diffFiles = await search(url, '差分の譜面を取得しています', true, async (files) => {
        const chart = await wantedIn(files);
        // 一緒に入っている別の譜面は、音が合うとは限らないので入れない
        return chart && [chart, ...files.filter((f) => !isBmsFileName(f.path))];
      });
      if (diffFiles) break;
    }
    return diffFiles;
  };
  const complete = async (files: StoredFile[]): Promise<StoredFile[] | null> => {
    if (await wantedIn(files)) return files;
    const chart = await wantedDiff();
    return chart && joinDiff(files, chart);
  };
  const keep = async (files: StoredFile[], from: string | null) => {
    show({ text: '保存しています' });
    await addSong(files, from, base);
  };

  // 同じ曲をもう持っていれば、差分だけで足りる
  const again = storedSongs.get().filter((s) => s.origin === 'link' && s.sources?.some((u) => base.includes(u)));
  for (const s of again) {
    const files = await complete((await readStored(s.id)) ?? []);
    if (files) return keep(files, s.from);
  }
  const near = tables.flatMap((t) => t.entries).filter((e) => e.md5 !== '' && base.includes(e.url)).flatMap((e) => bmsSongs.get().get(e.md5) ?? []);
  if (near.length > 0) {
    const chart = await wantedDiff();
    for (const song of chart ? near.slice(0, 3) : []) {
      const files = await soundsFor(chart![0].bytes, song);
      if (files) return keep(files, diff[0] ?? null);
    }
  }

  let nearly: { files: StoredFile[]; url: string } | null = null;
  for (const url of base) {
    const found = await search<{ files: StoredFile[]; whole: boolean }>(url, '曲を取得しています', false, async (got) => {
      const files = await complete(got);
      if (files) return { files, whole: true };
      // 曲は合っているのに、譜面だけがない。ほかの候補がだめだったときのために、覚えておく
      if ((await chartsIn(got)).some((c) => songTitle(c.title) === songTitle(entry.title))) nearly ??= { files: got, url };
      // 足りないのが差分なら、同じ曲の別の形式を落としても増えない
      return nearly && diff.length > 0 ? { files: got, whole: false } : null;
    });
    if (found?.whole) return keep(found.files, url);
    if (nearly) break;
  }
  // 差分の書庫に、曲の音まで入っていることがある
  const only = await wantedDiff();
  if (only && only.length > 1 && base.length === 0) return keep(only, diff[0]);
  if (nearly) {
    const { files, url } = nearly as { files: StoredFile[]; url: string };
    await addSong(files, url, base);
    problems.push('曲は取得して選曲の一覧に入れましたが、表と同じ譜面が入っていません（配布元で譜面が変わったか、差分が手に入りません）');
  }
  const seen = new Set<string>();
  throw Object.assign(new NotThere([...new Set(problems)].slice(-2).join('。') || '曲が見つかりませんでした'), { links: byHand.filter((l) => !seen.has(l.url) && seen.add(l.url)).slice(0, 6) });
}

/** 選んだ譜面を手に入れる。持っていれば、すぐに返す。同じ譜面を続けて頼んでも、取りに行くのは1回 */
export function fetchEntry(entry: TableEntry): Promise<BmsSong> {
  const own = ownedEntry(entry);
  if (own) return Promise.resolve(own);
  const key = keyOf(entry);
  const known = jobs.get(key);
  if (known) return known.promise;
  const stop = new AbortController();
  const job: Job = { stop, answer: null, promise: undefined as never };
  // やめたあとに同じ譜面を頼み直されたら、前の仕事はもう表示を変えない
  const mine = (next: Partial<TableFetch> | null) => {
    if (jobs.get(key) === job) show(key, next);
  };
  const wait = <T>(shown: Partial<TableFetch>) => new Promise<T>((answer) => {
    if (stop.signal.aborted) return answer(null as T);
    job.answer = answer as (value: unknown) => void;
    mine(shown);
  }).then((value) => {
    job.answer = null;
    if (stop.signal.aborted) throw new Error('読み込みをやめました');
    mine({ text: '続けています' });
    return value;
  });
  show(key, { state: 'waiting', text: '順番を待っています' });
  job.promise = inTurn(async () => {
    if (stop.signal.aborted) throw new Error('読み込みをやめました');
    await obtain(entry, await listTables(), mine, stop.signal, wait);
    const song = ownedEntry(entry);
    if (!song) throw new Error('この譜面は、7鍵の BMS として読めません');
    return song;
  }).then(
    (song) => {
      mine(null);
      return song;
    },
    (e: unknown) => {
      mine(stop.signal.aborted ? null : { state: 'failed', text: e instanceof Error ? e.message : String(e), links: (e as { links?: PageLink[] }).links ?? [] });
      throw e;
    },
  ).finally(() => {
    if (jobs.get(key) === job) jobs.delete(key);
  });
  jobs.set(key, job);
  return job.promise;
}

export function cancelFetch(key: string): void {
  const job = jobs.get(key);
  jobs.delete(key);
  show(key, null);
  if (!job) return;
  job.stop.abort();
  job.answer?.(null);
}

/** 確認や、候補の選択に答える */
export const answerFetch = (key: string, value: 'yes' | 'always' | PageLink | null): void => jobs.get(key)?.answer?.(value);

/** 見つからないときに、自分で探すための検索 */
export const searchUrl = ({ title, artist }: Pick<TableEntry, 'title' | 'artist'>): string => `https://www.google.com/search?q=${encodeURIComponent(`${title} ${artist} BMS`)}`;
