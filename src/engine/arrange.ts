import { normalizeKeyLanes, usedKeys } from './keyLanes';
import { applyScratchKeys } from './scratchKeys';
import type { ArrangeConfig, ChartNote, GeneratorConfig, MeasureStat } from './types';

/**
 * できあがった譜面を、練習しやすい形に作り替える（分解・変形）。
 * 生成のあとにかけるので、同じ譜面を易しい形から元の形まで行き来できる。
 */

/** 分解の段階ごとに残す鍵盤の割合。どの段階も、次の段階の一部になっている */
export const THIN_SHARES: Record<NonNullable<ArrangeConfig['thin']>, number> = {
  1: 0.35,
  2: 0.6,
  3: 0.8,
};

/** 「切り替え」のときに、対称と元の形を入れ替える小節数 */
const SYMMETRY_BLOCK = 4;
/** 同じ鍵盤がこれより近いと縦連になる */
const JACK_GAP_MS = 140;
const BEATS_PER_MEASURE = 4;
const EPS = 1e-6;

export function sanitizeArrange(raw: unknown): ArrangeConfig | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const o = raw as Record<string, unknown>;
  const next: ArrangeConfig = {};
  if (typeof o.shift === 'number' && Number.isInteger(o.shift) && o.shift >= 1 && o.shift <= 6) {
    next.shift = o.shift;
  }
  if (o.symmetry === 'on' || o.symmetry === 'alternate') next.symmetry = o.symmetry;
  const keepLanes = normalizeKeyLanes(o.keepLanes);
  if (keepLanes) next.keepLanes = keepLanes;
  if (o.thin === 1 || o.thin === 2 || o.thin === 3) next.thin = o.thin;
  return Object.keys(next).length > 0 ? next : undefined;
}

/** 元の譜面より鍵盤が減っているか。成績を元の譜面と同じ土俵で比べないために使う */
export function isReduced({ arrange }: Pick<GeneratorConfig, 'arrange'>): boolean {
  return arrange?.thin !== undefined || arrange?.keepLanes !== undefined;
}

/** 各鍵盤を最後に使った時刻。無限モードで、継ぎ足す譜面へ引き継ぐ */
interface LaneState {
  lastMs: number[];
  heldUntil: number[];
}

/**
 * 配置オプションをかけたあとの譜面を作り替える。先にかけると、S-RANDOM などで対称の形が崩れる。
 * 無限モードでは、継ぎ足すたびに同じ関数を呼ぶ。
 */
export function createArranger(
  config: GeneratorConfig,
  leadInBeats: number,
  guardMs: number
): (notes: readonly ChartNote[]) => ChartNote[] {
  const state: LaneState = {
    lastMs: new Array<number>(8).fill(-1e9),
    heldUntil: new Array<number>(8).fill(-1e9),
  };
  return (notes) => arrangeNotes(notes, config, leadInBeats, guardMs, state);
}

