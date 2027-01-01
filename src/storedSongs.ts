import { md5 as md5Of } from './engine/bms/md5';
import type { BmsSong } from './engine/bms/bmsFile';
import { folderOf, isOldMovieName, isSoundName, isVideoName } from './engine/bms/soundFiles';
import { chartsIn, directUrl, driveQuestion, isDrive, joinDiff, mustOpenByHand, openArchive, pageLinks } from './engine/bms/songLink';
import type { PageLink } from './engine/bms/songLink';
import { captureList, captureOf, isArchived, isGone, originalOf } from './engine/bms/webArchive';
import { listStored, overflow, putStored, readStored, removeStored, touchStored } from './engine/bms/songStore';
import type { StoredChart, StoredFile, StoredSong } from './engine/bms/songStore';
import { requestLibrary } from './engine/bms/library';
import type { ChartSource } from './engine/types';
import type { SongPart } from './engine/arena/songParts';
import { CHART_PATH } from './engine/arena/songParts';
import { storageKey } from './engine/identity';
import { LiveStore } from './liveStore';
import { links } from './platform/links';
import { movies } from './platform/movies';
import { storage } from './platform/storage';
import type { SongFile } from './platform/files';

/** アプリの中に置いた曲。arena は対戦相手から受け取ったもので、選曲の一覧には出さない（SHARE-002） */
export const storedSongs = new LiveStore<readonly StoredSong[]>([]);

const KEEP_KEY = storageKey('arena-keep-songs');
/** 受け取った曲を、対戦のあとも残すか。初めは残さない（F の決定、2027-01-01） */
export function keepsArenaSongs(): boolean {
  try {
    return storage.getItem(KEEP_KEY) === 'on';
  } catch {
    // 設定を読めない端末では、曲も残せない
    return false;
  }
}
export function setKeepsArenaSongs(on: boolean): void {
  try {
    storage.setItem(KEEP_KEY, on ? 'on' : 'off');
  } catch {
    // 覚えられなくても、対戦はできる
  }
}

/** 最後に使った曲の中身。保存できなかったときも、この曲だけは遊べる */
let held: { id: string; files: Promise<StoredFile[]> } | null = null;
/** 今の対戦の曲。残さない設定でも、部屋を出るか次の曲を受け取るまでは、ここにある */
let passing: StoredSong | null = null;
/** 部屋を出た。残さない設定なら、ここで曲がなくなる */
export function dropReceived(): void {
  if (passing && held?.id === passing.id) held = null;
  passing = null;
}

const LIMIT_KEY = storageKey('link-songs-gb');
export const DEFAULT_LIMIT_GB = 20;
/** リンクから読み込んだ曲に使ってよい大きさ。超えても勝手には消さず、次の読み込みを断る（LINK-003） */
export function linkLimitGb(): number {
  try {
    const v = Number(storage.getItem(LIMIT_KEY));
    return v >= 1 ? v : DEFAULT_LIMIT_GB;
  } catch {
    return DEFAULT_LIMIT_GB;
  }
}
export function setLinkLimitGb(gb: number): void {
  try {
    storage.setItem(LIMIT_KEY, String(gb));
  } catch {
    // 覚えられなくても、読み込みはできる
  }
}
/** 空きがなければ断る。落とし終えてから断るより先に */
export function checkRoom(): void {
  const used = storedSongs.get().reduce((n, s) => n + (s.origin === 'link' ? s.bytes : 0), 0);
  if (used >= linkLimitGb() * 1024 ** 3) throw new Error(`読み込んだ曲が ${linkLimitGb()}GB の上限に達しました。「アプリの中に置いた曲」で、使わない曲を消すか上限を上げてください`);
}

/** 配布元からの読み込みは、全体で1つずつ */
let turn: Promise<unknown> = Promise.resolve();
export function inTurn<T>(task: () => Promise<T>): Promise<T> {
  const mine = turn.then(task);
  turn = mine.catch(() => undefined);
  return mine;
}

const filesOf = (id: string): Promise<StoredFile[]> => {
  if (held?.id !== id) held = { id, files: readStored(id).then((f) => f ?? Promise.reject(new Error('曲の中身が見つかりません'))) };
  return held.files;
};

