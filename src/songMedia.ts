import { filesNear, songOf } from './bmsSongs';
import type { BmsSong } from './engine/bms/bmsFile';
import { decodeBms, parseBms } from './engine/bms/parseBms';
import type { BmsMediaMap } from './engine/bms/parseBms';
import { folderOf, isImageName, isMediaName, isOldMovieName, isSoundName, isVideoName, locate } from './engine/bms/soundFiles';
import type { SongFile } from './platform/files';
import { convertsMovies, movies } from './platform/movies';

/** 曲に付いている画像・映像・試し聞き（docs/specs/media.md） */
export interface SongMedia {
  /** 選曲と、映像のない曲で出す絵 */
  art: SongFile | null;
  preview: SongFile | null;
  /** 映像の番号ごとの、見つかったファイル */
  files: ReadonlyMap<string, SongFile>;
  events: BmsMediaMap['events'];
  /** 変換を待っている映像がある。次に開いたときに、読み直す */
  waiting: boolean;
}

const extOf = (name: string): string => name.slice(name.lastIndexOf('.') + 1).toLowerCase();
const baseOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]*$/, '').toLowerCase();

/** 譜面が指す名前のファイル。拡張子だけ違うものも探す */
function finder(files: readonly SongFile[], folder: string) {
  const byPath = new Map<string, SongFile[]>();
  for (const f of files) {
    const at = f.path.toLowerCase().replace(/\.[^./]*$/, '');
    byPath.set(at, [...(byPath.get(at) ?? []), f]);
  }
  return (name: string | undefined, fits: (name: string) => boolean): SongFile | null => {
    const at = name ? locate(folder, name) : null;
    if (!name || at === null) return null;
    const found = (byPath.get(at) ?? []).filter((f) => fits(f.name));
    // 映像を指していれば、同じ名前の絵より、変換した映像を選ぶ
    return found.find((f) => extOf(f.name) === extOf(name)) ?? (isOldMovieName(name) ? found.find((f) => isVideoName(f.name)) : undefined) ?? found[0] ?? null;
  };
}

const PREVIEW = /^(preview|pre)([_\-. ].*)?$/;

async function read(song: BmsSong): Promise<SongMedia> {
  const { headers, media } = parseBms(decodeBms(new Uint8Array(await song.file.arrayBuffer())));
  const folder = folderOf(song.file.path);
  // 画像を別のフォルダに分けている曲がある
  const folders = new Set([folder, ...[...media.files.values()].flatMap((n) => locate(folder, n) ?? []).map(folderOf)]);
  const files = (await Promise.all([...folders].slice(0, 8).map((at) => filesNear(song.file, at).catch(() => [])))).flat();
  const find = finder(files, folder);
  const art = [headers.STAGEFILE, headers.BACKBMP, headers.BANNER].map((n) => find(n, isImageName)).find((f) => f !== null) ?? null;
  const preview = find(headers.PREVIEW, isSoundName) ?? files.find((f) => folderOf(f.path) === folder && isSoundName(f.name) && PREVIEW.test(baseOf(f.path))) ?? null;
  return { art, preview, files: new Map([...media.files].flatMap(([id, name]) => {
    const file = find(name, isMediaName);
    return file ? [[id, file] as const] : [];
  })), events: media.events, waiting: convertsMovies() && [...media.files.values()].some((n) => !find(n, isVideoName) && find(n, isOldMovieName) !== null) };
}

const LAST = 30;
const known = new Map<string, Promise<SongMedia | null>>();
/** 一覧を行き来する間は、同じ曲を読み直さない */
export function mediaOf(md5: string): Promise<SongMedia | null> {
  const had = known.get(md5);
  if (had) return had;
  const song = songOf(md5);
  if (!song) return Promise.resolve(null);
  const mine = read(song).catch(() => null);
  known.set(md5, mine);
  void mine.then((m) => m?.waiting && known.get(md5) === mine && known.delete(md5));
  if (known.size > LAST) known.delete(known.keys().next().value!);
  return mine;
}

const LOOK_MS = 300;
/** 曲の絵と映像。変換を待っている映像があれば、済んだときに、もう一度知らせる。返すのは、やめる手続き */
export function watchMedia(md5: string, tell: (media: SongMedia | null) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let alive = true;
  let told: SongMedia | null = null;
  const look = async (): Promise<void> => {
    // 読んでいる間に済んだものを、見落とさない
    const before = await movies()?.state().catch(() => null);
    const media = await mediaOf(md5);
    if (!alive) return;
    if (!told || !media || told.waiting !== media.waiting || told.files.size !== media.files.size) tell((told = media));
    if (!media?.waiting || !before) return;
    const again = async (): Promise<void> => {
      const now = await movies()?.state().catch(() => null);
      if (!alive || !now) return;
      if (now.done !== before.done) return look();
      timer = setTimeout(() => void again(), LOOK_MS);
    };
    timer = setTimeout(() => void again(), LOOK_MS);
  };
  void look();
  return () => {
    alive = false;
    clearTimeout(timer);
  };
}

/** 画面に置ける場所。作ったものは、使い終わったら返す。途中から流すもの（映像）は、全体を手元に置く（whole） */
export async function urlOf(file: SongFile, whole = false): Promise<{ url: string; free: () => void }> {
  if (file.url && !whole) return { url: file.url, free: () => undefined };
  const type = isVideoName(file.name) ? `video/${extOf(file.name) === 'webm' ? 'webm' : 'mp4'}` : '';
  const url = URL.createObjectURL(new Blob([await file.arrayBuffer()], { type }));
  return { url, free: () => URL.revokeObjectURL(url) };
}