function arrangeNotes(
  notes: readonly ChartNote[],
  config: GeneratorConfig,
  leadInBeats: number,
  guardMs: number,
  state: LaneState
): ChartNote[] {
  const { arrange } = config;
  let next = [...notes];
  if (!arrange) return next;
  const laneEndMs = [...state.lastMs];
  const keys = usedKeys(config);
  const measureOf = (n: ChartNote) => Math.floor((n.t - leadInBeats) / BEATS_PER_MEASURE + EPS);

  const { shift } = arrange;
  if (shift) {
    const size = keys.length;
    const map = [0, 1, 2, 3, 4, 5, 6, 7];
    keys.forEach((k, i) => {
      map[k] = keys[(i + shift) % size];
    });
    next = next.map((n) => ({ ...n, l: map[n.l] }));
  }
  if (arrange.symmetry) {
    const alternate = arrange.symmetry === 'alternate';
    next = makeSymmetric(
      next,
      keys,
      state,
      (n) => !alternate || Math.floor(measureOf(n) / SYMMETRY_BLOCK) % 2 === 0
    );
  }
  const side = config.scratchKeys === 'left' || config.scratchKeys === 'right';
  if (side && (shift || arrange.symmetry)) {
    // 鍵盤が動くと皿絡みの側が崩れるので、選んだ側に戻す
    next = applyScratchKeys(next, config, { guardMs, laneEndMs });
  }
  for (const n of next) {
    state.lastMs[n.l] = Math.max(state.lastMs[n.l], n.endTimeMs ?? n.timeMs);
    if (n.type === 1) state.heldUntil[n.l] = Math.max(state.heldUntil[n.l], n.endTimeMs ?? n.timeMs);
  }
  const keepLanes = arrange.keepLanes?.filter((l) => keys.includes(l));
  if (keepLanes?.length) next = next.filter((n) => n.l === 0 || keepLanes.includes(n.l));
  if (arrange.thin) next = thinOut(next, THIN_SHARES[arrange.thin], measureOf);
  return next.sort((a, b) => a.timeMs - b.timeMs || a.l - b.l);
}

function groupByTime(notes: readonly ChartNote[]): ChartNote[][] {
  const groups: ChartNote[][] = [];
  for (const n of [...notes].sort((a, b) => a.timeMs - b.timeMs || a.l - b.l)) {
    const last = groups[groups.length - 1];
    if (last && n.timeMs - last[0].timeMs <= 0.5) last.push(n);
    else groups.push([n]);
  }
  return groups;
}

/** 同時押しを、鍵盤の数を変えずに左右対称の形へ直す。
 * 単発、CN の始点を含む打鍵、直すと縦連が増える打鍵はそのまま。 */
function makeSymmetric(
  notes: readonly ChartNote[],
  keys: readonly number[],
  state: LaneState,
  applies: (n: ChartNote) => boolean
): ChartNote[] {
  const size = keys.length;
  const middle = size % 2 === 1 ? keys[(size - 1) / 2] : null;
  const pairs = keys.slice(0, Math.floor(size / 2)).map((k, i) => [k, keys[size - 1 - i]]);
  const lastMs = [...state.lastMs];
  const heldUntil = [...state.heldUntil];
  const out: ChartNote[] = [];
  const groups = groupByTime(notes);
  // CN を押さえている間は使える組が少なく、対称にすると縦連になりやすいので動かさない
  const movable = groups.map((group) => {
    const chord = group.filter((n) => n.l !== 0);
    const ok =
      chord.length >= 2 &&
      applies(group[0]) &&
      (chord.length % 2 === 0 || middle !== null) &&
      chord.every((n) => n.type === 0) &&
      keys.every((l) => heldUntil[l] < group[0].timeMs - EPS);
    for (const n of chord) if (n.type === 1) heldUntil[n.l] = n.endTimeMs ?? n.timeMs;
    return ok;
  });
  /** このあと動かさない打鍵が、同じ鍵盤に来るまでの時間 */
  const gapAfter = (index: number, lane: number): number => {
    const { timeMs } = groups[index][0];
    for (let i = index + 1; i < groups.length; i++) {
      const gap = groups[i][0].timeMs - timeMs;
      if (gap >= JACK_GAP_MS) break;
      if (!movable[i] && groups[i].some((n) => n.l === lane)) return gap;
    }
    return JACK_GAP_MS;
  };
  groups.forEach((group, index) => {
    const timeMs = group[0].timeMs;
    const chord = group.filter((n) => n.l !== 0);
    const upcoming = new Set(groups[index + 1]?.map((n) => n.l));
    let lanes: number[] | null = null;
    if (movable[index]) {
      const original = new Set(chord.map((n) => n.l));
      // 直前に使っておらず、次にも来ない組を優先し、同じくらいなら元の形に近いものを選ぶ
      const score = (pair: number[]) =>
        Math.min(...pair.map((l) => Math.min(300, timeMs - lastMs[l]))) -
        pair.filter((l) => gapAfter(index, l) < JACK_GAP_MS).length * 300 -
        pair.filter((l) => upcoming.has(l)).length * 80 +
        pair.filter((l) => original.has(l)).length * 30;
      lanes = [...pairs]
        .sort((a, b) => score(b) - score(a))
        .slice(0, Math.floor(chord.length / 2))
        .flat();
      if (chord.length % 2 === 1) lanes.push(middle!);
      lanes.sort((a, b) => a - b);
      const gap = (ls: number[]) =>
        Math.min(...ls.map((l) => Math.min(timeMs - lastMs[l], gapAfter(index, l))));
      if (gap(lanes) < Math.min(JACK_GAP_MS, gap([...original])) - EPS) lanes = null;
    }
    let i = 0;
    for (const n of group) {
      const placed = n.l !== 0 && lanes ? { ...n, l: lanes[i++] } : n;
      out.push(placed);
      lastMs[placed.l] = placed.endTimeMs ?? timeMs;
    }
  });
  return out;
}