function songFile(id: string, path: string): SongFile {
  return {
    name: path.slice(path.lastIndexOf('/') + 1),
    path: `${id}/${path}`,
    arrayBuffer: async () => {
      const found = (await filesOf(id)).find((f) => f.path === path);
      if (!found) throw new Error(`${path} がありません`);
      return found.bytes.slice().buffer;
    },
    list: async (folder) => (await filesOf(id)).filter((f) => folderOf(`${id}/${f.path}`) === folder).map((f) => songFile(id, f.path)),
  };
}

const asSong = (id: string, { path, ...chart }: StoredChart): BmsSong => ({ ...chart, file: songFile(id, path) });

/** 選曲の一覧に出す、リンクから読み込んだ曲 */
export const linkedSongs = (): [string, BmsSong][] =>
  storedSongs.get().filter((s) => s.origin === 'link').flatMap((s) => s.charts.map((c): [string, BmsSong] => [c.md5, asSong(s.id, c)]));

/** 相手から受け取った曲。リプレイと、同じ曲での再戦に使う */
export function receivedSong(md5: string): BmsSong | undefined {
  for (const s of [...(passing ? [passing] : []), ...storedSongs.get()]) {
    const chart = s.origin === 'arena' ? s.charts.find((c) => c.md5 === md5) : undefined;
    if (chart) return asSong(s.id, chart);
  }
  return undefined;
}

export const loadStoredSongs = async (): Promise<void> => storedSongs.set(await listStored().catch(() => []));

export async function removeSongs(ids: readonly string[]): Promise<void> {
  await removeStored(ids);
  if (held && ids.includes(held.id)) held = null;
  storedSongs.set(storedSongs.get().filter((s) => !ids.includes(s.id)));
}

async function put(song: StoredSong, files: StoredFile[]): Promise<void> {
  await putStored(song, files).catch((e: unknown) => {
    throw new Error(e instanceof Error && e.name === 'QuotaExceededError' ? '端末の空きが足りないので、曲をしまえませんでした。使わない曲を消してから、やり直してください' : `曲をしまえませんでした（${e instanceof Error ? e.message : String(e)}）`);
  });
  storedSongs.set([...storedSongs.get().filter((s) => s.id !== song.id), song]);
}

/** 対戦相手から受け取った曲をしまう。頼んだ譜面と中身が同じかを確かめる */
export async function keepReceived(source: ChartSource, parts: SongPart[]): Promise<void> {
  const chart = parts.find((p) => p.path === CHART_PATH);
  if (!chart || md5Of(chart.bytes) !== source.md5) throw new Error('届いた曲が、部屋の譜面と違います');
  const now = Date.now();
  const song: StoredSong = {
    id: `arena-${source.md5}`, origin: 'arena', bytes: parts.reduce((n, p) => n + p.bytes.length, 0), addedAt: now, usedAt: now, from: null,
    charts: [{ md5: source.md5, title: source.title, artist: source.artist, level: source.level, path: CHART_PATH }],
  };
  held = { id: song.id, files: Promise.resolve(parts) };
  passing = song;
  if (!keepsArenaSongs()) return;
  try {
    await put(song, parts);
    const old = overflow(storedSongs.get(), song.id);
    if (old.length > 0) await removeSongs(old);
  } catch {
    // 端末に空きがなくても、この対戦は遊べる
  }
}

/** 使った日を新しくする。上限を超えたときに、使っている曲を残すため */
export function songUsed(md5: string): void {
  const song = storedSongs.get().find((s) => s.charts.some((c) => c.md5 === md5));
  if (!song) return;
  const next = { ...song, usedAt: Date.now() };
  storedSongs.set(storedSongs.get().map((s) => (s === song ? next : s)));
  void touchStored(next).catch(() => undefined);
}

export type LinkResult =
  | { kind: 'added'; charts: StoredChart[]; silent: boolean }
  | { kind: 'page'; url: string; links: PageLink[] }
  /** 差分だけだったので、元の曲が要る */
  | { kind: 'need-base'; diff: StoredFile[] };

