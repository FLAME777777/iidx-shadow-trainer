import { bmsSongs, soundsFor } from './bmsSongs';
import type { BmsSong } from './engine/bms/bmsFile';
import { headerUrlOf, loadTable } from './engine/bms/difficultyTable';
import type { DifficultyTable, TableEntry } from './engine/bms/difficultyTable';
import { findWork } from './engine/bms/bmsSearch';
import { md5 as md5Of } from './engine/bms/md5';
import { chartsIn, innerPages, isDrive, isMovieOnly, isOneSong, joinDiff, movedTo, mustOpenByHand, nextPages, pageLinks, rankLinks, songTitle } from './engine/bms/songLink';
import type { PageLink } from './engine/bms/songLink';
import { isOldMovieName, isSoundName } from './engine/bms/soundFiles';
import { readStored } from './engine/bms/songStore';
import type { StoredFile } from './engine/bms/songStore';
import { isBmsFileName } from './engine/bms/bmsFile';
import { listTables } from './engine/bms/tableStore';
import { storageKey } from './engine/identity';
import { LiveStore } from './liveStore';
import { storage } from './platform/storage';
import { addSong, checkRoom, inTurn, readAlive, readLink, readText, sha256Of, storedSongs } from './storedSongs';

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
export function sourcesOf(entry: TableEntry, tables: Tables): { base: string[]; diff: string[]; spare: string[] } {
  const all = tables.flatMap((t) => t.entries);
  const same = all.filter((e) => (entry.md5 !== '' && e.md5 === entry.md5) || (entry.sha256 !== '' && e.sha256 === entry.sha256));
  const title = songTitle(entry.title);
  const known = [entry, ...same];
  const alike = all.filter((e) => e.url && title.length > 1 && songTitle(e.title) === title);
  const linked = known.some((e) => e.url);
  const unique = (list: string[]) => [...new Set(list.filter(Boolean))];
  const base = unique((linked ? known : alike).map((e) => e.url)).slice(0, 3);
  // 本人のリンクがどれもだめだったときだけ使う、同じ曲名の行のリンク
  const spare = unique(alike.map((e) => e.url)).filter((u) => !base.includes(u)).slice(0, 3);
  return { base, diff: unique(known.map((e) => e.urlDiff)).slice(0, 2), spare };
}

/** 1ページから、続けて落としてよい数。曲名などから確からしいものと、ほかの場所もだめだったときに試す残り（LINK-006） */
const AUTO_TRIES = 3;
const MORE_TRIES = 6;

class NotThere extends Error {}