/** 拍の頭ほど小さい。0: 4分、1: 8分、2: 16分と3連、3: それより細かい */
function beatTier(beat: number): number {
  const at = beat - Math.floor(beat + EPS);
  const near = (step: number) => Math.abs(at / step - Math.round(at / step)) < 0.01;
  if (at < 0.01) return 0;
  if (near(0.5)) return 1;
  return near(0.25) || near(1 / 3) ? 2 : 3;
}

/** 0,1,2… を、どこで打ち切っても偏らない順に並べるための値（0〜1） */
function spread(index: number): number {
  let value = 0;
  for (let i = index, base = 0.5; i > 0; i >>= 1, base /= 2) if (i & 1) value += base;
  return value;
}

/**
 * 小節ごとに、鍵盤を share の割合だけ残す。拍の頭と、各打鍵の1つめの鍵盤を優先する。
 * 順番は share によらないので、少ない段階のノーツは必ず多い段階にも含まれる。皿は減らさない。
 */
function thinOut(
  notes: readonly ChartNote[],
  share: number,
  measureOf: (n: ChartNote) => number
): ChartNote[] {
  const measures = new Map<number, ChartNote[]>();
  for (const n of notes) {
    if (n.l === 0) continue;
    const m = measureOf(n);
    const list = measures.get(m);
    if (list) list.push(n);
    else measures.set(m, [n]);
  }
  const kept = new Set<ChartNote>();
  for (const list of measures.values()) {
    const load = new Array<number>(8).fill(0);
    const ranked = groupByTime(list).flatMap((group, index) => {
      // 1つめに選ぶ鍵盤が偏らないようにする
      const order = [...group].sort((a, b) => load[a.l] - load[b.l] || a.l - b.l);
      load[order[0].l]++;
      return order.map((note, depth) => ({
        note,
        score: beatTier(note.t) + depth * 1.5 + spread(index) * 0.49,
      }));
    });
    ranked.sort((a, b) => a.score - b.score);
    const count = Math.max(1, Math.round(ranked.length * share));
    for (const { note } of ranked.slice(0, count)) kept.add(note);
  }
  return notes.filter((n) => n.l === 0 || kept.has(n));
}

/** 続けて length 小節のうち、ノーツが最も多い区間（1始まりの小節番号）。 */
export function densestSection(
  stats: readonly Pick<MeasureStat, 'measure' | 'total'>[],
  length = 4
): { start: number; end: number } | null {
  if (stats.length === 0) return null;
  const size = Math.min(length, stats.length);
  let best = 0;
  let bestTotal = -1;
  for (let i = 0; i + size <= stats.length; i++) {
    const total = stats.slice(i, i + size).reduce((sum, s) => sum + s.total, 0);
    if (total > bestTotal) {
      best = i;
      bestTotal = total;
    }
  }
  return { start: stats[best].measure, end: stats[best + size - 1].measure };
}
