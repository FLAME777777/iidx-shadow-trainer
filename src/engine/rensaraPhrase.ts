import { createRng } from './prng';
import type { DifficultyLevel, GeneratorConfig, ScratchRhythmMode } from './types';

/**
 * 連皿の並びを、4小節のまとまり（基本の形 → 反復 → 一部変化 → 締め）で作る。
 * 皿の向きは人によって違うので持たない。
 */

/** 続けて来る皿のひとかたまり。from から to まで、1拍を perBeat 等分した間隔で並ぶ（単位は拍） */
export interface ScratchRun {
  from: number;
  to: number;
  perBeat: number;
}

/** まとまりごとの濃さ */
type PhraseRole = 'light' | 'medium' | 'dense' | 'rest';

export const PHRASE_MEASURES = 4;

/** レベルごとの、皿と皿の最小間隔（ms、等倍のとき）。本アプリ独自の目安 */
const MIN_GAP_BY_LEVEL: Record<DifficultyLevel, number> = {
  1: 115, 2: 112, 3: 108, 4: 100, 5: 96, 6: 92, 7: 88, 8: 84,
  9: 80, 10: 76, 11: 72, 12: 68, 13: 64, 14: 63, 15: 62, 16: 60,
};

export const SCRATCH_MIN_GAP_RANGE = { min: 40, max: 200 } as const;

const DIVISIONS = [6, 4, 3, 2, 1]; // 24分・16分・12分・8分・4分
const FIXED_DIVISION: Record<Exclude<ScratchRhythmMode, 'musical-mix'>, number> = {
  '24': 6,
  '16': 4,
  '12': 3,
};
const EPS_MS = 0.5;

export function scratchMinGapMs(config: Pick<GeneratorConfig, 'level' | 'scratchMinGapMs'>): number {
  return config.scratchMinGapMs ?? MIN_GAP_BY_LEVEL[config.level];
}

/** 最小間隔を守れる分割のうち、perBeat 以下で最も細かいもの。どれも守れなければ4分 */
function playableDivision(perBeat: number, bpm: number, minGapMs: number): number {
  return (
    DIVISIONS.find((d) => d <= perBeat && 60000 / bpm / d >= minGapMs - EPS_MS) ??
    DIVISIONS[DIVISIONS.length - 1]
  );
}

/** 連皿で実際に使う分割（4分音符 = 4 とした値）。設定より粗くなることがある */
export function rensaraDivision(
  config: Pick<GeneratorConfig, 'level' | 'scratchMinGapMs' | 'scratchRhythm' | 'bpm'>
): number {
  const { scratchRhythm } = config;
  const wanted = scratchRhythm === 'musical-mix' ? DIVISIONS[0] : FIXED_DIVISION[scratchRhythm];
  return playableDivision(wanted, config.bpm, scratchMinGapMs(config)) * 4;
}

type Span = readonly [from: number, to: number];

/** 1小節の基本の形。必ず拍の頭から始まり、かたまりの間は1拍ほど空ける */
const MOTIFS: Record<Exclude<PhraseRole, 'rest'>, readonly (readonly Span[])[]> = {
  light: [[[0, 1]], [[2, 3]], [[0, 0.75]]],
  medium: [
    [[0, 1], [2, 3]],
    [[0, 0.75], [2, 3]],
    [[0, 2]],
  ],
  dense: [
    [[0, 2], [3, 3.75]],
    [[0, 0.75], [1, 3]],
    [[0, 3]],
  ],
};
/** 高いレベルの濃い所だけに使う、長く続く形 */
const LONG_MOTIFS: readonly (readonly Span[])[] = [[[0, 3.75]], [[0, 1.75], [2, 3.75]]];
const LONG_FROM_LEVEL = 10;

