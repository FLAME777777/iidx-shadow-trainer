import { usedKeys } from './keyLanes';
import { createRng } from './prng';
import type { ChartNote, GeneratorConfig } from './types';

type ScratchConfig = Pick<
  GeneratorConfig,
  'keyLanes' | 'scratchKeys' | 'scratchOverlap' | 'level' | 'seed'
>;

export const DEFAULT_SCRATCH_OVERLAP = 0.6;

const GROUP_MAX = 3;
/** 縦連に見えないための、同じ鍵盤の間隔 */
const CLEAR_GAP_MS = 140;
/** 避けきれないときに、同じ鍵盤が近くにあるかを調べる範囲（最も長い CN は3拍） */
const LOOK_BACK_BEATS = 4;
const LANE_JITTER_MS = 40;
/** 皿から外した鍵盤を移す範囲 */
const MOVE_BEATS = 1;
const RENSARA_GAP_MS = 180;
/** 皿とこの間隔以内の鍵盤は、皿と同時に来るはずのものとみなす（細かい拍の違いがズレに見えるのを防ぐ） */
const NEAR_MISS_MS = 45;
const EPS = 1e-6;

/** 皿と同時に来る鍵盤。left は番号の小さい側、right は大きい側から、使う鍵盤の半分ほどで最大3鍵。 */
export function scratchKeyGroup(config: Pick<GeneratorConfig, 'keyLanes' | 'scratchKeys'>): number[] {
  const keys = usedKeys(config);
  // 3鍵を1鍵ずつに分けると同じ鍵盤が続いて縦連になるので、2鍵ずつ（真ん中は共通）にする
  const size = keys.length === 3 ? 2 : Math.min(GROUP_MAX, Math.max(1, Math.floor(keys.length / 2)));
  if (config.scratchKeys === 'left') return keys.slice(0, size);
  if (config.scratchKeys === 'right') return keys.slice(-size);
  return keys;
}

interface Step {
  beat: number;
  timeMs: number;
  scratch: ChartNote[];
  keys: ChartNote[];
}

function toSteps(notes: readonly ChartNote[]): Step[] {
  const steps: Step[] = [];
  const sorted = [...notes].sort((a, b) => a.timeMs - b.timeMs || a.l - b.l);
  for (const note of sorted) {
    let step = steps[steps.length - 1];
    if (!step || note.timeMs - step.timeMs > 0.5) {
      step = { beat: note.t, timeMs: note.timeMs, scratch: [], keys: [] };
      steps.push(step);
    }
    (note.l === 0 ? step.scratch : step.keys).push({ ...note });
  }
  return steps;
}

export interface ScratchKeysContext {
  /** 同じ鍵盤に置ける最小間隔 */
  guardMs: number;
  /** この範囲より前に、各鍵盤が最後に使われた時刻 */
  laneEndMs: readonly number[];
  /** 足りない鍵盤を足すときの番号。なければ足さない */
  nextId?: () => number;
}

/**
 * 皿の位置と枚数を変えずに、皿と同時に来る鍵盤だけを組み替える。
 * どの皿に鍵盤を重ねるかは Seed と拍だけで決まるので、続けて2回かけても選び方は変わらない。
 */
