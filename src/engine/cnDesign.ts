import type { CnStyle, DifficultyLevel } from './types';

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
}

const ANCHOR_LEVELS = [1, 6, 11, 16] as const;

/** 上の4つのレベルでの値。間は直線でつなぐ */
const ANCHORS: Record<keyof CnLoad, readonly [number, number, number, number]> = {
  start: [0.45, 0.6, 0.68, 0.58],
  double: [0, 0.05, 0.16, 0.22],
  overlap: [0, 0.03, 0.08, 0.12],
  relay: [0.25, 0.35, 0.48, 0.64],
  restBeats: [1.5, 1, 0.5, 0.5],
  holdTaps: [0.12, 0.38, 0.45, 0.5],
  tight: [0, 0.12, 0.42, 0.6],
  holdChord: [0, 0.08, 0.2, 0.18],
  startTap: [0.05, 0.15, 0.32, 0.5],
  endTap: [0.1, 0.45, 0.4, 0.5],
  holdScratch: [0, 0, 0.1, 0.05],
  freeTaps: [1.3, 1.46, 1.46, 1.6],
};

/** 16小節の前半は CN を軽く、後半は重くする。Lv.6 から広げる */
const SWELL_MEASURES = 8;
const SWELL_MAX = 0.4;

const between = (values: readonly number[], level: number): number => {
  const i = Math.min(2, Math.floor((level - 1) / 5));
  return values[i] + ((values[i + 1] - values[i]) * (level - ANCHOR_LEVELS[i])) / 5;
};

/** 混合は2小節ごとに、押さえる形と持ち替える形を切り替える */
const isSwapMeasure = (style: CnStyle, measureIdx: number): boolean =>
  style === 'complex-swap' || (style === 'mixed' && Math.floor(measureIdx / 2) % 2 === 1);

export function cnLoadAt(level: DifficultyLevel, style: CnStyle, measureIdx: number): CnLoad {
  const base = Object.fromEntries(
    Object.entries(ANCHORS).map(([key, values]) => [key, between(values, level)])
  ) as unknown as CnLoad;
  const depth = SWELL_MAX * Math.min(1, Math.max(0, (level - 5) / 5));
  const swell = Math.floor(measureIdx / SWELL_MEASURES) % 2 === 0 ? 1 - depth : 1 + depth;
  const load: CnLoad = {
    ...base,
    start: Math.min(1, base.start * swell),
    relay: Math.min(0.9, base.relay * swell),
    double: base.double * swell,
    overlap: base.overlap * swell,
    holdTaps: base.holdTaps * swell ** 1.3,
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
export const cnLengths = (level: DifficultyLevel): readonly number[] =>
  level <= 5 ? [1, 1.5, 2, 2] : level <= 10 ? [1, 1, 1.5, 2, 3] : [0.75, 0.75, 1, 1.5, 2, 3];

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

export const startsCnAt = (level: DifficultyLevel, measureIdx: number): boolean =>
  level <= 3 ? measureIdx % 4 !== 3 : CN_ZONE[measureIdx % CN_ZONE.length];