function roleOf(phrase: number, isMix: boolean, rng: () => number): PhraseRole {
  // 混合譜面では、ほかの傾向の小節が休みの役目をする
  if (isMix) return phrase % 2 === 0 ? 'medium' : 'dense';
  const place = phrase % 4;
  if (place === 0) return phrase === 0 || rng() < 0.6 ? 'medium' : 'light';
  if (place === 1) return 'dense';
  if (place === 2) return 'rest';
  return rng() < 0.5 ? 'dense' : 'medium';
}

const pick = <T>(items: readonly T[], rng: () => number): T => items[Math.floor(rng() * items.length)];

/**
 * まとまりの中の1小節ぶんの連皿。Seed とまとまりの番号だけで決まるので、
 * 無限モードで途中から作っても続きが合う。
 */
export function buildRensaraMeasure(
  config: Pick<GeneratorConfig, 'seed' | 'level' | 'scratchRhythm' | 'scratchMinGapMs'>,
  bpm: number,
  /** 何番目のまとまりか（0始まり） */
  phrase: number,
  /** まとまりの中の何小節目か（0〜3） */
  place: number,
  /** ほかの傾向と交互に出す譜面か */
  isMix: boolean
): ScratchRun[] {
  const rng = createRng((config.seed ^ Math.imul(phrase + 1, 0x9e3779b1)) >>> 0);
  const { level, scratchRhythm } = config;
  const minGapMs = scratchMinGapMs(config);
  const role = roleOf(phrase, isMix, rng);
  const fit = (perBeat: number) => playableDivision(perBeat, bpm, minGapMs);

  // 分割はまとまりの中でそろえ、変化のところだけ別の分割を混ぜる
  let base: number;
  let accent: number;
  if (scratchRhythm === 'musical-mix') {
    const roll = rng();
    base = fit(roll < 0.65 ? 4 : 3);
    accent = fit(rng() < 0.6 ? 6 : base === 4 ? 3 : 4);
  } else {
    base = fit(FIXED_DIVISION[scratchRhythm]);
    accent = base;
  }

  const wantsLong = level >= LONG_FROM_LEVEL && role === 'dense' && rng() < 0.6;
  const motif = role === 'rest' ? [] : pick(wantsLong ? LONG_MOTIFS : MOTIFS[role], rng);
  const change = rng();
  const run = ([from, to]: Span, perBeat = base): ScratchRun => ({ from, to, perBeat });

  if (role === 'rest') {
    // 中級以上は後半から少しずつ戻す
    if (level < 7 || place < 2) return [];
    return place === 2 ? [run([0, 1])] : [run([0, 1]), run([2, 3])];
  }
  if (place <= 1) return motif.map((s) => run(s));
  if (place === 2) {
    const head = motif.slice(0, -1).map((s) => run(s));
    const last = motif[motif.length - 1];
    if (accent !== base && last[1] - last[0] <= 1) return [...head, run(last, accent)];
    if (accent !== base) {
      // 長いかたまりは、終わりの1拍だけ分割を変える
      const turn = Math.floor(last[1] - 0.5);
      return [...head, run([last[0], turn - 1 / base]), run([turn, last[1]], accent)];
    }
    if (change < 0.5 && last[1] < 3) return [...head, run([last[0], last[1] + 1])];
    if (last[0] === 0) return [run([0, 0.75]), run([2, 3])];
    // すでに短いかたまりは、これ以上短くせず、小節全体をつなげる
    return last[1] - last[0] > 0.75 ? [...head, run([last[0], last[0] + 0.75])] : [run([0, 3])];
  }
  // 締め: 最後は拍の上で終わり、4拍目を空ける
  if (role === 'dense') return [run([0, level >= LONG_FROM_LEVEL ? 3 : 2])];
  return [run(motif[0][0] === 0 ? [0, 1] : [2, 3])];
}

/** かたまりに含まれる皿の位置（小節頭からの拍） */
export function runBeats({ from, to, perBeat }: ScratchRun): number[] {
  const count = Math.floor((to - from) * perBeat + 1e-6) + 1;
  return Array.from({ length: count }, (_, i) => from + i / perBeat);
}
