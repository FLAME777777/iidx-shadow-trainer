import { computeDjLevel } from './judge';
import type { BpmSegment, ChartNote, ClearLamp, JudgeKind, JudgeRecord, ScoreTarget } from './types';

export const JUDGE_ORDER: readonly JudgeKind[] = ['PGREAT', 'GREAT', 'GOOD', 'BAD', 'POOR'];
const EX: Record<JudgeKind, number> = { PGREAT: 2, GREAT: 1, GOOD: 0, BAD: 0, POOR: 0 };

/** 1つの判定の内訳。側のないもの（ずれ 0ms、見逃し、空POOR）は none */
export interface JudgeSplit {
  judge: JudgeKind;
  fast: number;
  slow: number;
  none: number;
}

export interface MeasureScore {
  /** 1 から数える */
  measure: number;
  startMs: number;
  /** 判定の数（CN は始点と終点で2つ） */
  judged: number;
  ex: number;
  /** BAD と見逃し */
  misses: number;
  /** 取れた割合。ノーツのない小節は null */
  rate: number | null;
}

export interface LaneScore {
  lane: number;
  judged: number;
  rate: number | null;
  grade: string | null;
  misses: number;
  fast: number;
  slow: number;
  meanMs: number | null;
}

export interface CurvePoint {
  timeMs: number;
  ex: number;
  judged: number;
}

/** スコアグラフで比べる、同じ譜面のこれまでの最高記録 */
export interface BestRun {
  runId: string;
  playedAt: string;
  exScore: number;
  curve: CurvePoint[];
  /** ランプとミスは、スコアとは別のプレイの記録でもよい */
  clearLamp: ClearLamp;
  missCount: number;
}

export interface PlayAnalysis {
  splits: JudgeSplit[];
  /** splits の件数の合計。割合の分母 */
  total: number;
  measures: MeasureScore[];
  lanes: LaneScore[];
  /** BAD と POOR（空POOR も含む） */
  missCount: number;
  /** コンボが切れた回数。空POOR では切れない */
  comboBreak: number;
  curve: CurvePoint[];
}

export interface AnalysisSource {
  leadInBeats: number;
  bpmTimeline: readonly BpmSegment[];
  notes: readonly ChartNote[];
}

/** 時刻から拍へ。小節の区切りは拍で決まる */
function beatAt(timeline: readonly BpmSegment[], timeMs: number): number {
  const seg = timeline.findLast((s) => s.timeMs <= timeMs + 1e-6) ?? timeline[0];
  return seg.stop ? seg.beat : seg.beat + ((timeMs - seg.timeMs) * seg.bpm) / 60_000;
}

function msAt(timeline: readonly BpmSegment[], beat: number): number {
  const seg = timeline.findLast((s) => s.beat <= beat + 1e-6) ?? timeline[0];
  return seg.timeMs + ((beat - seg.beat) * 60_000) / seg.bpm;
}

/** スコアの伸び方。判定した順ではなくノーツの時刻で並べるので、別のプレイと同じ場所どうしで比べられる */
export function scoreCurve(records: readonly JudgeRecord[]): CurvePoint[] {
  const judged = records.filter((r) => !r.isEmptyPoor).sort((a, b) => a.targetTimeMs - b.targetTimeMs);
  const curve: CurvePoint[] = [{ timeMs: 0, ex: 0, judged: 0 }];
  for (const r of judged) {
    const last = curve[curve.length - 1];
    const next = { timeMs: r.targetTimeMs, ex: last.ex + EX[r.judge], judged: last.judged + 1 };
    if (next.timeMs === last.timeMs && curve.length > 1) curve[curve.length - 1] = next;
    else curve.push(next);
  }
  return curve;
}

