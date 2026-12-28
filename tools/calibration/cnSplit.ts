/**
 * CN の譜面を「押さえている間」「合間」「回復できる時間」に分けて測る。実譜面と生成譜面で同じ計算を使う。
 * 指標の意味は docs/measuring.md。
 */
export interface SplitNote {
  /** 0 は皿 */
  lane: number;
  timeMs: number;
  endTimeMs?: number;
}

export interface CnSplit {
  /** 何かを押さえている時間の割合（%） */
  heldShare: number;
  /** 押さえている間の、CN 以外のノーツ（その時間1秒あたり） */
  heldDensity: number;
  /** 押さえている間の、CN 以外のノーツ（曲全体の1秒あたり） */
  heldPerSec: number;
  /** 何も押さえていない間の、CN 以外のノーツ（その時間1秒あたり） */
  freeDensity: number;
  /** CN を含む4秒区間の、全ノーツの密度の中央値 */
  cnSection: number;
  /** CN を含まない4秒区間の、全ノーツの密度の中央値。なければ NaN */
  plainSection: number;
  /** CN を含む4秒区間の割合（%） */
  cnSectionShare: number;
  /** 回復できる時間（%）。何も押さえず、1秒間のノーツが RECOVERY_RATE 以下の区間 */
  recovery: number;
}

const RECOVERY_RATE = 8;
const SECTION_MS = 4000;
const HOP_MS = 250;

const median = (values: number[]): number => {
  if (!values.length) return NaN;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function cnSplit(input: readonly SplitNote[]): CnSplit {
  const notes = [...input].sort((a, b) => a.timeMs - b.timeMs);
  const start = notes[0].timeMs;
  const end = Math.max(...notes.map((n) => n.endTimeMs ?? n.timeMs));

  // 押さえている時間を、重なりをまとめた区間にする
  const spans: [number, number][] = [];
  for (const n of notes) {
    if (n.endTimeMs === undefined) continue;
    const last = spans.at(-1);
    if (last && n.timeMs <= last[1]) last[1] = Math.max(last[1], n.endTimeMs);
    else spans.push([n.timeMs, n.endTimeMs]);
  }
  const heldMs = spans.reduce((sum, [a, b]) => sum + b - a, 0);
  // 始点・終点と同時のノーツは、押さえている間に数えない
  const inHold = (t: number) => spans.some(([a, b]) => t > a + 1 && t < b - 1);
  const overlaps = (from: number, to: number) => spans.some(([a, b]) => a < to && b > from);
  const count = (from: number, to: number) => notes.filter((n) => n.timeMs >= from && n.timeMs < to).length;

  const taps = notes.filter((n) => n.endTimeMs === undefined);
  const heldTaps = taps.filter((n) => inHold(n.timeMs)).length;

  const withCn: number[] = [];
  const plain: number[] = [];
  for (let t = start; t + SECTION_MS <= end; t += HOP_MS) {
    (overlaps(t, t + SECTION_MS) ? withCn : plain).push((count(t, t + SECTION_MS) / SECTION_MS) * 1000);
  }
  let rests = 0;
  let windows = 0;
  for (let t = start; t + 1000 <= end; t += HOP_MS) {
    windows++;
    if (!overlaps(t, t + 1000) && count(t, t + 1000) <= RECOVERY_RATE) rests++;
  }

  const sec = (end - start) / 1000;
  return {
    heldShare: (heldMs / (end - start)) * 100,
    heldDensity: heldMs > 1000 ? heldTaps / (heldMs / 1000) : 0,
    heldPerSec: heldTaps / sec,
    freeDensity: (taps.length - heldTaps) / Math.max(0.001, sec - heldMs / 1000),
    cnSection: median(withCn),
    plainSection: median(plain),
    cnSectionShare: (withCn.length / Math.max(1, withCn.length + plain.length)) * 100,
    recovery: (rests / Math.max(1, windows)) * 100,
  };
}
