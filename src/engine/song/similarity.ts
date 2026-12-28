import type { BmsChartData } from '../bms/bmsChart';
import { popcount, stepsOf, within } from './steps';
import type { Step } from './steps';

/** 似すぎを防ぐ基準。人が「似すぎ／適切」を見て調整できるよう、まとめて置く */
export interface SimilarityLimits {
  onsetF1: number;
  countCorrelation: number;
  moveOverlap: number;
  /** RANDOM をかけても同じになる並びが、何まとまり続いてよいか */
  sharedRun: number;
}
export const DEFAULT_LIMITS: SimilarityLimits = { onsetF1: 0.55, countCorrelation: 0.5, moveOverlap: 0.2, sharedRun: 12 };

export interface Similarity {
  /** 打鍵の時刻が 20ms 以内で一致する割合 */
  onsetF1: number;
  /**
   * 元の区間を1〜4拍ずらして自分と重ねたときの一致率。
   * 16分が続く区間では、別の譜面でも時刻は必ずそろう。その分を差し引いて見るための目安
   */
  onsetSelf: number;
  /** 16分ごとの同時押しの数の、相関 */
  countCorrelation: number;
  /** 同じく、ずらした自分との相関。8分だけの区間などでは、叩く場所が同じだけで高くなる */
  countSelf: number;
  /** 指の動き（いちばん左の鍵の移動と、押す数）が4つ続けて同じになる割合。左右を裏返したものとも比べる */
  moveOverlap: number;
  /** 鍵盤を入れ替えると元と同じになる並びの、いちばん長い続き（まとまりの数） */
  sharedRun: number;
}

const HIT_MS = 20;

export function onsetF1(a: readonly number[], b: readonly number[]): number {
  let [i, j, hits] = [0, 0, 0];
  while (i < a.length && j < b.length) {
    if (Math.abs(a[i] - b[j]) <= HIT_MS) { hits++; i++; j++; }
    else if (a[i] < b[j]) i++;
    else j++;
  }
  return a.length + b.length === 0 ? 0 : (2 * hits) / (a.length + b.length);
}

function correlation(a: readonly number[], b: readonly number[]): number {
  const n = Math.min(a.length, b.length);
  const mean = (v: readonly number[]) => v.slice(0, n).reduce((s, x) => s + x, 0) / n;
  const [ma, mb] = [mean(a), mean(b)];
  let [ab, aa, bb] = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    ab += (a[i] - ma) * (b[i] - mb);
    aa += (a[i] - ma) ** 2;
    bb += (b[i] - mb) ** 2;
  }
  return aa === 0 || bb === 0 ? 0 : ab / Math.sqrt(aa * bb);
}

const GRAM = 4;
const lowest = (mask: number) => Math.log2(mask & -mask);
const mirrored = (mask: number) => { let m = 0; for (let k = 0; k < 7; k++) if (mask & (1 << k)) m |= 1 << (6 - k); return m; };
const grams = (masks: readonly number[]): string[] => {
  const moves = masks.slice(1).map((m, i) => `${lowest(m) - lowest(masks[i])}/${popcount(m)}`);
  return moves.slice(GRAM - 1).map((_, i) => moves.slice(i, i + GRAM).join());
};
/** a の並びのうち、b にもある割合。同じ並びは、b にある回数までしか数えない */
function overlap(a: readonly string[], b: readonly string[]): number {
  const left = new Map<string, number>();
  for (const g of b) left.set(g, (left.get(g) ?? 0) + 1);
  let hits = 0;
  for (const g of a) {
    const n = left.get(g) ?? 0;
    if (n > 0) { hits++; left.set(g, n - 1); }
  }
  return a.length === 0 ? 0 : hits / a.length;
}

