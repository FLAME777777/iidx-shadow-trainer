import { isBmsCn } from './cnBms';
import { levelBandIndex } from './levels';
import type { ChartNote, GeneratorConfig } from './types';

/**
 * 実譜面に見られない密度の組み合わせを作らないための上限。鍵盤だけを間引き、皿と CN は変えない。
 * 値は実譜面の2秒間ごとの集計（docs/level-design.md）。
 */

/** 帯の番号（0 = ☆9 〜 9 = ☆12 S+）を、上限表の行へ */
const LIMIT_ROW = [0, 0, 1, 1, 1, 2, 2, 3, 3, 4];

/** 皿が2枚/秒以上のときの、鍵盤の上限（打/秒）。順に 2・4・6・8・10・12枚/秒〜 */
const WITH_SCRATCH = [
  [12, 9, 6, 5, 4, 3],
  [16, 13, 11, 9, 7, 7],
  [19, 17, 13, 10, 10, 10],
  [22, 20, 17, 14, 12, 12],
  [25, 23, 20, 19, 15, 14],
];
/** 皿がほとんどないときの、2秒間の鍵盤の上限（打/秒） */
const KEYS_ONLY = [25, 26, 30, 37, 37];

const PAIR_WINDOW_MS = 2000;
/** 皿の量によらない上限。4秒間は実譜面の最大、16秒間は☆12 S 以上の実譜面の上位5% */
const longWindows = (row: number) => [
  { ms: 4000, perSecond: 31 },
  { ms: 16000, perSecond: [22, 22, 22, 25, 26.5][row] },
];
const STEP_MS = 250;

export function keyLimitPerSecond(row: number, scratchPerSecond: number): number {
  if (scratchPerSecond < 2) return KEYS_ONLY[row];
  return WITH_SCRATCH[row][Math.min(5, Math.floor(scratchPerSecond / 2) - 1)];
}

/** 消す順番。和音の2鍵目以降を先に、次に拍の裏を消し、流れの骨組みを残す */
function removalOrder(keys: ChartNote[]): ChartNote[] {
  let lastMs = -1;
  let depth = 0;
  return keys
    .map((note) => {
      depth = Math.abs(note.timeMs - lastMs) < 1 ? depth + 1 : 0;
      lastMs = note.timeMs;
      const eighths = note.t * 2;
      const offBeat = Math.abs(eighths - Math.round(eighths)) < 1e-6 ? 0 : 1;
      return { note, cost: depth * 2 + offBeat, order: (note.id * 0x9e3779b1) >>> 0 };
    })
    .sort((a, b) => b.cost - a.cost || a.order - b.order)
    .map((x) => x.note);
}

export function capDensity(
  notes: readonly ChartNote[],
  config: Pick<GeneratorConfig, 'mode' | 'level' | 'cnRange'>
): ChartNote[] {
  if (notes.length === 0) return [];
  const sorted = [...notes].sort((a, b) => a.timeMs - b.timeMs || a.l - b.l);
  // BMS には、IIDX の実譜面から取った上限を当てはめない
  if (isBmsCn(config)) return sorted;
  const row = LIMIT_ROW[Math.max(0, levelBandIndex(config.mode, config.level))];
  const removed = new Set<ChartNote>();
  const first = sorted[0].timeMs;
  const last = sorted[sorted.length - 1].timeMs;

  const sweep = (windowMs: number, limitOf: (scratches: number) => number) => {
    let from = 0;
    for (let at = first; at <= last; at += STEP_MS) {
      while (from < sorted.length && sorted[from].timeMs < at) from++;
      const keys: ChartNote[] = [];
      let scratches = 0;
      for (let i = from; i < sorted.length && sorted[i].timeMs < at + windowMs; i++) {
        if (sorted[i].l === 0) scratches++;
        else if (!removed.has(sorted[i])) keys.push(sorted[i]);
      }
      let excess = keys.length - Math.floor(limitOf(scratches));
      if (excess <= 0) continue;
      for (const note of removalOrder(keys)) {
        if (excess <= 0) break;
        if (note.type === 1) continue;
        removed.add(note);
        excess--;
      }
    }
  };

  const seconds = PAIR_WINDOW_MS / 1000;
  sweep(PAIR_WINDOW_MS, (scratches) => keyLimitPerSecond(row, scratches / seconds) * seconds);
  for (const w of longWindows(row)) sweep(w.ms, () => (w.perSecond * w.ms) / 1000);
  return sorted.filter((n) => !removed.has(n));
}
