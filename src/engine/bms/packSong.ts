import { CHART_PATH } from '../arena/songParts';
import type { SongPart } from '../arena/songParts';
import type { SongFile } from '../../platform/files';
import { decodeBms, parseBms } from './parseBms';
import { findSounds, folderOf, locate } from './soundFiles';

/** 譜面1つと、その譜面が鳴らす音だけを、渡せる形にまとめる。使わない音・画像・動画・ほかの難易度は入れない */
export async function packSong(chart: Uint8Array<ArrayBuffer>, folder: string, sounds: ReadonlyMap<string, readonly SongFile[]>): Promise<SongPart[]> {
  const { sound } = parseBms(decodeBms(chart));
  const used = new Set([...sound.bgm.map((b) => b.id), ...sound.keys.values()]);
  const parts = new Map<string, SongPart>([[CHART_PATH, { path: CHART_PATH, bytes: chart }]]);
  const read = new Map<SongFile, Promise<Uint8Array<ArrayBuffer>>>();
  const bytesOf = (f: SongFile) => {
    const known = read.get(f) ?? f.arrayBuffer().then((b) => new Uint8Array(b), () => new Uint8Array());
    read.set(f, known);
    return known;
  };
  for (const [id, files] of findSounds(sound.files, folder, sounds)) {
    if (!used.has(id)) continue;
    // 渡す先でも、譜面の書き方のまま見つかる場所に置く。元のフォルダの名前は送らない
    const at = locate(folderOf(CHART_PATH), sound.files.get(id)!);
    if (at === null) continue;
    // 同じ音の .wav と .ogg があれば、小さい方で足りる
    const found = (await Promise.all(files.map(async (f) => ({ name: f.name, bytes: await bytesOf(f) })))).filter((f) => f.bytes.length > 0);
    const best = found.sort((a, b) => a.bytes.length - b.bytes.length)[0];
    if (!best) continue;
    const path = at + best.name.slice(best.name.lastIndexOf('.')).toLowerCase();
    parts.set(path, { path, bytes: best.bytes });
  }
  return [...parts.values()];
}
