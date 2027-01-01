import { readBmsChart } from './engine/bms/bmsChart';
import type { BmsChartData } from './engine/bms/bmsChart';
import { isBmsFileName, readBmsSong } from './engine/bms/bmsFile';
import type { BmsSong } from './engine/bms/bmsFile';
import type { BmsSound } from './engine/bms/bmsMixer';
import { decodeBms, parseBms } from './engine/bms/parseBms';
import { decodeSounds, folderOf, groupFiles, isSongFileName, isSoundName, soundFolders } from './engine/bms/soundFiles';
import type { ChartSource } from './engine/types';
import { LiveStore } from './liveStore';
import type { SoundOutput } from './platform/sound';
import { songFilesOf } from './platform/files';
import { linkedSongs, receivedSong, songUsed, storedSongs } from './storedSongs';
import { packSong } from './engine/bms/packSong';
import type { SongPart } from './engine/arena/songParts';
import type { SongFile } from './platform/files';

/** 画面を止めないよう、この数ごとに一覧を更新する */
const BATCH = 40;

/** 読み込んだフォルダの譜面。画面を移っても残し、ページを閉じると消える */
export const bmsSongs = new LiveStore<ReadonlyMap<string, BmsSong>>(new Map());
/** フォルダから読んだ譜面。リンクから読み込んだ曲と合わせて、一覧にする */
let folderSongs: ReadonlyMap<string, BmsSong> = new Map();
export function setFolderSongs(next: ReadonlyMap<string, BmsSong>): void {
  folderSongs = next;
  bmsSongs.set(new Map([...linkedSongs(), ...next, ...extraSongs.map((s) => [s.md5, s] as const)]));
}
/** 譜面創作モードで作った譜面と、試しに遊んでいるもの */
let extraSongs: readonly BmsSong[] = [];
let draftSong: BmsSong | null = null;
export function setExtraSongs(songs: readonly BmsSong[], draft: BmsSong | null): void {
  extraSongs = songs;
  draftSong = draft;
  setFolderSongs(folderSongs);
}
storedSongs.subscribe(() => setFolderSongs(folderSongs));

/** 手元の譜面。対戦相手から受け取った曲も探す */
export const songOf = (md5: string): BmsSong | undefined => bmsSongs.get().get(md5) ?? receivedSong(md5) ?? (draftSong?.md5 === md5 ? draftSong : undefined);

export const bmsScan = new LiveStore<string | null>(null);
let runId = 0;
/** フォルダごとの、音・画像・映像のファイル。中身は、譜面を選んだときに読む */
const soundFiles = new Map<string, SongFile[]>();

/** 選んだフォルダの譜面と音を、一覧に足す */
export const addBmsFiles = (files: readonly File[]): Promise<void> => addSongFiles(songFilesOf(files));

export async function addSongFiles(files: readonly SongFile[]): Promise<void> {
  const targets = files.filter((f) => isBmsFileName(f.name));
  const run = ++runId;
  if (targets.length === 0) return bmsScan.set('BMS ファイル（.bms / .bme / .bml）が見つかりませんでした');
  const found = new Map(folderSongs);
  const sounds = groupFiles(files.filter((f) => isSongFileName(f.name)), (f) => folderOf(f.path));
  for (const [folder, list] of sounds) soundFiles.set(folder, list);
  let failed = 0;
  for (let i = 0; i < targets.length; i += BATCH) {
    const rows = await Promise.all(targets.slice(i, i + BATCH).map((f) => readBmsSong(f).catch(() => null)));
    if (run !== runId) return;
    for (const row of rows) {
      if (row) found.set(row.md5, row);
      else failed++;
    }
    setFolderSongs(new Map(found));
    bmsScan.set(`${Math.min(i + BATCH, targets.length)} / ${targets.length} 譜面を読み込み中…`);
    await new Promise((r) => setTimeout(r));
  }
  bmsScan.set(failed > 0 ? `${failed} 譜面は読めませんでした` : null);
}

