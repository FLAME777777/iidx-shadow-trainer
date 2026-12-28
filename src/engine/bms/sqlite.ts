/**
 * SQLite のファイルから、表の行だけを読む最小限の読み取り器。書き込みも SQL もない。
 * beatoraja と LR2 のプレイ記録を、端末の中だけで読むために使う。
 */
export type SqlValue = string | number | null;
export type SqlRow = Record<string, SqlValue>;

export interface SqliteFile {
  tables: string[];
  /** 列のうち wanted にあるものだけを返す。表に無い列は null */
  rows(table: string, wanted: readonly string[]): Generator<SqlRow>;
  /** 書き込み途中の内容が別ファイル（-wal）に残っている可能性があるか */
  usesWal: boolean;
}

const MAGIC = 'SQLite format 3\0';
const BROKEN = '記録ファイルが壊れているか、途中までしかありません';

/** CREATE TABLE の文から、列の名前と、rowid を兼ねる列を読む */
export function columnsOf(sql: string): { names: string[]; rowidColumn: number } {
  const body = sql.slice(sql.indexOf('(') + 1, sql.lastIndexOf(')'));
  const parts: string[] = [];
  let depth = 0;
  let quote = '';
  let from = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '[') quote = ']';
    else if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === ',' && depth === 0) {
      parts.push(body.slice(from, i));
      from = i + 1;
    }
  }
  parts.push(body.slice(from));
  const columns = parts.map((p) => p.trim()).filter((p) => p !== '' && !/^(primary\s+key|unique|check|foreign|constraint)\b/i.test(p));
  return {
    names: columns.map((p) => (/^(?:"([^"]*)"|'([^']*)'|`([^`]*)`|\[([^\]]*)\]|(\S+))/.exec(p) ?? []).slice(1).find((x) => x !== undefined) ?? ''),
    rowidColumn: columns.findIndex((p) => /\binteger\s+primary\s+key\b/i.test(p)),
  };
}

