import type { ParsedBms } from './parseBms';
import { parseBms } from './parseBms';

/**
 * 元の曲の譜面に、作ったノーツを入れて BMS の文にする（EDIT-002）。
 * 元のノーツが鳴らしていた音は、同じ時刻に置いたノーツが受け持つ。余った音は BGM に回すので、曲は欠けない。
 */
export interface EditNote {
  /** 拍 */
  t: number;
  /** 0 は皿、1〜7 は鍵盤 */
  l: number;
  /** ロングノーツの終わりの拍 */
  end?: number;
}

const CHANNEL = ['6', '1', '2', '3', '4', '5', '8', '9'];
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const SAME = 1e-4;
/** 1行の分け方の上限。これより細かいときは、行を分ける */
const MAX_CELLS = 960;
const MAX_FINE = 9600;

/** #RANDOM は 1 の枝だけを残す。元のノーツ・地雷・見えないノーツの行と、書き直す見出しは外す */
function keptLines(text: string): string[] {
  const active: boolean[] = [];
  return text.split(/\r?\n/).filter((raw) => {
    const line = raw.trim();
    const flow = /^#(RANDOM|SETRANDOM|IF|ELSEIF|ELSE|ENDIF|ENDRANDOM)\b\s*(\d*)/i.exec(line);
    if (flow) {
      const word = flow[1].toUpperCase();
      if (word === 'IF') active.push(flow[2] === '1');
      else if (word === 'ELSEIF' || word === 'ELSE') active[active.length - 1] = false;
      else if (word === 'ENDIF') active.pop();
      return false;
    }
    return line.startsWith('#') && !active.includes(false) && !/^#\d{3}[1-6DE][0-9A-Z]:/i.test(line) && !/^#(TITLE|SUBTITLE|PLAYLEVEL|DIFFICULTY|LNOBJ|LNTYPE)\b/i.test(line);
  });
}

/** 小節の中の位置（0〜1）を、いちばん粗い分数にする */
function cellsOf(p: number): number {
  for (let d = 1; d <= MAX_FINE; d++) if (Math.abs(Math.round(p * d) - p * d) < d * 1e-7 + 1e-9) return d;
  return MAX_FINE;
}
const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

interface Cell {
  p: number;
  id: string;
}
/** 1小節・1チャンネル分の行。同じ位置に2つあるときと、分け方が細かすぎるときは、行を分ける */
function rows(measure: number, channel: string, list: readonly Cell[]): string[] {
  const layers: Cell[][] = [];
  for (const c of list) {
    const layer = layers.find((l) => l.every((x) => Math.abs(x.p - c.p) > 1e-9));
    if (layer) layer.push(c);
    else layers.push([c]);
  }
  const head = `#${String(measure).padStart(3, '0')}${channel}:`;
  const line = (cells: readonly Cell[], d: number) => {
    const out = new Array<string>(d).fill('00');
    for (const c of cells) out[Math.round(c.p * d)] = c.id;
    return head + out.join('');
  };
  return layers.flatMap((layer) => {
    const sizes = layer.map((c) => cellsOf(c.p));
    const all = sizes.reduce((a, b) => (a > MAX_CELLS ? a : (a * b) / gcd(a, b)), 1);
    if (all <= MAX_CELLS) return [line(layer, all)];
    return [...new Set(sizes)].map((d) => line(layer.filter((_, i) => sizes[i] === d), d));
  });
}