/** https と localhost 以外では計算できず、null になる */
async function sha256Of(bytes: ArrayBuffer): Promise<string | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** ほかの人と受け渡すときの、譜面の出どころ */
export async function sourceOfSong({ md5, title, artist, level, file }: BmsSong): Promise<ChartSource> {
  const sha256 = await sha256Of(await file.arrayBuffer());
  return { kind: 'bms', md5, title, artist, level, ...(sha256 ? { sha256 } : {}) };
}

/** 手元にある譜面だけを読む。ないときと、md5 が同じでも sha256 が違うときは null */
export async function loadOwnChart({ md5, sha256 }: Pick<ChartSource, 'md5' | 'sha256'>): Promise<BmsChartData | null> {
  const song = songOf(md5);
  if (!song) return null;
  const bytes = await song.file.arrayBuffer();
  const own = sha256 ? await sha256Of(bytes) : null;
  return own && own !== sha256 ? null : readBmsChart(new Uint8Array(bytes)).data;
}

const soundsOf = async ({ list }: SongFile, files: ReadonlyMap<string, string>, folder: string): Promise<ReadonlyMap<string, readonly SongFile[]>> =>
  list ? new Map(await Promise.all([...soundFolders(files, folder)].map(async (at) => [at, (await list(at)).filter((f) => isSoundName(f.name))] as const))) : soundFiles;

/** 差分の譜面を、手元の曲の音と合わせる。鳴らす音の半分以上が見つかれば、譜面とその音を写しで返す */
export async function soundsFor(chart: Uint8Array<ArrayBuffer>, near: BmsSong): Promise<SongPart[] | null> {
  const { files, bgm, keys } = parseBms(decodeBms(chart)).sound;
  const used = new Set([...bgm.map((b) => b.id), ...keys.values()].filter((id) => files.has(id))).size;
  const folder = folderOf(near.file.path);
  const parts = await packSong(chart, folder, await soundsOf(near.file, files, folder));
  return used > 0 && (parts.length - 1) * 2 >= used ? parts : null;
}

/** 対戦相手に渡すために、譜面とその音をまとめる。渡せるのは、選曲の一覧にある自分の曲だけ */
export async function packOwnSong({ md5 }: Pick<ChartSource, 'md5'>): Promise<SongPart[]> {
  const song = bmsSongs.get().get(md5);
  if (!song) throw new Error('選んだ人の手元に、この曲がありません');
  const chart = new Uint8Array(await song.file.arrayBuffer());
  const folder = folderOf(song.file.path);
  return packSong(chart, folder, await soundsOf(song.file, parseBms(decodeBms(chart)).sound.files, folder));
}

/** 譜面の音を読み込む。譜面が手元にないとき、音が1つも見つからないときは null */
export async function loadBmsSound(md5: string, out: Pick<SoundOutput, 'decode'>, isCanceled: () => boolean, onProgress: (text: string) => void): Promise<{ sound: BmsSound | null; note: string } | null> {
  const song = songOf(md5);
  if (!song) return null;
  songUsed(md5);
  const { sound } = parseBms(decodeBms(new Uint8Array(await song.file.arrayBuffer())));
  const folder = folderOf(song.file.path);
  const sounds = await soundsOf(song.file, sound.files, folder);
  const { buffers, missing } = await decodeSounds(sound, folder, sounds, out, isCanceled, onProgress);
  if (buffers.size === 0) return { sound: null, note: '音のファイルが見つからないので、手拍子と皿の音で流れます。' };
  return { sound: { bgm: sound.bgm, keys: sound.keys, buffers }, note: `曲とキー音が鳴ります。${missing > 0 ? `${missing} 個の音は、見つからないか読めないので鳴りません。` : ''}` };
}

/** 譜面と同じ場所にある、画像と映像 */
export const filesNear = async ({ path, list }: SongFile, folder = folderOf(path)): Promise<readonly SongFile[]> => (list ? await list(folder) : (soundFiles.get(folder) ?? []));