export function applyScratchKeys(
  notes: readonly ChartNote[],
  config: ScratchConfig,
  { guardMs, laneEndMs, nextId }: ScratchKeysContext
): ChartNote[] {
  if (!config.scratchKeys) return [...notes];
  const steps = toSteps(notes);
  const allKeys = usedKeys(config);
  const group = scratchKeyGroup(config);
  const overlap = config.scratchOverlap ?? DEFAULT_SCRATCH_OVERLAP;
  const isChord = config.scratchKeys === 'chord';
  const maxMoved = config.level >= 10 ? 4 : 3;
  const rngAt = (beat: number) =>
    createRng((config.seed ^ Math.imul(Math.round(beat * 96) + 1, 2654435761)) >>> 0);

  /** その鍵盤をここに置いたときの、前後の同じ鍵盤との間隔。押さえている最中なら 0 */
  const gapAt = (index: number, lane: number, self?: ChartNote): number => {
    const at = steps[index];
    let gap = at.timeMs - laneEndMs[lane];
    for (let i = index; i >= 0 && at.beat - steps[i].beat <= LOOK_BACK_BEATS; i--) {
      for (const n of steps[i].keys) {
        if (n.l === lane && n !== self) gap = Math.min(gap, at.timeMs - (n.endTimeMs ?? n.timeMs));
      }
    }
    for (let i = index + 1; i < steps.length && steps[i].timeMs - at.timeMs < CLEAR_GAP_MS; i++) {
      if (steps[i].keys.some((n) => n.l === lane && n !== self)) {
        gap = Math.min(gap, steps[i].timeMs - at.timeMs);
      }
    }
    return Math.max(0, gap);
  };

  const pickLane = (index: number, lanes: readonly number[], rng: () => number, self?: ChartNote) => {
    let best: { lane: number; gap: number; score: number } | null = null;
    for (const lane of lanes) {
      if (steps[index].keys.some((n) => n.l === lane)) continue;
      const gap = gapAt(index, lane, self);
      const score = Math.min(gap, CLEAR_GAP_MS * 2) + rng() * LANE_JITTER_MS;
      if (!best || score > best.score) best = { lane, gap, score };
    }
    return best;
  };

  /** 近くにある同じ鍵盤の単発を、縦連にならない別の鍵盤へ逃がす */
  const clearNeighbours = (index: number, lane: number, rng: () => number) => {
    const near = (i: number) => Math.abs(steps[i].timeMs - steps[index].timeMs) < CLEAR_GAP_MS;
    const visit = (i: number) => {
      const note = steps[i].keys.find((n) => n.l === lane && n.type === 0);
      if (!note) return;
      const inGroup = steps[i].scratch.length > 0 && !isChord;
      const to = pickLane(i, inGroup ? group : allKeys, rng, note);
      if (to && to.lane !== lane && to.gap >= CLEAR_GAP_MS) note.l = to.lane;
    };
    for (let i = index - 1; i >= 0 && near(i); i--) visit(i);
    for (let i = index + 1; i < steps.length && near(i); i++) visit(i);
  };

  const nearMisses = (index: number): number[] => {
    const res: number[] = [];
    const near = (i: number) => Math.abs(steps[i].timeMs - steps[index].timeMs) <= NEAR_MISS_MS;
    for (let i = index - 1; i >= 0 && near(i); i--) res.push(i);
    for (let i = index + 1; i < steps.length && near(i); i++) res.push(i);
    return res;
  };
  const nearScratch = (index: number) => nearMisses(index).some((i) => steps[i].scratch.length > 0);

  /** 皿のない近くの打鍵へ移す。置ける所がなければ消す */
  const moveAway = (index: number, note: ChartNote, rng: () => number) => {
    const from = steps[index];
    const order: number[] = [];
    for (let i = index - 1; i >= 0 && from.beat - steps[i].beat <= MOVE_BEATS + EPS; i--) order.push(i);
    for (let i = index + 1; i < steps.length && steps[i].beat - from.beat <= MOVE_BEATS + EPS; i++) order.push(i);
    order.sort((a, b) => Math.abs(steps[a].beat - from.beat) - Math.abs(steps[b].beat - from.beat));
    for (const i of order) {
      const step = steps[i];
      if (step.scratch.length > 0 || step.keys.length >= maxMoved || nearScratch(i)) continue;
      const to = pickLane(i, allKeys, rng);
      if (!to || to.gap < CLEAR_GAP_MS) continue;
      step.keys.push({ ...note, t: step.beat, timeMs: step.timeMs, l: to.lane });
      return;
    }
  };

  let lastScratchMs = -Infinity;
  steps.forEach((step, index) => {
    if (step.scratch.length === 0) return;
    const rng = rngAt(step.beat);
    const spare = step.keys.filter((n) => n.type === 0);
    step.keys = step.keys.filter((n) => n.type === 1);
    if (rng() < overlap) {
      for (const i of nearMisses(index)) {
        if (steps[i].scratch.length > 0) continue;
        spare.push(...steps[i].keys.filter((n) => n.type === 0));
        steps[i].keys = steps[i].keys.filter((n) => n.type === 1);
      }
      const isRensara = step.timeMs - lastScratchMs < RENSARA_GAP_MS;
      const atLeast = isChord ? (config.level >= 8 && !isRensara ? 3 : 2) : 1;
      const want = Math.min(group.length, Math.max(atLeast, spare.length + step.keys.length));
      while (step.keys.length < want) {
        let to = pickLane(index, group, rng);
        if (to && to.gap < CLEAR_GAP_MS) {
          clearNeighbours(index, to.lane, rng);
          to = { ...to, gap: gapAt(index, to.lane) };
        }
        // 必要な数までは近い間隔も許し、それより多い分は縦連にならないときだけ置く
        const minGap = step.keys.length < atLeast ? Math.max(1, guardMs) : CLEAR_GAP_MS;
        if (!to || to.gap < minGap) break;
        const note = spare.pop();
        if (!note && !nextId) break;
        step.keys.push(
          note
            ? { ...note, t: step.beat, timeMs: step.timeMs, l: to.lane }
            : { id: nextId!(), t: step.beat, timeMs: step.timeMs, l: to.lane, type: 0 }
        );
      }
    }
    lastScratchMs = step.timeMs;
    for (const note of spare) moveAway(index, note, rng);
  });

  return steps.flatMap((s) => [...s.scratch, ...s.keys.sort((a, b) => a.l - b.l)]);
}

export interface ScratchKeyStats {
  scratches: number;
  /** 鍵盤が同時に来る皿の割合 */
  overlap: number;
  /** 鍵盤が同時に来る皿のうち、同時の鍵盤がすべて lanes に入るもの・2鍵以上のものの割合 */
  inLanes: number;
  chord: number;
}

export function measureScratchKeys(
  notes: readonly ChartNote[],
  lanes: readonly number[]
): ScratchKeyStats {
  const withScratch = toSteps(notes).filter((s) => s.scratch.length > 0);
  const withKeys = withScratch.filter((s) => s.keys.length > 0);
  const share = (count: number, total: number) => (total > 0 ? count / total : 0);
  return {
    scratches: withScratch.length,
    overlap: share(withKeys.length, withScratch.length),
    inLanes: share(
      withKeys.filter((s) => s.keys.every((n) => lanes.includes(n.l))).length,
      withKeys.length
    ),
    chord: share(withKeys.filter((s) => s.keys.length >= 2).length, withKeys.length),
  };
}