/** entry の譜面を手に入れる。中身が表と同じかは、md5（なければ sha256）で確かめる */
async function obtain(entry: TableEntry, tables: Tables, show: (next: Partial<TableFetch>) => void, stop: AbortSignal, wait: <T>(shown: Partial<TableFetch>) => Promise<T>): Promise<void> {
  checkRoom();
  const { base, diff, spare } = sourcesOf(entry, tables);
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

  /** 同じ場所は1度だけ読む。先に読み始めておいて、あとで受け取ることもできる */
  const reads = new Map<string, ReturnType<typeof readLink>>();
  let watching = '';
  let label = '';
  const begin = (url: string, from?: string, how = readAlive) => {
    const known = reads.get(url);
    if (known) return known;
    const mine = how(url, (done, total) => {
      if (watching === url) show({ text: label, done, total });
    }, ask, stop, from);
    reads.set(url, mine);
    mine.catch(() => undefined);
    return mine;
  };
  const read = (url: string, from?: string, how = readAlive) => {
    watching = url;
    show({ text: label });
    return begin(url, from, how);
  };
  const page = (at: string): PageLink => ({ url: at, text: '配布元のページ', near: '', tail: '', direct: false });

  /** 1つの場所から、good を満たすものを探す。ページなら、中の候補を順に試す */
  const search = async <T>(url: string, what: string, isDiff: boolean, good: (files: StoredFile[]) => Promise<T | null>, depth = 0): Promise<T | null> => {
    label = what;
    if (mustOpenByHand(url)) {
      byHand.push({ ...page(url), text: what });
      problems.push('確認の画面や専用の仕組みがある置き場所なので、直接読めません');
      return null;
    }
    let first;
    try {
      first = await read(url);
    } catch (e) {
      if (stop.aborted) throw e;
      byHand.push(page(url));
      problems.push(e instanceof Error ? e.message : String(e));
      return null;
    }
    if (first.opened.kind === 'files') return good(first.opened.files);
    const { html } = first.opened;
    const at = first.got.url;

    // 差分の置き場所として、作者の難易度表が書かれていることがある。曲名は表の情報の中にしかない
    if (depth === 0 && headerUrlOf(html, at)) {
      const table = await loadTable(at, (u) => (u === at ? Promise.resolve(html) : readText(u, stop, true))).catch(() => null);
      const row = table?.entries.find((e) => (entry.md5 && e.md5 === entry.md5) || (entry.sha256 && e.sha256 === entry.sha256)) ?? table?.entries.find((e) => e.title === entry.title);
      const next = row && ((isDiff && row.urlDiff) || row.url);
      if (next && next !== url) return search(next, what, isDiff, good, 1);
    }

    let found = pageLinks(html, at);
    const more = async (pages: string[]) => {
      for (const inner of pages) {
        const next = await read(inner, at).catch(() => null);
        if (stop.aborted) throw new Error('読み込みをやめました');
        if (next?.opened.kind === 'page') found = [...found, ...pageLinks(next.opened.html, next.got.url)];
      }
    };
    if (found.length === 0) await more(innerPages(html, at));
    const oneSong = isOneSong(html, at, entry.title);
    const rank = () => rankLinks(found, entry.title, { isDiff, oneSong });
    // 曲の一覧のページなら、その曲のページへ1段だけ進む
    if (!rank().some((r) => r.sure)) {
      const moved = movedTo(html, at);
      const home = moved && (await read(moved, at).catch(() => null));
      if (stop.aborted) throw new Error('読み込みをやめました');
      // 移転の案内だけのページなら、移転先を、ここで開いたページとして扱う
      if (home && home.opened.kind === 'page') {
        found = [...found, ...pageLinks(home.opened.html, home.got.url)];
        if (!rank().some((r) => r.sure)) await more(nextPages(home.opened.html, home.got.url, entry.title));
      } else await more(nextPages(html, at, entry.title));
    }
    byHand.push(page(at), ...found.filter((l) => !l.direct));
    if (found.length === 0) problems.push('配布ページの中に、書庫へのリンクが見つかりません');
    else if (found.every((l) => !l.direct)) problems.push('配布ページのリンク先は、直接読めない置き場所です');
    const dead: PageLink[] = [];
    const attempt = async (link: PageLink, how = readAlive) => {
      try {
        const { opened } = await read(link.url, at, how);
        const got = opened.kind === 'files' ? await good(opened.files) : null;
        if (!got) problems.push(opened.kind === 'files' ? '読んだ書庫は、別の曲でした' : 'リンクの先は、書庫ではありませんでした');
        return got;
      } catch (e) {
        if (stop.aborted) throw e;
        reads.delete(link.url);
        if (how === readLink) dead.push(link);
        else problems.push(e instanceof Error ? e.message : String(e));
        return null;
      }
    };
    const ranked = rank();
    const tried = new Set<string>();
    for (const { link } of ranked.filter((r) => r.sure).slice(0, AUTO_TRIES)) {
      tried.add(link.url);
      const got = await attempt(link, readLink);
      if (got) return got;
    }
    // 今ある所がどれもだめなら、消えた所の控えを探す
    for (const link of dead) {
      const got = await attempt(link);
      if (got) return got;
    }
    // どれか分からないものは、ほかの場所もだめだったときに、並び順に試す。中身は番号で確かめるので、別の曲を始めることはない
    const rest = ranked.map((r) => r.link).filter((l) => !tried.has(l.url));
    if (rest.length > 0) later.push({
      more: async () => {
        for (const link of rest.filter((l) => !isMovieOnly(l)).slice(0, MORE_TRIES)) {
          tried.add(link.url);
          label = `${what}（候補を順に確かめています）`;
          const got = await attempt(link, readLink);
          if (got) return got;
        }
        return null;
      },
      ask: async () => {
        let left = rest.filter((l) => !tried.has(l.url));
        while (left.length > 0) {
          const picked = await wait<PageLink | null>({ state: 'choose', text: what, links: left });
          if (!picked) return null;
          label = what;
          const got = await attempt(picked);
          if (got) return got;
          left = left.filter((l) => l.url !== picked.url);
        }
        return null;
      },
    });
    return null;
  };
  /** 確からしい候補で見つからなかった所の、残り。まず全部の場所で自動で試し、それでもだめなときだけ聞く */
  let later: { more: () => Promise<unknown>; ask: () => Promise<unknown> }[] = [];
  const tryLater = async <T>(): Promise<T | null> => {
    const rest = later;
    later = [];
    for (const step of [...rest.map((r) => r.more), ...rest.map((r) => r.ask)]) {
      const got = (await step()) as T | null;
      if (got) return got;
    }
    return null;
  };

  let diffFiles: StoredFile[] | null | undefined;
  /** 差分の譜面。同じものを2度は取りに行かない */
  const wantedDiff = async (): Promise<StoredFile[] | null> => {
    if (diffFiles !== undefined) return diffFiles;
    diffFiles = null;
    const before = later;
    later = [];
    for (const url of diff) {
      if (base.includes(url)) continue;
      diffFiles = await search(url, '差分の譜面を取得しています', true, async (files) => {
        const chart = await wantedIn(files);
        // 一緒に入っている別の譜面は、音が合うとは限らないので入れない
        return chart && [chart, ...files.filter((f) => !isBmsFileName(f.path))];
      });
      if (diffFiles) break;
    }
    diffFiles ??= await tryLater<StoredFile[]>();
    later = before;
    return diffFiles;
  };
  const complete = async (files: StoredFile[]): Promise<StoredFile[] | null> => {
    if (await wantedIn(files)) return files;
    const chart = await wantedDiff();
    return chart && joinDiff(files, chart);
  };
  const keep = async (files: StoredFile[], from: string | null) => {
    show({ text: files.some((f) => isOldMovieName(f.path)) ? '映像を変換して、保存しています' : '保存しています' });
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

  // 差分は小さいので、曲を待つ間に読んでおく。確認のいる場所は、順番が来てから
  const early = diff.find((u) => !base.includes(u) && !mustOpenByHand(u) && !isDrive(u));
  if (early) void begin(early).catch(() => undefined);

  let nearly: { files: StoredFile[]; url: string } | null = null;
  type Found = { files: StoredFile[]; whole: boolean };
  const whole = async (got: StoredFile[], url: string): Promise<Found | null> => {
    const files = await complete(got);
    if (files) return { files, whole: true };
    // 曲は合っているのに、譜面だけがない。ほかの候補がだめだったときのために、覚えておく
    if ((await chartsIn(got)).some((c) => songTitle(c.title) === songTitle(entry.title))) nearly ??= { files: got, url };
    // 足りないのが差分なら、同じ曲の別の形式を落としても増えない
    return nearly && diff.length > 0 ? { files: got, whole: false } : null;
  };
  // 書庫そのもの → BMS SEARCH に登録された配布先 → 配布ページ、の順。ページを開いて探す手間を省く
  const isFile = (u: string) => /\.(zip|rar|7z|lzh)([?#]|$)/i.test(u);
  const places = async function* () {
    yield* base.filter(isFile);
    show({ text: '配布先を調べています' });
    const work = await findWork({ ...entry, url: base[0] ?? '' }, (u) => readText(u, stop)).catch(() => null);
    if (stop.aborted) throw new Error('読み込みをやめました');
    yield* work?.downloads.map((d) => d.url).filter((u) => !base.includes(u)).slice(0, 3) ?? [];
    yield* base.filter((u) => !isFile(u));
    yield* spare;
  };
  for await (const url of places()) {
    const found = await search<Found>(url, '曲を取得しています', false, (got) => whole(got, url));
    if (found?.whole) return keep(found.files, url);
    if (nearly && diff.length > 0) break;
  }
  const chosen = nearly ? null : await tryLater<Found>();
  if (chosen?.whole) return keep(chosen.files, base[0] ?? null);
  // 差分の書庫に、曲の音まで入っていることがある
  const only = await wantedDiff();
  if (only?.some((f) => isSoundName(f.path)) && base.length === 0) return keep(only, diff[0]);
  if (nearly) {
    const { files, url } = nearly as { files: StoredFile[]; url: string };
    await addSong(files, url, base);
    problems.push('曲は取得して選曲の一覧に入れましたが、表と同じ譜面が入っていません（配布元で譜面が変わったか、差分が手に入りません）');
  }
  const seen = new Set<string>();
  throw Object.assign(new NotThere([...new Set(problems)].slice(-2).join('。') || '難易度表に入手先がなく、BMS SEARCH にも配布先が見つかりませんでした'), { links: byHand.filter((l) => !seen.has(l.url) && seen.add(l.url)).slice(0, 6) });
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
