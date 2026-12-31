import type { StoredFile } from './songStore';

/** 書庫の中身の上限。小さな書庫が巨大に膨らむものを止める */
export const MAX_UNPACKED = 1024 * 1024 * 1024;
const MAX_ENTRIES = 20_000;

export type FileKind = 'zip' | 'rar' | '7z' | 'lzh' | 'html' | 'bms' | 'other';
const starts = (bytes: Uint8Array, text: string, at = 0): boolean => [...text].every((c, i) => bytes[at + i] === c.charCodeAt(0));

/** 名前や書かれた種類は当てにならないので、中身の先頭で見分ける */
export function kindOf(bytes: Uint8Array): FileKind {
  if (starts(bytes, 'PK\x03\x04') || starts(bytes, 'PK\x05\x06')) return 'zip';
  if (starts(bytes, 'Rar!')) return 'rar';
  if (starts(bytes, '7z\xbc\xaf\x27\x1c')) return '7z';
  if (starts(bytes, '-lh', 2) && bytes[6] === 0x2d) return 'lzh';
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4096));
  if (/<(!doctype\s+html|html|head|body|meta|script|title)\b/i.test(head)) return 'html';
  if (/^\s*#\d{3}[0-9A-Z]{2}:/im.test(new TextDecoder('latin1').decode(bytes.subarray(0, 4 * 1024 * 1024)))) return 'bms';
  return 'other';
}

/** 外を指す場所や、おかしな名前は null */
export function safePath(name: string): string | null {
  const path = name.replaceAll('\\', '/').replace(/^\/+/, '');
  // oxlint-disable-next-line no-control-regex
  if (path === '' || path.length > 500 || /[:\u0000-\u001f]/.test(path) || path.split('/').some((p) => p === '..' || p === '')) return null;
  return path;
}

const nameOf = (bytes: Uint8Array, utf8: boolean): string => {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // 日本の BMS の zip は、Shift_JIS の名前が多い
    return new TextDecoder(utf8 ? 'utf-8' : 'shift_jis').decode(bytes);
  }
};

async function inflate(bytes: Uint8Array<ArrayBuffer>, size: number): Promise<Uint8Array<ArrayBuffer>> {
  const out = new Uint8Array(size);
  let at = 0;
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    // 書いてある大きさより膨らむものは、受け付けない
    if (at + value.length > size) {
      await reader.cancel().catch(() => undefined);
      throw new Error('zip が壊れています');
    }
    out.set(value, at);
    at += value.length;
  }
  if (at !== size) throw new Error('zip が壊れています');
  return out;
}

/** zip を開く。wanted が true を返すファイルだけを取り出す */
export async function readZip(bytes: Uint8Array<ArrayBuffer>, wanted: (path: string) => boolean): Promise<StoredFile[]> {
  const bad = () => new Error('zip が壊れています');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw bad();
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  if (count > MAX_ENTRIES) throw new Error('zip の中のファイルが多すぎます');
  if (count === 0xffff || at === 0xffffffff) throw new Error('この zip の形式（ZIP64）には対応していません');
  const out: StoredFile[] = [];
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) throw bad();
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const packed = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const path = safePath(nameOf(bytes.subarray(at + 46, at + 46 + nameLength), (flags & 0x800) !== 0));
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    if (path === null || path.endsWith('/') || size === 0 || !wanted(path)) continue;
    if ((flags & 1) !== 0) throw new Error('パスワード付きの zip は開けません');
    if (method !== 0 && method !== 8) throw new Error('この zip の圧縮方式には対応していません');
    total += size;
    if (total > MAX_UNPACKED) throw new Error('中身が大きすぎます（1GB まで）');
    if (local + 30 > bytes.length) throw bad();
    const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    if (from + packed > bytes.length) throw bad();
    const body = bytes.slice(from, from + packed);
    if (method === 0 && packed !== size) throw bad();
    out.push({ path, bytes: method === 0 ? body : await inflate(body, size) });
  }
  return out;
}
