import { topProgress } from './levels';
import type { CnLength, CnStyle, DifficultyLevel } from './types';

/**
 * CN の譜面の難しさ。物量（密度）とは別に、拘束と読み取りにくさをレベルごとに決める。
 * 値は CN の多い実譜面の集計に合わせたもの（docs/level-design.md）。
 * 指の割り当ては仮定せず、押さえている鍵と残っている鍵の関係だけを使う。
 */
export interface CnLoad {
  /** 何も押さえていない拍で、CN を始める確率 */
  start: number;
  /** 2本を同時に始める確率 */
  double: number;
  /** 押さえている間に、別の CN を重ねる確率（拍ごと） */
  overlap: number;
  /** 離してすぐ、別の鍵盤で次の CN を始める確率（持ち替え） */
  relay: number;
  /** 離してから次の CN までの最短の休み（拍） */
  restBeats: number;
  /** 押さえている間に叩く量。目標密度に対する割合 */
  holdTaps: number;
  /** 押さえている鍵の隣や、押さえている鍵をまたぐ位置を叩いてよい確率 */
  tight: number;
  /** 押さえている間に、2鍵を同時に叩く確率 */
  holdChord: number;
  /** CN の始点と同時か直後に、ふつうのノーツを叩かせる確率。直前の16分はこの2倍 */
  startTap: number;
  /** CN の終点と同時か直後に、ふつうのノーツを叩かせる確率 */
  endTap: number;
  /** 押さえている間に、皿を重ねてよい確率 */
  holdScratch: number;
  /** 押さえていない間の量。目標密度に対する割合 */
  freeTaps: number;
  /** 押さえていない間、山以外で16分の裏を空ける確率。16分を流し続けると、CN の合間が休みにならない */
  freeRest: number;
  /** 重ねた CN の片方だけが先に終わってよい確率。だめなら終わりをそろえる */
  splitEnd: number;
  /** 押さえていない間の皿の量。設定の皿の割合に対する倍率 */
  freeScratch: number;
}

const ANCHOR_LEVELS = [1, 6, 11, 16] as const;

/** 上の4つのレベルでの値。間は直線でつなぐ */
const ANCHORS: Record<keyof CnLoad, readonly [number, number, number, number]> = {
  start: [0.46, 0.6, 0.68, 0.53],
  double: [0, 0.05, 0.16, 0.22],
  overlap: [0, 0.03, 0.08, 0.12],
  relay: [0.25, 0.35, 0.48, 0.61],
  restBeats: [1.5, 1, 0.5, 0.5],
  holdTaps: [0.12, 0.48, 0.38, 0.43],
  tight: [0, 0.12, 0.42, 0.6],
  holdChord: [0, 0.08, 0.2, 0.18],
  startTap: [0.05, 0.2, 0.36, 0.5],
  endTap: [0.1, 0.45, 0.4, 0.5],
  holdScratch: [0, 0, 0.1, 0.05],
  freeTaps: [1.22, 1.38, 1.4, 1.45],
  freeRest: [0, 0.4, 0.36, 0.08],
  splitEnd: [0, 0.1, 1, 1],
  freeScratch: [1, 2, 3, 5],
};

/** 16小節の前半は CN を軽く、後半は重くする。Lv.6 から広げる */
const SWELL_MEASURES = 8;
const SWELL_MAX = 0.4;

/** Lv.13 から、押さえている間の打鍵に足す量。CN の時間が減る分、CN の区間の中は濃くする */
const TOP_HOLD_TAPS = 0.1;

const between = (values: readonly number[], level: number): number => {
  const i = Math.min(2, Math.floor((level - 1) / 5));
  return values[i] + ((values[i + 1] - values[i]) * (level - ANCHOR_LEVELS[i])) / 5;
};

/** 混合は2小節ごとに、押さえる形と持ち替える形を切り替える */
const isSwapMeasure = (style: CnStyle, measureIdx: number): boolean =>
  style === 'complex-swap' || (style === 'mixed' && Math.floor(measureIdx / 2) % 2 === 1);

/** 長さを選んだときの調整。長くすると押さえる量が、短くすると始点・終点の数と CN の合間が増えるので、それぞれ抑える */
const LENGTH_TUNING: Record<CnLength, Pick<CnLoad, 'start' | 'overlap' | 'relay' | 'restBeats' | 'holdTaps' | 'freeTaps'>> = {
  long: { start: 0.75, overlap: 0.4, relay: 1.1, restBeats: 1, holdTaps: 0.9, freeTaps: 1.05 },
  short: { start: 0.95, overlap: 1, relay: 0.55, restBeats: 1, holdTaps: 1.3, freeTaps: 0.8 },
};