export function openSqlite(bytes: Uint8Array): SqliteFile {
  if (bytes.length < 100 || String.fromCharCode(...bytes.subarray(0, 16)) !== MAGIC) {
    throw new Error('SQLite のファイルではありません');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const rawSize = view.getUint16(16);
  const pageSize = rawSize === 1 ? 65536 : rawSize;
  const usable = pageSize - bytes[20];
  if (pageSize < 512 || usable < 480) throw new Error(BROKEN);
  const text = new TextDecoder(['utf-8', 'utf-8', 'utf-16le', 'utf-16be'][view.getUint32(56)] ?? 'utf-8');

  /** 可変長の整数。値と、次の位置 */
  const varint = (data: Uint8Array, at: number): [number, number] => {
    let value = 0;
    for (let i = 0; i < 8; i++) {
      const b = data[at + i];
      if (b === undefined) throw new Error(BROKEN);
      value = value * 128 + (b & 0x7f);
      if (b < 0x80) return [value, at + i + 1];
    }
    return [value * 256 + data[at + 8], at + 9];
  };

  const pageStart = (page: number): number => {
    const start = (page - 1) * pageSize;
    if (page < 1 || start + pageSize > bytes.length) throw new Error(BROKEN);
    return start;
  };

  /** 1行ぶんの中身。長くてページに入りきらない行は、続きのページをつなぐ */
  const payloadAt = (start: number, at: number, size: number): Uint8Array => {
    const max = usable - 35;
    if (size <= max) return bytes.subarray(at, at + size);
    if (size > bytes.length) throw new Error(BROKEN);
    const min = Math.floor(((usable - 12) * 32) / 255) - 23;
    const k = min + ((size - min) % (usable - 4));
    const local = k <= max ? k : min;
    const out = new Uint8Array(size);
    out.set(bytes.subarray(at, at + local));
    if (at + local + 4 > start + pageSize) throw new Error(BROKEN);
    let next = view.getUint32(at + local);
    for (let filled = local; filled < size; ) {
      const page = pageStart(next);
      const part = Math.min(usable - 4, size - filled);
      out.set(bytes.subarray(page + 4, page + 4 + part), filled);
      filled += part;
      next = view.getUint32(page);
    }
    return out;
  };

  const intAt = (data: Uint8Array, at: number, size: number): number => {
    let value = data[at] >= 0x80 ? data[at] - 256 : data[at];
    for (let i = 1; i < size; i++) value = value * 256 + data[at + i];
    return value;
  };

  const SIZES = [0, 1, 2, 3, 4, 6, 8, 8, 0, 0];
  /** index の列だけを取り出す。wanted[i] は、列 i の値を入れる場所（要らなければ -1） */
  const decode = (data: Uint8Array, wanted: readonly number[], count: number): SqlValue[] => {
    const out = new Array<SqlValue>(count).fill(null);
    const [headerSize, first] = varint(data, 0);
    let head = first;
    let at = headerSize;
    for (let col = 0; head < headerSize && col < wanted.length; col++) {
      const [type, nextHead] = varint(data, head);
      head = nextHead;
      const size = type >= 12 ? Math.floor((type - 12) / 2) : SIZES[type];
      const slot = wanted[col];
      if (slot >= 0) {
        if (at + size > data.length) throw new Error(BROKEN);
        if (type >= 13 && type % 2 === 1) out[slot] = text.decode(data.subarray(at, at + size));
        else if (type === 7) out[slot] = new DataView(data.buffer, data.byteOffset + at, 8).getFloat64(0);
        else if (type === 8 || type === 9) out[slot] = type - 8;
        else if (type >= 1 && type <= 6) out[slot] = intAt(data, at, size);
      }
      at += size;
    }
    return out;
  };

  function* scan(root: number): Generator<{ rowid: number; data: Uint8Array }> {
    const seen = new Set<number>();
    const stack = [root];
    while (stack.length > 0) {
      const page = stack.pop()!;
      if (seen.has(page)) throw new Error(BROKEN);
      seen.add(page);
      const start = pageStart(page);
      const head = start + (page === 1 ? 100 : 0);
      const kind = bytes[head];
      const cells = view.getUint16(head + 3);
      if (kind === 0x05) {
        const children: number[] = [];
        for (let i = 0; i < cells; i++) children.push(view.getUint32(start + view.getUint16(head + 12 + i * 2)));
        children.push(view.getUint32(head + 8));
        stack.push(...children.reverse());
      } else if (kind === 0x0d) {
        for (let i = 0; i < cells; i++) {
          const cell = start + view.getUint16(head + 8 + i * 2);
          const [size, afterSize] = varint(bytes, cell);
          const [rowid, at] = varint(bytes, afterSize);
          yield { rowid, data: payloadAt(start, at, size) };
        }
      } else throw new Error(BROKEN);
    }
  }

  const schema = new Map<string, { root: number; names: string[]; rowidColumn: number }>();
  for (const { data } of scan(1)) {
    const [type, name, root, sql] = decode(data, [0, 1, -1, 2, 3], 4);
    if (type === 'table' && typeof sql === 'string' && typeof root === 'number' && root > 0) {
      schema.set(String(name).toLowerCase(), { root, ...columnsOf(sql) });
    }
  }

  return {
    tables: [...schema.keys()],
    usesWal: bytes[18] === 2,
    *rows(table, wanted) {
      const info = schema.get(table.toLowerCase());
      if (!info) return;
      const slots = info.names.map((n) => wanted.findIndex((w) => w.toLowerCase() === n.toLowerCase()));
      const rowidSlot = info.rowidColumn >= 0 ? slots[info.rowidColumn] : -1;
      for (const { rowid, data } of scan(info.root)) {
        const values = decode(data, slots, wanted.length);
        if (rowidSlot >= 0) values[rowidSlot] = rowid;
        yield Object.fromEntries(wanted.map((w, i) => [w, values[i]]));
      }
    },
  };
}
