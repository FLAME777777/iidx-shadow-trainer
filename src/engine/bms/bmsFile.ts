import { analyzeBms } from './bmsRadar';
import type { BmsAnalysis } from './bmsRadar';
import { md5 } from './md5';
import { decodeBms, parseBms } from './parseBms';
import type { SongFile } from '../../platform/files';

/** 選曲画面の1行。譜面の中身は、選ばれたときに読み直す */
export interface BmsSong {
  md5: string;
  title: string;
  artist: string;
  level: string;
  file: SongFile;
}

export const isBmsFileName = (name: string): boolean => /\.(bms|bme|bml)$/i.test(name);

export const headerOf = (source: string, name: string): string =>
  new RegExp(`^\\s*#${name}\\s+(.*)$`, 'im').exec(source)?.[1].trim() ?? '';

export async function readBmsSong(file: SongFile): Promise<BmsSong> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const source = decodeBms(bytes);
  const title = [headerOf(source, 'TITLE'), headerOf(source, 'SUBTITLE')].filter(Boolean).join(' ');
  return {
    md5: md5(bytes),
    title: title || file.name,
    artist: headerOf(source, 'ARTIST'),
    level: headerOf(source, 'PLAYLEVEL'),
    file,
  };
}

export interface BmsDetail extends BmsAnalysis {
  noteCount: number;
  bpm: { min: number; max: number };
  genre: string;
  warnings: string[];
}

export async function analyzeBmsSong(song: BmsSong): Promise<BmsDetail> {
  const { headers, notes, speeds, timeline, warnings } = parseBms(decodeBms(new Uint8Array(await song.file.arrayBuffer())));
  if (notes.length === 0) throw new Error('ノーツがありません');
  const bpms = timeline.filter((s) => !s.stop).map((s) => s.bpm);
  return { ...analyzeBms(notes, speeds), noteCount: notes.length, bpm: { min: Math.min(...bpms), max: Math.max(...bpms) }, genre: headers.GENRE ?? '', warnings };
}
