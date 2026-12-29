import type { BmsChartData } from '../bms/bmsChart';
import type { ChartNote } from '../types';

/** 解析の版。式を変えたら上げる。解析結果は、元データのハッシュとこの版に結びつける */
export const SONG_ENGINE_VERSION = '1.9.0';

/** ほぼ同時に押すひとまとまり。ズレ（数十ms の時間差）は、まとめて1つと数え、印だけ付ける */
export interface Step {
  timeMs: number;
  beat: number;
  notes: ChartNote[];
  /** 鍵盤だけのビット。1鍵が 1 */
  mask: number;
  /** 鍵盤の中での時間差（ms）。そろっていれば 0 */
  spreadMs: number;
}

const SAME_MS = 3;
/** これ以内の時間差は、譜面の刻みに乗っていなければズレとみなす */
const MICRO_MS = 45;
/** 32分・24分・48分。この長さちょうどの間隔は、ズレではなく細かいリズム */
const FINE_GRIDS = [1 / 8, 1 / 6, 1 / 12];
const GRID_TOLERANCE = 0.006;

/** 隣の鍵へ同じ向きに least 打以上続く流れに乗っている打鍵の割合。同時押しの中に隠れた階段も数える */
export function climbShare(masks: readonly number[], least = 4): number {
  const on = new Uint8Array(masks.length);
  const has = (i: number, lane: number) => lane >= 0 && lane < 7 && !!((masks[i] ?? 0) & (1 << lane));
  for (const d of [1, -1]) {
    for (let i = 0; i < masks.length; i++) {
      for (let lane = 0; lane < 7; lane++) {
        if (!has(i, lane) || (i > 0 && has(i - 1, lane - d))) continue;
        let n = 1;
        while (i + n < masks.length && has(i + n, lane + d * n)) n++;
        if (n >= least) on.fill(1, i, i + n);
      }
    }
  }
  return on.reduce((s, v) => s + v, 0) / Math.max(1, masks.length);
}

export const popcount = (mask: number): number => {
  let n = 0;
  for (let m = mask; m; m &= m - 1) n++;
  return n;
};

/** 鍵盤のまとまり。皿は含まない */
export function stepsOf(notes: readonly ChartNote[]): Step[] {
  const steps: Step[] = [];
  for (const n of notes) {
    if (n.l === 0) continue;
    const last = steps.at(-1);
    const gap = last ? n.timeMs - last.timeMs - last.spreadMs : Infinity;
    const beats = last ? n.t - last.notes.at(-1)!.t : 0;
    const joined = last && last.timeMs + MICRO_MS >= n.timeMs && (gap <= SAME_MS || !FINE_GRIDS.some((g) => Math.abs(beats - g) < GRID_TOLERANCE));
    if (joined && !(last.mask & (1 << (n.l - 1)))) {
      last.notes.push(n);
      last.mask |= 1 << (n.l - 1);
      last.spreadMs = Math.max(last.spreadMs, n.timeMs - last.timeMs);
    } else steps.push({ timeMs: n.timeMs, beat: n.t, notes: [n], mask: 1 << (n.l - 1), spreadMs: 0 });
  }
  for (const s of steps) if (s.spreadMs <= SAME_MS) s.spreadMs = 0;
  return steps;
}

export const within = <T extends { t: number }>(notes: readonly T[], from: number, to: number): T[] => notes.filter((n) => n.t >= from - 1e-6 && n.t < to - 1e-6);

/** 16分とみなす、いちばん長い間隔（拍） */
export const CLOSE = 0.27;
/** 同じ鍵を16分以下の間隔で続けて叩く、最大の回数。続かなければ 1 */
export function closeRunOf(notes: readonly { t: number; l: number }[]): number {
  let most = 1;
  for (let lane = 1; lane <= 7; lane++) {
    let [run, last] = [0, -Infinity];
    for (const n of notes) {
      if (n.l !== lane) continue;
      run = n.t - last <= CLOSE ? run + 1 : 1;
      last = n.t;
      most = Math.max(most, run);
    }
  }
  return most;
}

/** 1拍を48に割った目盛りで、打鍵と皿を合わせた隣どうしの間隔。譜面の刻みにない半端なもの（ズレ）は数えない */
const TICKS = 48;
const FINE: ReadonlySet<number> = new Set([1, 5, 7, 10, 11]);
export function spacingsOf(notes: readonly ChartNote[]): number[] {
  const at = [...new Set([...stepsOf(notes).map((s) => s.beat), ...notes.filter((n) => n.l === 0).map((n) => n.t)].map((b) => Math.round(b * TICKS)))].sort((a, b) => a - b);
  return at.slice(1).map((b, i) => b - at[i]).filter((g) => !FINE.has(g));
}
/** いちばん細かい間隔。1、2回だけの例外は数えない。まばらな所でも、8分までは細かいとみなさない */
export function tightOf(notes: readonly ChartNote[]): number {
  const gaps = spacingsOf(notes);
  const least = Math.max(2, gaps.length * 0.02);
  return Math.min(TICKS / 2, ...[...new Set(gaps)].filter((g) => gaps.filter((x) => x === g).length >= least));
}

/** 拍から時刻へ */
export function clockOf(timeline: BmsChartData['timeline']): (beat: number) => number {
  return (beat) => {
    let at = timeline[0];
    for (const s of timeline) {
      if (s.beat > beat + 1e-9) break;
      // 同じ拍に停止とその次の区間が並ぶ。後ろの方が、止まり終えた時刻を持つ
      if (!s.stop) at = s;
    }
    return at.timeMs + ((beat - at.beat) * 60_000) / at.bpm;
  };
}
