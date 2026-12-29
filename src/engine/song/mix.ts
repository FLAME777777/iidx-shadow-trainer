import type { BmsChartData } from '../bms/bmsChart';
import { climbShare, popcount, stepsOf, within } from './steps';

/** 区間の中身の内訳。元の譜面と、作った練習譜面を同じ物差しで比べるためのもの */
export interface Mix {
  /** 打鍵どうしの間隔が、8分以上・16分・それより細かい割合 */
  eighth: number;
  sixteenth: number;
  finer: number;
  /** 16分以下で同じ鍵が続くノーツの割合と、1小節あたりの2連・3連以上の回数 */
  jack: number;
  doubles: number;
  triples: number;
  /** 1つおきに同じ鍵へ戻る形が、16分以下で5打以上続く打鍵の割合。軸と合いの手が交互に並んだものも入る */
  trill: number;
  stairs: number;
  /** 8分の位置と、裏の16分での、押す鍵の数の平均 */
  onSize: number;
  offSize: number;
}
/** 16分とみなす、いちばん長い間隔（拍） */
const CLOSE = 0.27;

export function mixOf(data: BmsChartData, fromBeat: number, toBeat: number): Mix {
  const notes = within(data.notes, fromBeat, toBeat).filter((n) => n.l !== 0);
  const steps = stepsOf(notes);
  const gaps = steps.slice(1).map((s, i) => s.beat - steps[i].beat);
  const share = (ok: (gap: number) => boolean) => gaps.filter(ok).length / Math.max(1, gaps.length);
  const bars = (toBeat - fromBeat) / 4;
  let [jack, doubles, triples] = [0, 0, 0];
  for (let lane = 1; lane <= 7; lane++) {
    const at = notes.filter((n) => n.l === lane).map((n) => n.t);
    for (let i = 1, run = 1; i <= at.length; i++) {
      if (i < at.length && at[i] - at[i - 1] <= CLOSE) {
        run++;
        continue;
      }
      if (run >= 2) jack += run;
      if (run === 2) doubles++;
      if (run >= 3) triples++;
      run = 1;
    }
  }
  const swinging = new Uint8Array(steps.length);
  for (let from = 0, i = 1; i <= steps.length; i++) {
    const near = i < steps.length && gaps[i - 1] <= CLOSE;
    if (near && (i - from < 2 || steps[i].mask & steps[i - 2].mask)) continue;
    if (i - from >= 5) swinging.fill(1, from, i);
    from = near ? i - 1 : i;
  }
  const isOff = (beat: number) => Math.abs((beat - fromBeat) * 2 - Math.round((beat - fromBeat) * 2)) > 0.05;
  const size = (off: boolean) => {
    const own = steps.filter((s) => isOff(s.beat) === off);
    return own.reduce((s, x) => s + popcount(x.mask), 0) / Math.max(1, own.length);
  };
  return {
    eighth: share((g) => g > 0.4), sixteenth: share((g) => g > 0.2 && g <= 0.4), finer: share((g) => g <= 0.2),
    jack: jack / Math.max(1, notes.length), doubles: doubles / bars, triples: triples / bars,
    trill: swinging.reduce((s, v) => s + v, 0) / Math.max(1, steps.length), stairs: climbShare(steps.map((s) => s.mask)),
    onSize: size(false), offSize: size(true),
  };
}
