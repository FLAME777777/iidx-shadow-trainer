import type { BmsSoundMap } from './parseBms';
import type { SoundClip, SoundOutput } from '../../platform/sound';
import type { SongFile } from '../../platform/files';

/** BMS には .wav と書かれていても、配布されるのは圧縮した .ogg などであることが多い。この順に探す */
const EXTENSIONS = ['wav', 'ogg', 'mp3', 'flac', 'opus', 'm4a'];
/** 同時に読む数 */
const PARALLEL = 8;
/** 展開した音がこれを超えたら、残りは読まない。端末のメモリを使い切らないため */
const MAX_BYTES = 1_500_000_000;

export const isSoundName = (name: string): boolean => EXTENSIONS.includes(name.slice(name.lastIndexOf('.') + 1).toLowerCase());

/** 同じ見出しのファイルをまとめる */
export function groupFiles(files: readonly SongFile[], keyOf: (f: SongFile) => string): Map<string, SongFile[]> {
  const groups = new Map<string, SongFile[]>();
  for (const f of files) {
    const key = keyOf(f);
    const list = groups.get(key);
    if (list) list.push(f);
    else groups.set(key, [f]);
  }
  return groups;
}

export const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/'))).toLowerCase();

/** 譜面のフォルダから見た音の名前を、拡張子を除いた場所にする。フォルダの外は指せない */
export function locate(folder: string, name: string): string | null {
  const parts = folder.split('/');
  for (const p of name.replaceAll('\\', '/').toLowerCase().split('/')) {
    if (p === '..') {
      if (parts.length <= 1) return null;
      parts.pop();
    } else if (p !== '.' && p !== '') parts.push(p);
  }
  return parts.join('/').replace(/\.[^./]*$/, '');
}

/** 画像と、画面で再生できる映像。BMS には .bmp や .mpg と書かれていても、配布されるのは別の形式のことがある */
const IMAGES = ['bmp', 'png', 'jpg', 'jpeg', 'gif', 'webp'];
const VIDEOS = ['mp4', 'webm', 'm4v', 'ogv'];
const extOf = (name: string): string => name.slice(name.lastIndexOf('.') + 1).toLowerCase();
export const isImageName = (name: string): boolean => IMAGES.includes(extOf(name));
export const isVideoName = (name: string): boolean => VIDEOS.includes(extOf(name));
export const isMediaName = (name: string): boolean => isImageName(name) || isVideoName(name);
/** 画面では再生できない旧い映像。PC版が、しまう前か、曲フォルダを読んだときに mp4 へ変える（MED-005） */
export const isOldMovieName = (name: string): boolean => ['mpg', 'mpeg', 'wmv', 'avi'].includes(extOf(name));
/** アプリの中にしまうファイル */
export const isSongFileName = (name: string): boolean => isSoundName(name) || isMediaName(name);

const splitName = (name: string): [string, string] => {
  const dot = name.lastIndexOf('.');
  return [name.slice(0, dot).toLowerCase(), name.slice(dot + 1).toLowerCase()];
};

/** 譜面が指す音の、置き場所 */
export const soundFolders = (files: ReadonlyMap<string, string>, folder: string): Set<string> =>
  new Set([...files.values()].flatMap((name) => locate(folder, name) ?? []).map(folderOf));

/** 音の番号ごとに、候補のファイルを望ましい順に並べる */
export function findSounds(files: ReadonlyMap<string, string>, folder: string, sounds: ReadonlyMap<string, readonly SongFile[]>): Map<string, SongFile[]> {
  const byFolder = new Map<string, Map<string, SongFile[]>>();
  const indexOf = (dir: string) => {
    let index = byFolder.get(dir);
    if (!index) {
      index = groupFiles((sounds.get(dir) ?? []).filter((f) => isSoundName(f.name)), (f) => splitName(f.name)[0]);
      byFolder.set(dir, index);
    }
    return index;
  };
  const found = new Map<string, SongFile[]>();
  for (const [id, name] of files) {
    const at = locate(folder, name);
    if (at === null) continue;
    const wanted = splitName(name)[1];
    const rank = (f: SongFile) => {
      const ext = splitName(f.name)[1];
      return ext === wanted ? -1 : EXTENSIONS.indexOf(ext);
    };
    const list = indexOf(folderOf(at)).get(at.slice(at.lastIndexOf('/') + 1));
    if (list) found.set(id, list.toSorted((a, b) => rank(a) - rank(b)));
  }
  return found;
}

export async function decodeSounds(
  sound: BmsSoundMap,
  folder: string,
  sounds: ReadonlyMap<string, readonly SongFile[]>,
  out: Pick<SoundOutput, 'decode'>,
  isCanceled: () => boolean,
  onProgress: (text: string) => void
): Promise<{ buffers: Map<string, SoundClip>; missing: number }> {
  const used = new Set([...sound.bgm.map((b) => b.id), ...sound.keys.values()].filter((id) => sound.files.has(id)));
  const found = [...findSounds(sound.files, folder, sounds)].filter(([id]) => used.has(id));
  const buffers = new Map<string, SoundClip>();
  // 同じファイルを何度も指す譜面では、1度だけ読む
  const decoded = new Map<SongFile, Promise<SoundClip | null>>();
  let bytes = 0;
  const decode = async (file: SongFile): Promise<SoundClip | null> => {
    if (bytes > MAX_BYTES) return null;
    try {
      const buffer = await out.decode(await file.arrayBuffer());
      bytes += buffer.length * buffer.numberOfChannels * 4;
      return buffer;
    } catch {
      return null;
    }
  };
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < found.length && !isCanceled()) {
      const [id, files] = found[next++];
      for (const file of files) {
        if (!decoded.has(file)) decoded.set(file, decode(file));
        const buffer = await decoded.get(file)!;
        if (!buffer) continue;
        buffers.set(id, buffer);
        break;
      }
      if (++done % 20 === 0) onProgress(`音を読み込み中… ${done} / ${found.length}`);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  return { buffers, missing: used.size - buffers.size };
}