/** いちばん近い段の境目との差。「AAA-20」は、AAA まであと20点 */
export function scoreGap(exScore: number, max: number): string {
  if (max <= 0) return '';
  const borders = [['E', 2], ['D', 3], ['C', 4], ['B', 5], ['A', 6], ['AA', 7], ['AAA', 8], ['MAX', 9]] as const;
  const [name, gap] = borders
    .map(([grade, n]) => [grade, exScore - Math.ceil((max * n) / 9)] as const)
    .reduce((a, b) => (Math.abs(b[1]) <= Math.abs(a[1]) ? b : a));
  return `${name}${gap < 0 ? '-' : '+'}${Math.abs(gap)}`;
}

/** 目標のスコアの、満点に対する割合 */
export const TARGET_RATES: Record<ScoreTarget, number> = { MAX: 1, 'MAX-': 17 / 18, AAA: 8 / 9, AA: 7 / 9, A: 6 / 9 };

/** その時刻までに取っていた EX スコア */
export function exAt(curve: readonly CurvePoint[], timeMs: number): number {
  let lo = 0;
  let hi = curve.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (curve[mid].timeMs <= timeMs) lo = mid;
    else hi = mid - 1;
  }
  return curve[lo]?.ex ?? 0;
}

export function analyzePlay({ leadInBeats, bpmTimeline, notes }: AnalysisSource, records: readonly JudgeRecord[]): PlayAnalysis {
  const splits = JUDGE_ORDER.map((judge): JudgeSplit => ({ judge, fast: 0, slow: 0, none: 0 }));
  const lanes = Array.from({ length: 8 }, (_, lane) => ({ lane, judged: 0, ex: 0, misses: 0, fast: 0, slow: 0, deltas: [] as number[] }));
  const measureOf = (ms: number): number => Math.max(0, Math.floor((beatAt(bpmTimeline, ms) - leadInBeats) / 4 + 1e-6));
  const count = notes.reduce((max, n) => Math.max(max, measureOf(n.endTimeMs ?? n.timeMs)), 0) + 1;
  const measures = Array.from({ length: count }, (_, i) => ({ measure: i + 1, startMs: msAt(bpmTimeline, leadInBeats + i * 4), judged: 0, ex: 0, misses: 0 }));
  let comboBreak = 0;

  for (const r of records) {
    const split = splits[JUDGE_ORDER.indexOf(r.judge)];
    const side = !Number.isFinite(r.deltaMs) || r.deltaMs === 0 ? 'none' : r.deltaMs < 0 ? 'fast' : 'slow';
    split[side]++;
    if (r.isEmptyPoor) continue;
    const miss = r.judge === 'BAD' || r.judge === 'POOR';
    if (miss) comboBreak++;
    const lane = lanes[r.lane];
    const measure = measures[Math.min(count - 1, measureOf(r.targetTimeMs))];
    for (const x of [lane, measure]) {
      x.judged++;
      x.ex += EX[r.judge];
      if (miss) x.misses++;
    }
    if (side !== 'none') {
      lane[side]++;
      lane.deltas.push(r.deltaMs);
    } else if (r.deltaMs === 0) lane.deltas.push(0);
  }

  const rateOf = (x: { judged: number; ex: number }): number | null => (x.judged === 0 ? null : x.ex / (x.judged * 2));
  return {
    splits,
    total: records.length,
    measures: measures.map((m) => ({ ...m, rate: rateOf(m) })),
    lanes: lanes.map(({ deltas, ex, ...l }) => {
      const rate = rateOf({ judged: l.judged, ex });
      return {
        ...l,
        rate,
        grade: rate === null ? null : computeDjLevel(rate),
        meanMs: deltas.length === 0 ? null : Number((deltas.reduce((s, d) => s + d, 0) / deltas.length).toFixed(1)),
      };
    }),
    missCount: splits.filter((s) => s.judge === 'BAD' || s.judge === 'POOR').reduce((n, s) => n + s.fast + s.slow + s.none, 0),
    comboBreak,
    curve: scoreCurve(records),
  };
}
