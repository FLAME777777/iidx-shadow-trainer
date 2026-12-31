import { isSoundName } from '../bms/soundFiles';

/** 対戦する人どうしで渡す、1譜面分の曲。譜面のファイルと、その譜面が鳴らす音だけ（SHARE-001） */
export interface SongPart {
  path: string;
  bytes: Uint8Array<ArrayBuffer>;
}
/** 中身の前に送る一覧。[場所, 大きさ] */
export type SongList = [string, number][];

export const CHART_PATH = 'a/b/c/d/chart.bms';
/** 1回に送る大きさ */
export const PART_BYTES = 256 * 1024;
/** サーバーが1人から受け付ける、小分けの頼みの数。1つ 256KB なので、毎秒 100MB まで */
export const PARTS_PER_SEC = 400;
/** 1曲の上限。手元で音のある2曲は 17MB と 38MB */
export const MAX_SONG_BYTES = 300 * 1024 * 1024;
const MAX_FILES = 5000;
const MAX_PATH = 300;
/** 小分けの前に付ける、受け渡しの番号と、何番目か */
const HEAD = 8;

export const partCount = (bytes: number): number => Math.ceil(bytes / PART_BYTES);
export const partSize = (bytes: number, index: number): number => Math.min(PART_BYTES, bytes - index * PART_BYTES);
export const megabytes = (bytes: number): string => `${(bytes / 1048576).toFixed(1)}MB`;

export function framePart(transfer: number, index: number, bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(HEAD + bytes.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, transfer);
  view.setUint32(4, index);
  out.set(bytes, HEAD);
  return out;
}

export function readPart(raw: Uint8Array): { transfer: number; index: number; bytes: Uint8Array } | null {
  if (raw.length <= HEAD) return null;
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  return { transfer: view.getUint32(0), index: view.getUint32(4), bytes: raw.subarray(HEAD) };
}

/** 届いた一覧を確かめる。譜面が1つと、音のファイルだけ。フォルダの外は指せない */
export function checkSongList(raw: unknown): { list: SongList; bytes: number } {
  const bad = () => new Error('曲の一覧を読めません');
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_FILES) throw bad();
  let bytes = 0;
  const seen = new Set<string>();
  const list = raw.map((row: unknown): [string, number] => {
    if (!Array.isArray(row)) throw bad();
    const [path, size] = row as unknown[];
    if (typeof path !== 'string' || path.length > MAX_PATH || !Number.isSafeInteger(size) || (size as number) <= 0) throw bad();
    // oxlint-disable-next-line no-control-regex
    if (/[\\:\u0000-\u001f]/.test(path) || path.split('/').some((p) => p === '' || p === '.' || p === '..')) throw bad();
    if ((path !== CHART_PATH && !isSoundName(path)) || seen.has(path)) throw bad();
    seen.add(path);
    bytes += size as number;
    return [path, size as number];
  });
  if (!seen.has(CHART_PATH)) throw bad();
  if (bytes > MAX_SONG_BYTES) throw new Error(`曲が大きすぎて渡せません（${megabytes(bytes)}。${megabytes(MAX_SONG_BYTES)} まで）`);
  return { list, bytes };
}

/** つなげた中身を、一覧のとおりに分ける */
export function splitSong(list: SongList, whole: Uint8Array<ArrayBuffer>): SongPart[] {
  let at = 0;
  return list.map(([path, size]) => ({ path, bytes: whole.slice(at, (at += size)) }));
}

/** 必要な所だけを切り出す。全部をつなげた写しは作らない */
export function cutSong(parts: readonly SongPart[], index: number): Uint8Array {
  const total = parts.reduce((n, p) => n + p.bytes.length, 0);
  const out = new Uint8Array(partSize(total, index));
  const from = index * PART_BYTES;
  let at = 0;
  for (const { bytes } of parts) {
    const start = Math.max(from, at);
    const end = Math.min(from + out.length, at + bytes.length);
    if (start < end) out.set(bytes.subarray(start - at, end - at), start - from);
    at += bytes.length;
  }
  return out;
}