/** 鍵盤の入れ替えで重なる並びの、最長の続き。RANDOM で隠れただけの写しを見つける */
export function sharedRun(a: readonly number[], b: readonly number[]): number {
  let best = 0;
  for (let i = 0; i + best < a.length; i++) {
    for (let j = 0; j + best < b.length; j++) {
      // 鍵ごとに「どの鍵へ移るか」の候補を絞っていき、矛盾したら終わり
      const to = new Array<number>(7).fill(127);
      let n = 0;
      while (i + n < a.length && j + n < b.length && popcount(a[i + n]) === popcount(b[j + n])) {
        let ok = true;
        for (let k = 0; k < 7 && ok; k++) {
          to[k] &= a[i + n] & (1 << k) ? b[j + n] : 127 & ~b[j + n];
          ok = to[k] !== 0;
        }
        if (!ok) break;
        n++;
      }
      if (n > best) best = n;
    }
  }
  return best;
}

const counts = (steps: readonly Step[], from: number, beats: number): number[] => {
  const out = new Array<number>(Math.ceil(beats * 4)).fill(0);
  for (const s of steps) {
    const at = Math.round((s.beat - from) * 4);
    if (at >= 0 && at < out.length) out[at] += popcount(s.mask);
  }
  return out;
};

export interface Region { data: BmsChartData; fromBeat: number; toBeat: number }

/** 作った区間を、元の同じ難所と頭をそろえて比べる。写しの検査だけは、曲全体を相手にする */
export function compareRegions(made: Region, original: Region, whole = stepsOf(original.data.notes)): Similarity {
  const cut = ({ data, fromBeat, toBeat }: Region) => stepsOf(within(data.notes, fromBeat, toBeat));
  const [a, b] = [cut(made), cut(original)];
  const [ta, tb] = [a, b].map((s) => s.map((x) => x.timeMs - (s[0]?.timeMs ?? 0)));
  const beatMs = 60_000 / original.data.timeline.findLast((s) => !s.stop && s.beat <= original.fromBeat + 1e-6)!.bpm;
  const beats = Math.min(made.toBeat - made.fromBeat, original.toBeat - original.fromBeat);
  const masks = (s: readonly Step[]) => s.map((x) => x.mask);
  const [ga, gb] = [grams(masks(a)), grams(masks(b))];
  const length = tb.at(-1) ?? 0;
  const own = counts(b, original.fromBeat, beats);
  return {
    onsetF1: onsetF1(ta, tb),
    onsetSelf: Math.max(...[1, 2, 3, 4].map((k) => {
      const shift = k * beatMs;
      return onsetF1(tb.filter((t) => t >= shift).map((t) => t - shift), tb.filter((t) => t <= length - shift));
    })),
    countCorrelation: correlation(counts(a, made.fromBeat, beats), own),
    countSelf: Math.max(...[1, 2, 3, 4].map((k) => correlation(own.slice(k * 4), own))),
    moveOverlap: Math.max(overlap(ga, gb), overlap(ga, grams(masks(b).map(mirrored)))),
    sharedRun: sharedRun(masks(a), masks(whole)),
  };
}

export type SimilarityCheck = { [K in keyof SimilarityLimits]: boolean } & { passed: boolean; /** 同じリズムが続く区間なので、時刻と数の基準を「ずらした自分以下」に替えた */ steadyRhythm: boolean };

/** ずらした自分は端が欠ける分だけ低く出るので、少し余裕を見る */
const STEADY_MARGIN = 0.05;

export function checkSimilarity(s: Similarity, limits: SimilarityLimits = DEFAULT_LIMITS): SimilarityCheck {
  const strict = s.onsetF1 < limits.onsetF1;
  // 元の区間が、ずらした自分自身とそれ以上に一致するなら、時刻の一致は写した証拠にならない
  const steadyRhythm = !strict && s.onsetSelf >= limits.onsetF1 && s.onsetF1 <= s.onsetSelf + STEADY_MARGIN;
  const steadyCount = s.countCorrelation >= limits.countCorrelation && s.countSelf >= limits.countCorrelation && s.countCorrelation <= s.countSelf + STEADY_MARGIN;
  const each = {
    onsetF1: strict || steadyRhythm,
    countCorrelation: s.countCorrelation < limits.countCorrelation || steadyCount,
    moveOverlap: s.moveOverlap < limits.moveOverlap,
    sharedRun: s.sharedRun <= limits.sharedRun,
  };
  return { ...each, passed: Object.values(each).every(Boolean), steadyRhythm: steadyRhythm || steadyCount };
}