export async function sha256Of(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  // https と localhost 以外では使えない
  if (!crypto.subtle) return '';
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 旧い映像を mp4 に置き換える。変えられないものと、同じ名前の再生できる映像があるものは捨てる */
async function withPlayableMovies(files: StoredFile[]): Promise<StoredFile[]> {
  const stem = (path: string) => path.replace(/\.[^./]*$/, '').toLowerCase();
  const had = new Set(files.filter((f) => isVideoName(f.path)).map((f) => stem(f.path)));
  const out: StoredFile[] = [];
  for (const f of files) {
    if (!isOldMovieName(f.path)) out.push(f);
    else if (!had.has(stem(f.path))) {
      const bytes = await movies()?.convert(f.bytes).catch(() => null);
      if (!bytes) continue;
      had.add(stem(f.path));
      out.push({ path: f.path.replace(/\.[^./]*$/, '.mp4'), bytes });
    }
  }
  return out;
}

export async function addSong(given: StoredFile[], from: string | null, sources: readonly string[] = []): Promise<LinkResult> {
  const files = await withPlayableMovies(given);
  const found = await chartsIn(files);
  const charts = await Promise.all(found.map(async (c) => ({ ...c, sha256: await sha256Of(files.find((f) => f.path === c.path)!.bytes) })));
  if (charts.length === 0) throw new Error('7鍵の BMS 譜面が見つかりませんでした');
  const sounds = files.filter((f) => isSoundName(f.path)).length;
  const now = Date.now();
  const id = `link-${md5Of(new TextEncoder().encode(charts.map((c) => c.md5).sort().join()))}`;
  const bytes = files.reduce((n, f) => n + f.bytes.length, 0);
  // 差分を足した曲など、前のものをまるごと含むなら、二重に持たない
  const within = (s: StoredSong) => s.origin === 'link' && s.id !== id && s.bytes <= bytes && s.charts.every((c) => charts.some((x) => x.md5 === c.md5));
  const old = storedSongs.get().filter(within);
  const known = storedSongs.get().find((s) => s.id === id)?.sources ?? [];
  await put({ id, origin: 'link', charts, bytes, addedAt: now, usedAt: now, from, sources: [...new Set([...known, ...old.flatMap((s) => s.sources ?? []), ...sources])] }, files);
  await removeSongs(old.map((s) => s.id));
  // 難しさの推定にも使えるように、曲フォルダと同じ解析をする
  void requestLibrary('scan', files.filter((f) => charts.some((c) => c.path === f.path)).map((f) => new File([f.bytes], f.path.slice(f.path.lastIndexOf('/') + 1))));
  return { kind: 'added', charts, silent: sounds === 0 };
}

/** 差分だけのときは、前にリンクから読み込んだ曲の中から、音の合うものを探す */
async function settle(files: StoredFile[], from: string | null, base: StoredFile[] | null): Promise<LinkResult> {
  const charts = await chartsIn(files);
  const alone = charts.length > 0 && !files.some((f) => isSoundName(f.path));
  if (base) {
    const joined = joinDiff(base, files);
    if (!joined) throw new Error('差分の譜面と、元の曲の音が合いません。別の曲かもしれません');
    return addSong(joined, from);
  }
  if (!alone) return addSong(files, from);
  for (const s of storedSongs.get().filter((x) => x.origin === 'link').sort((a, b) => b.usedAt - a.usedAt)) {
    const joined = joinDiff((await readStored(s.id)) ?? [], files);
    if (joined) return addSong(joined, from ?? s.from);
  }
  return { kind: 'need-base', diff: files };
}

/** 手元に保存した書庫か譜面を開く。base は、先に読んだ元の曲。diff は、先に読んだ差分 */
export async function openSaved(file: File, diff: StoredFile[] | null = null): Promise<LinkResult> {
  checkRoom();
  const opened = await openArchive(new Uint8Array(await file.arrayBuffer()), file.name, links().unpack);
  if (opened.kind === 'page') throw new Error('これは書庫ではなく、Web ページです。ページの中の配布リンクから保存してください');
  return diff ? settle(diff, null, opened.files) : settle(opened.files, null, null);
}

export type OnProgress = (done: number, total: number | null) => void;
/** 続けてよいかを利用者に聞く。続けるなら true */
export type AskDrive = (name: string) => Promise<boolean>;

const REASONS: readonly [RegExp, string][] = [
  [/HTTP (404|410)/, 'リンクが切れています'],
  [/HTTP 429/, '配布元が、回数の制限で断っています。時間をおいてやり直してください'],
  [/HTTP (401|403)/, '配布元が、アプリからの読み込みを認めていません'],
  [/HTTP 5\d\d/, '配布元が止まっているか、混んでいます'],
];
const explain = (e: unknown): Error => {
  const text = e instanceof Error ? e.message : String(e);
  const reason = REASONS.find(([p]) => p.test(text))?.[1];
  return new Error(reason ? `${reason}（${text}）` : text);
};

async function fetchOnce(url: string, onProgress: OnProgress, signal?: AbortSignal, from?: string) {
  if (signal?.aborted) throw new Error('読み込みをやめました');
  const stop = () => links().cancel();
  signal?.addEventListener('abort', stop);
  try {
    return await links().fetch(url, onProgress, from);
  } catch (e) {
    throw explain(e);
  } finally {
    signal?.removeEventListener('abort', stop);
  }
}

/** 1つのリンクを読んで開く */
export async function readLink(url: string, onProgress: OnProgress, ask: AskDrive, signal?: AbortSignal, from?: string) {
  const target = directUrl(url);
  if (mustOpenByHand(target)) throw new Error('この置き場所は、確認の画面や専用の仕組みがあるので直接読めません。ブラウザで開いて保存し、「保存した書庫を開く」を使ってください');
  let got = await fetchOnce(target, onProgress, signal, from);
  let opened = await openArchive(got.bytes, got.url, links().unpack);
  if (opened.kind === 'page' && isDrive(target)) {
    const question = driveQuestion(opened.html);
    if (!question) throw new Error('Google Drive から読めません（公開されていないか、消えているか、回数の制限です）');
    if (!(await ask(question.name))) throw new Error('読み込みをやめました');
    got = await fetchOnce(question.url, onProgress, signal);
    opened = await openArchive(got.bytes, got.url, links().unpack);
    if (opened.kind === 'page') throw new Error('Google Drive が、ファイルを返しませんでした。ブラウザで開いて保存し、「保存した書庫を開く」を使ってください');
  }
  return { got: opened.kind === 'page' ? { ...got, url: originalOf(got.url) } : got, opened };
}

const quiet: OnProgress = () => undefined;
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** 消えた場所の、保存庫にある控えを探す */
async function captured(url: string, why: unknown, signal?: AbortSignal): Promise<string> {
  if (signal?.aborted || isArchived(url) || !isGone(message(why))) throw why;
  const list = await fetchOnce(captureList(url), quiet, signal).catch(() => null);
  const at = list && captureOf(new TextDecoder().decode(list.bytes));
  if (!at) throw why;
  return at;
}

/** 読んで開く。消えていたら、保存庫の控えを使う。場所は元のまま返す（ページの中の相対リンクのため） */
export async function readAlive(url: string, onProgress: OnProgress, ask: AskDrive, signal?: AbortSignal, from?: string): ReturnType<typeof readLink> {
  try {
    return await readLink(url, onProgress, ask, signal, from);
  } catch (e) {
    const { got, opened } = await readLink(await captured(url, e, signal), onProgress, ask, signal).catch((next: unknown) => Promise.reject(signal?.aborted ? next : e));
    return { got: { ...got, url }, opened };
  }
}

/** 表の情報など、文字だけのものを読む。kept なら、消えていたとき保存庫の控えを使う */
export async function readText(url: string, signal?: AbortSignal, kept = false): Promise<string> {
  const got = await fetchOnce(url, quiet, signal).catch(async (e: unknown) => {
    if (!kept) throw e;
    return fetchOnce(await captured(url, e, signal), quiet, signal);
  });
  return new TextDecoder().decode(got.bytes);
}

/** リンク先を読む。ページだったら、その中の候補を返す */
export const openLink = (url: string, onProgress: OnProgress, ask: AskDrive, diff: StoredFile[] | null = null, signal?: AbortSignal): Promise<LinkResult> => inTurn(async () => {
  checkRoom();
  const { got, opened } = await readAlive(url, onProgress, ask, signal);
  if (opened.kind === 'page') return { kind: 'page', url: got.url, links: pageLinks(opened.html, got.url) };
  return diff ? settle(diff, url, opened.files) : settle(opened.files, url, null);
});
