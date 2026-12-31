import { md5 as md5Of } from './engine/bms/md5';
import type { BmsSong } from './engine/bms/bmsFile';
import { folderOf } from './engine/bms/soundFiles';
import { chartsIn, directUrl, isDrive, joinDiff, mustOpenByHand, openArchive, pageLinks } from './engine/bms/songLink';
import type { PageLink } from './engine/bms/songLink';
import { listStored, overflow, putStored, readStored, removeStored, touchStored } from './engine/bms/songStore';
import type { StoredChart, StoredFile, StoredSong } from './engine/bms/songStore';
import { requestLibrary } from './engine/bms/library';
import type { ChartSource } from './engine/types';
import type { SongPart } from './engine/arena/songParts';
import { CHART_PATH } from './engine/arena/songParts';
import { storageKey } from './engine/identity';
import { LiveStore } from './liveStore';
import { links } from './platform/links';
import { storage } from './platform/storage';
import type { SongFile } from './platform/files';

/** アプリの中に置いた曲。arena は対戦相手から受け取ったもので、選曲の一覧には出さない（SHARE-002） */
export const storedSongs = new LiveStore<readonly StoredSong[]>([]);

const KEEP_KEY = storageKey('arena-keep-songs');
/** 受け取った曲を、対戦のあとも残すか。初めは残す */
export function keepsArenaSongs(): boolean {
  try {
    return storage.getItem(KEEP_KEY) !== 'off';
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
/** 残さないことにした、今の対戦の曲 */
let passing: StoredSong | null = null;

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
  await putStored(song, files);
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
  const song = storedSongs.get().find((s) => s.origin === 'arena' && s.charts.some((c) => c.md5 === md5));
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

async function add(files: StoredFile[], from: string | null): Promise<LinkResult> {
  const charts = await chartsIn(files);
  if (charts.length === 0) throw new Error('7鍵の BMS 譜面が見つかりませんでした');
  const sounds = files.filter((f) => !charts.some((c) => c.path === f.path)).length;
  const now = Date.now();
  const id = `link-${md5Of(new TextEncoder().encode(charts.map((c) => c.md5).sort().join()))}`;
  const bytes = files.reduce((n, f) => n + f.bytes.length, 0);
  await put({ id, origin: 'link', charts, bytes, addedAt: now, usedAt: now, from }, files);
  // 差分を足した曲など、前のものをまるごと含むなら、二重に持たない
  const within = (s: StoredSong) => s.origin === 'link' && s.id !== id && s.bytes <= bytes && s.charts.every((c) => charts.some((x) => x.md5 === c.md5));
  await removeSongs(storedSongs.get().filter(within).map((s) => s.id));
  // 難しさの推定にも使えるように、曲フォルダと同じ解析をする
  void requestLibrary('scan', files.filter((f) => charts.some((c) => c.path === f.path)).map((f) => new File([f.bytes], f.path.slice(f.path.lastIndexOf('/') + 1))));
  return { kind: 'added', charts, silent: sounds === 0 };
}

/** 差分だけのときは、前にリンクから読み込んだ曲の中から、音の合うものを探す */
async function settle(files: StoredFile[], from: string | null, base: StoredFile[] | null): Promise<LinkResult> {
  const charts = await chartsIn(files);
  const alone = charts.length > 0 && files.every((f) => charts.some((c) => c.path === f.path));
  if (base) {
    const joined = joinDiff(base, files);
    if (!joined) throw new Error('差分の譜面と、元の曲の音が合いません。別の曲かもしれません');
    return add(joined, from);
  }
  if (!alone) return add(files, from);
  for (const s of storedSongs.get().filter((x) => x.origin === 'link').sort((a, b) => b.usedAt - a.usedAt)) {
    const joined = joinDiff((await readStored(s.id)) ?? [], files);
    if (joined) return add(joined, from ?? s.from);
  }
  return { kind: 'need-base', diff: files };
}

/** 手元に保存した書庫か譜面を開く。base は、先に読んだ元の曲。diff は、先に読んだ差分 */
export async function openSaved(file: File, diff: StoredFile[] | null = null): Promise<LinkResult> {
  const opened = await openArchive(new Uint8Array(await file.arrayBuffer()), file.name, links().unpack);
  if (opened.kind === 'page') throw new Error('これは書庫ではなく、Web ページです。ページの中の配布リンクから保存してください');
  return diff ? settle(diff, null, opened.files) : settle(opened.files, null, null);
}

async function read(url: string, onProgress: (done: number, total: number | null) => void) {
  const target = directUrl(url);
  if (mustOpenByHand(target)) throw new Error('この置き場所は、確認の画面や専用の仕組みがあるので直接読めません。ブラウザで開いて保存し、「保存した書庫を開く」を使ってください');
  const got = await links().fetch(target, onProgress);
  const opened = await openArchive(got.bytes, got.url, links().unpack);
  if (opened.kind === 'page' && isDrive(target)) throw new Error('Google Drive が確認の画面を返しました（大きいファイルか、公開されていないファイル）。ブラウザで開いて保存し、「保存した書庫を開く」を使ってください');
  return { got, opened };
}

/** リンク先を読む。ページだったら、その中の候補を返す */
export async function openLink(url: string, onProgress: (done: number, total: number | null) => void, diff: StoredFile[] | null = null): Promise<LinkResult> {
  const { got, opened } = await read(url, onProgress);
  if (opened.kind === 'page') return { kind: 'page', url: got.url, links: pageLinks(opened.html, got.url) };
  return diff ? settle(diff, url, opened.files) : settle(opened.files, url, null);
}