export function writeBms(original: string, notes: readonly EditNote[], { title, level }: { title: string; level: string }): string {
  const source: ParsedBms = parseBms(original);
  const kept = keptLines(original);
  const lengths = new Map(kept.flatMap((l) => {
    const m = /^#(\d{3})02:(.*)$/.exec(l.trim());
    return m ? [[Number(m[1]), Number(m[2]) || 1] as const] : [];
  }));
  const last = Math.max(...notes.map((n) => n.end ?? n.t), ...source.notes.map((n) => n.t), 0);
  const starts = [0];
  while (starts.at(-1)! <= last + SAME) starts.push(starts.at(-1)! + (lengths.get(starts.length - 1) ?? 1) * 4);
  if (starts.length > 1000) throw new Error('小節が多すぎます（999 まで）');

  // 使われていない番号を、音のないノーツに使う
  const used = new Set([...original.matchAll(/^\s*#WAV([0-9A-Z]{2})/gim)].map((m) => m[1].toUpperCase()));
  let silent = '';
  for (let i = 36 * 36 - 1; i > 0 && !silent; i--) {
    const id = DIGITS[Math.floor(i / 36)] + DIGITS[i % 36];
    if (!used.has(id)) silent = id;
  }

  const pool = source.notes.flatMap((n) => {
    const id = source.sound.keys.get(n.id);
    return id ? [{ t: n.t, l: n.l, id }] : [];
  });
  const at = new Map<number, typeof pool>();
  for (const s of pool) {
    const key = Math.round(s.t / SAME);
    at.set(key, [...(at.get(key) ?? []), s]);
  }
  const sounds = new Map<EditNote, string>();
  const take = (n: EditNote, same: boolean) => {
    if (sounds.has(n)) return;
    const key = Math.round(n.t / SAME);
    for (const k of [key, key - 1, key + 1]) {
      const list = at.get(k);
      const i = list?.findIndex((s) => !same || s.l === n.l) ?? -1;
      if (i < 0) continue;
      sounds.set(n, list![i].id);
      list!.splice(i, 1);
      return;
    }
  };
  // 同じ鍵の音を先に決めてから、残りを分ける
  for (const same of [true, false]) for (const n of notes) take(n, same);

  const cells = new Map<string, Cell[]>();
  const put = (t: number, channel: string, id: string) => {
    let m = starts.findLastIndex((s) => s <= t + SAME / 2);
    let p = (t - starts[m]) / ((starts[m + 1] ?? starts[m] + 4) - starts[m]);
    if (p > 1 - 1e-9) [m, p] = [m + 1, 0];
    const key = `${m}/${channel}`;
    cells.set(key, [...(cells.get(key) ?? []), { p: Math.max(0, p), id }]);
  };
  for (const n of [...notes].sort((a, b) => a.t - b.t || a.l - b.l)) {
    const id = sounds.get(n) ?? silent;
    const long = n.end !== undefined && n.end > n.t + SAME;
    put(n.t, `${long ? 5 : 1}${CHANNEL[n.l]}`, id);
    if (long) put(n.end!, `5${CHANNEL[n.l]}`, id);
  }
  for (const list of at.values()) for (const s of list) put(s.t, '01', s.id);

  const clean = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();
  const isBody = (l: string) => /^#\d{3}/.test(l.trim());
  return [
    `#TITLE ${clean(title)}`, `#PLAYLEVEL ${clean(level) || '0'}`, '#LNTYPE 1',
    ...kept.filter((l) => !isBody(l)),
    '',
    ...kept.filter(isBody),
    ...[...cells].sort(([a], [b]) => parseInt(a) - parseInt(b) || a.localeCompare(b)).flatMap(([key, list]) => rows(parseInt(key), key.split('/')[1], list)),
    '',
  ].join('\r\n');
}

let table: Map<string, number[]> | null = null;
/** ほかの BMS プレイヤーでも読めるよう、Shift_JIS にする。表せない字があれば UTF-8 のまま */
export function encodeBms(text: string): Uint8Array<ArrayBuffer> {
  if (!table) {
    table = new Map();
    const decoder = new TextDecoder('shift_jis');
    const add = (bytes: number[]) => {
      const c = decoder.decode(new Uint8Array(bytes));
      if (c !== '\uFFFD' && [...c].length === 1 && !table!.has(c)) table!.set(c, bytes);
    };
    for (let a = 0; a < 256; a++) if (a < 0x81 || (a > 0xa0 && a < 0xe0)) add([a]);
    for (let a = 0x81; a < 0xfd; a++) if (a < 0xa0 || a > 0xdf) for (let b = 0x40; b < 0xfd; b++) if (b !== 0x7f) add([a, b]);
  }
  const out: number[] = [];
  for (const c of text) {
    const bytes = table.get(c);
    if (!bytes) return new TextEncoder().encode(text);
    out.push(...bytes);
  }
  return new Uint8Array(out);
}