export function cnLoadAt(
  level: DifficultyLevel,
  style: CnStyle,
  measureIdx: number,
  length?: CnLength
): CnLoad {
  const base = Object.fromEntries(
    Object.entries(ANCHORS).map(([key, values]) => [key, between(values, level)])
  ) as unknown as CnLoad;
  if (length) {
    const tuning = LENGTH_TUNING[length];
    for (const key of Object.keys(tuning) as (keyof typeof tuning)[]) base[key] *= tuning[key];
  }
  // 後半が CN のない区間になる所では、前半を軽くしない
  const depth = isPlainHalf(level, measureIdx | 8) ? 0 : SWELL_MAX * Math.min(1, Math.max(0, (level - 5) / 5));
  const swell = Math.floor(measureIdx / SWELL_MEASURES) % 2 === 0 ? 1 - depth : 1 + depth;
  const load: CnLoad = {
    ...base,
    start: Math.min(1, base.start * swell),
    relay: Math.min(0.9, base.relay * swell),
    double: base.double * swell,
    overlap: base.overlap * swell,
    holdTaps: (base.holdTaps + TOP_HOLD_TAPS * topProgress(level)) * swell ** 1.6,
  };
  if (!isSwapMeasure(style, measureIdx)) return load;
  return {
    ...load,
    relay: Math.min(0.9, load.relay * 1.8),
    overlap: load.overlap * 1.4,
    holdTaps: load.holdTaps * 0.6,
  };
}

/** CN の長さ（拍）。低いレベルは、押さえて離すまでを落ち着いて行える長さだけにする */
export const cnLengths = (level: DifficultyLevel, length?: CnLength): readonly number[] =>
  length === 'long'
    ? level <= 5 ? [2, 3, 4] : [1, 2, 3, 4, 6]
    : length === 'short'
      ? level <= 5 ? [0.5, 1] : [0.5, 0.5, 0.75]
      : level <= 5 ? [1, 1.5, 2, 2] : level <= 10 ? [1, 1, 1.5, 2, 3] : [0.75, 0.75, 1, 1.5, 2, 3];

/** 打鍵の刻み（16分いくつごとか）。低いレベルは8分まで */
export const cnTapStep = (level: DifficultyLevel): 1 | 2 => (level <= 4 ? 2 : 1);

/** 持ち替えでは、前の CN を次の始点よりこれだけ早く終える（拍）。実譜面も20ms 前後あける */
export const RELAY_GAP_BEATS = 1 / 16;

/**
 * 皿の長押し中に、CN の譜面で同時に使う鍵盤の数。実譜面では皿の長押しと鍵盤の CN はほとんど重ならないので、
 * CN はふつうのノーツに変える。低いレベルでは、拍の頭か2拍ごとだけを残す。
 */
export const cnKeysWhileSpinning = (level: DifficultyLevel) => ({
  keys: level <= 5 ? 1 : level <= 13 ? 2 : 3,
  keepsCn: false,
  /** この拍ごとの位置だけを残す。0 ならすべて */
  everyBeats: level <= 3 ? 2 : level <= 5 ? 1 : 0,
});

/**
 * CN を始める小節（8小節の周期）。実譜面の CN は曲全体に散らず、数小節かたまって出て、しばらく出ない。
 * 低いレベルは4小節に1小節だけ休む。
 */
const CN_ZONE = [true, true, true, false, true, true, false, false];

/**
 * 16小節の後半8小節を、CN のない濃い区間にするか。実譜面の ☆12 S+ は A+〜S より CN の時間が短く、CN と合間が別の区間に分かれる。
 * Lv.13 で4回に1回、Lv.16 で毎回。
 */
export const isPlainHalf = (level: DifficultyLevel, measureIdx: number): boolean => {
  if (measureIdx % 16 < 8) return false;
  const cycle = Math.floor(measureIdx / 16);
  const share = topProgress(level);
  return Math.floor((cycle + 1) * share) > Math.floor(cycle * share);
};

/** Lv.13 からは、CN の区間の終わりの1小節で手を休める。目標密度に対する割合 */
const BREATHER = 0.4;
export const breatherAt = (level: DifficultyLevel, measureIdx: number): number =>
  topProgress(level) > 0 && measureIdx % 16 === 7 ? BREATHER : 1;

export const startsCnAt = (level: DifficultyLevel, measureIdx: number): boolean =>
  level <= 3
    ? measureIdx % 4 !== 3
    : CN_ZONE[measureIdx % CN_ZONE.length] && !isPlainHalf(level, measureIdx);

/**
 * CN の譜面で、皿の長押しを置く間隔（小節）。CN と組み合わさると難しくなるので、低いレベルほど減らす。
 * それより短い譜面でも、1つは出る。
 */
export const spinEvery = (level: DifficultyLevel): number => (level <= 5 ? 64 : level <= 10 ? 32 : 16);
