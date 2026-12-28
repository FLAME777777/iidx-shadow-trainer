import type { TargetLamp } from '../bms/bmsPlay';
import { TARGET_LAMPS } from '../bms/bmsPlay';
import type { Observation } from './observations';
import type { AbilitySettings } from './settings';

/**
 * 達成した譜面の難易度の分布から、地力を読む。
 * 上の方だけを見るので、昔に付けたまま放置した低いランプや、易しい譜面をいくら遊んでも下がらない。
 */

/** これより少ないと、分布の形が決まらない */
const MIN_CHARTS = 10;

/**
 * 上位2割の境目と、半分の確率で取れる難しさとの差。実際の記録の調整用の期間（2025年6〜12月）で決めた。
 * EASY・CLEAR は届く所まで遊んでいないことが多いのでプラス、EX-HARD は何度も挑んで取るのでマイナスになる。
 * フルコンボは確かめる記録が足りないので使わない。
 */
const REACH_OFFSET: Partial<Record<TargetLamp, number>> = { EASY: 0.8, CLEAR: 1.4, HARD: -0.2, 'EX-HARD': -1.4 };

export interface Reach {
  /** 達成した譜面の、上位 reachShare の境目の難易度 */
  edge: number;
  /** そこから読んだ、半分の確率で取れる難しさ。決められないランプは null */
  ability: number | null;
  /** 日時の分かる記録が十分にあるか */
  dated: boolean;
}

export function reachOf(observations: readonly Observation[], { reachShare }: Pick<AbilitySettings, 'reachShare'>): Partial<Record<TargetLamp, Reach>> {
  const out: Partial<Record<TargetLamp, Reach>> = {};
  for (const lamp of TARGET_LAMPS) {
    const offset = REACH_OFFSET[lamp];
    const charts = new Map<string, number>();
    let dated = 0;
    for (const o of observations) {
      if (o.lamp !== lamp) continue;
      if (o.cleared) charts.set(o.chart, o.difficulty);
      if (o.playedAt !== null) dated++;
    }
    if (charts.size < MIN_CHARTS) continue;
    const sorted = [...charts.values()].sort((a, b) => b - a);
    const edge = sorted[Math.floor(sorted.length * reachShare)];
    out[lamp] = { edge, ability: offset === undefined ? null : edge + offset, dated: dated >= MIN_CHARTS };
  }
  return out;
}

/**
 * 昔の低いランプが残っているだけの記録か。いつのものか分からない「取れていない」で、もっと難しい譜面では取れているもの。
 * 今の実力の証拠にはならないので、推定から外す。
 * 日時の分かる記録がほとんどない人では、残りの成功だけに片寄るので外さない（そのときは分布の方で水準を決める）。
 */
export const isAbandoned = (o: Observation, reach: Partial<Record<TargetLamp, Reach>>): boolean => {
  const r = reach[o.lamp];
  return r !== undefined && r.dated && !o.cleared && o.playedAt === null && o.difficulty < r.edge;
};
