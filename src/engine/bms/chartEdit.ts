import type { EditNote } from './writeBms';

/** 譜面を編集する操作（EDIT-003）。どれも新しい配列を返し、元の並びは変えない */
export const SNAPS = [4, 8, 12, 16, 24, 32, 48] as const;
const SAME = 1e-4;
/** 同じ鍵がこれより近いと、指1本では打てないものとして知らせる（ms） */
export const TOO_CLOSE_MS = 40;

const endOf = (n: EditNote): number => n.end ?? n.t;
const order = (list: EditNote[]): EditNote[] => list.sort((a, b) => a.t - b.t || a.l - b.l);

/** その鍵の、その時刻にあるノーツ。ロングの途中も含む */
export const noteAt = (notes: readonly EditNote[], l: number, t: number, near = SAME): EditNote | undefined =>
  notes.find((n) => n.l === l && t >= n.t - near && t <= endOf(n) + near);

/** 小節の頭から数えて、いちばん近い目盛り */
export function snapTo(t: number, snap: number, bars: readonly number[]): number {
  const bar = bars.findLast((b) => b <= t + SAME) ?? 0;
  const step = 4 / snap;
  const at = bar + Math.round((t - bar) / step) * step;
  const next = bars.find((b) => b > bar + SAME);
  return Math.max(0, next !== undefined && at > next ? next : at);
}

/** 置く。重なるものは置き換える */
export function putNote(notes: readonly EditNote[], note: EditNote): EditNote[] {
  const clean: EditNote = note.end !== undefined && note.end > note.t + SAME ? note : { t: note.t, l: note.l };
  return order([...notes.filter((n) => n.l !== clean.l || endOf(n) < clean.t - SAME || n.t > endOf(clean) + SAME), clean]);
}
export const removeNote = (notes: readonly EditNote[], note: EditNote): EditNote[] => notes.filter((n) => n !== note);
/** あれば消し、なければ置く */
export function toggleNote(notes: readonly EditNote[], l: number, t: number): EditNote[] {
  const there = noteAt(notes, l, t);
  return there ? removeNote(notes, there) : putNote(notes, { t, l });
}

const starts = (notes: readonly EditNote[], from: number, to: number) => notes.filter((n) => n.t >= from - SAME && n.t < to - SAME);
export const clearRange = (notes: readonly EditNote[], from: number, to: number): EditNote[] => {
  const gone = new Set(starts(notes, from, to));
  return notes.filter((n) => !gone.has(n));
};
/** 範囲の頭を 0 とした写し */
export const copyRange = (notes: readonly EditNote[], from: number, to: number): EditNote[] =>
  starts(notes, from, to).map((n) => ({ ...n, t: n.t - from, ...(n.end === undefined ? {} : { end: n.end - from }) }));
export const pasteAt = (notes: readonly EditNote[], copy: readonly EditNote[], at: number): EditNote[] =>
  copy.reduce<EditNote[]>((list, n) => putNote(list, { ...n, t: n.t + at, ...(n.end === undefined ? {} : { end: n.end + at }) }), [...notes]);
export const mirrorRange = (notes: readonly EditNote[], from: number, to: number): EditNote[] => {
  const inside = new Set(starts(notes, from, to));
  return order(notes.map((n) => (inside.has(n) && n.l > 0 ? { ...n, l: 8 - n.l } : n)));
};

/** 同じ鍵が近すぎて打てない所の、拍の位置 */
export function tooClose(notes: readonly EditNote[], msAt: (beat: number) => number): number[] {
  const last = new Map<number, number>();
  const out: number[] = [];
  for (const n of order([...notes])) {
    const before = last.get(n.l);
    if (before !== undefined && msAt(n.t) - before < TOO_CLOSE_MS) out.push(n.t);
    last.set(n.l, msAt(endOf(n)));
  }
  return out;
}
