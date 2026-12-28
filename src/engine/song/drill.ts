import type { BmsChartData } from '../bms/bmsChart';
import { createRng } from '../prng';
import type { BpmSegment, ChartNote } from '../types';
import type { Load } from './analyzeSong';
import type { Blueprint } from './blueprint';
import { NO_TUNING, focusProfile, hasLoad, scaleProfile } from './scale';
import type { Strength, Target } from './scale';
import { clockOf, popcount } from './steps';

/** 割合どおりの枚数を用意して切る。毎回くじを引くより、少ない回数でも割合が狂わない */
function deck<T>(items: readonly { value: T; share: number }[], count: number, rng: () => number): T[] {
  if (items.length === 0) return [];
  const out: T[] = [];
  let carry = 0;
  const total = items.reduce((s, i) => s + i.share, 0) || 1;
  for (const { value, share } of items) {
    carry += (share / total) * count;
    while (out.length < Math.round(carry)) out.push(value);
  }
  while (out.length < count) out.push(items[0].value);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const ALL_MASKS = Array.from({ length: 127 }, (_, i) => i + 1);
const BY_SIZE = Array.from({ length: 8 }, (_, k) => ALL_MASKS.filter((m) => popcount(m) === k));
/** 2つの打鍵が、ズレた1つのまとまりではなく、別々に数えられる間隔 */
const APART_MS = 47;
/** 縦連に数えられる、同じ鍵の間隔 */
const JACK_MS = 141;
/** 軸とみなされる、いちばん短い間隔に少し余裕を足したもの */
const AXIS_MS = 145;
const LEFT = 0b0000111;
const RIGHT = 0b1110000;

interface Placed { beat: number; mask: number }
type Phrase = 'free' | 'jack' | 'axis' | 'stairs' | 'trill';

/** 1つの難所ぶんを合成する。返すのは、頭を0拍としたノーツと速さの変化 */
function synthesize(p: Target, seed: number): { notes: Omit<ChartNote, 'id' | 'timeMs' | 'endTimeMs'>[]; tempo: { beat: number; ratio: number }[]; beats: number; micro: Map<number, number> } {
  const rng = createRng(seed);
  const beats = p.bars * 4;
  const tune = p.tune ?? NO_TUNING;

  // 速さの変化。起きる回数と比、上がり続けるか下がり続けるかだけを受け継ぎ、場所は決め直す
  const spots = Array.from({ length: beats - 1 }, (_, i) => i + 1);
  const ratios = deck(p.tempo.ratios.map((r) => ({ value: r, share: 1 })), p.tempo.ratios.length, rng);
  if (p.tempo.trend !== 'mixed') ratios.sort((a, b) => (p.tempo.trend === 'up' ? a - b : b - a));
  const tempo = ratios
    .map(() => spots.splice(Math.floor(rng() * spots.length), 1)[0] ?? 0)
    .sort((a, b) => a - b)
    .map((beat, i) => ({ beat, ratio: ratios[i] }))
    .filter((t) => t.beat > 0);

  // 1. リズム。1拍ごとの種類を割合どおりに並べ、密度の推移にいちばん合う並べ方を選ぶ
  const kinds = p.rhythms.map((r) => ({ value: r, share: r.share }));
  let rhythm = deck(kinds, beats, rng);
  let fit = Infinity;
  for (let i = 0; i < 24; i++) {
    const trial = deck(kinds, beats, rng);
    const mean = trial.reduce((s, r) => s + r.count, 0) / p.bars || 1;
    const off = p.flow.reduce((s, f, bar) => s + (trial.slice(bar * 4, bar * 4 + 4).reduce((a, r) => a + r.count, 0) / mean - f) ** 2, 0);
    if (off < fit) [rhythm, fit] = [trial, off];
  }
  if (tune.afterChange > 0) {
    for (const t of tempo) {
      const densest = rhythm.reduce((a, r, i) => (r.count > rhythm[a].count ? i : a), 0);
      [rhythm[t.beat], rhythm[densest]] = [rhythm[densest], rhythm[t.beat]];
    }
  }
  const onsets: number[] = [];
  const beatMs = 60_000 / p.tempo.bpm;
  rhythm.forEach(({ grid, count }, beat) => {
    if (grid === 0) {
      // 刻みに乗らない拍。くっつかない間隔を先に取り、残りをでたらめに配る
      const least = Math.min(APART_MS / beatMs, 0.95 / count);
      const cuts = Array.from({ length: count + 1 }, () => -Math.log(1 - rng()));
      const spare = (1 - least * count) / cuts.reduce((a, b) => a + b, 0);
      let at = rng() < p.onBeat ? 0 : cuts[count] * spare;
      for (let i = 0; i < count; i++) {
        onsets.push(beat + at);
        at += least + cuts[i] * spare;
      }
      return;
    }
    const slots = Array.from({ length: grid }, (_, i) => i);
    const chosen: number[] = [];
    if (count > 0 && rng() < p.onBeat) chosen.push(slots.shift()!);
    else if (count < grid) slots.shift();
    while (chosen.length < Math.min(count, grid) && slots.length > 0) chosen.push(slots.splice(Math.floor(rng() * slots.length), 1)[0]);
    for (const c of chosen.sort((a, b) => a - b)) onsets.push(beat + c / grid);
  });

  const planned = onsets.length;
  // 配置の種類を2拍ずつに割り当てる
  const units = p.units;
  const jackShare = (units.jack ?? 0) + (units.microJack ?? 0);
  const stairsShare = Math.max(units.stairs ?? 0, units.slope ?? 0);
  const phrases = deck<Phrase>(
    [
      { value: 'free', share: Math.max(0.05, 1 - jackShare - (units.axis ?? 0) - stairsShare * 1.3 - (units.trill ?? 0)) },
      { value: 'jack', share: jackShare }, { value: 'axis', share: units.axis ?? 0 }, { value: 'stairs', share: stairsShare * 1.3 }, { value: 'trill', share: units.trill ?? 0 },
    ],
    Math.ceil(beats / 2), rng
  );
  // 軸は、同じ間隔で8回以上続いて初めて軸になる。まとめて置き、軸の鍵が来る拍には必ず打鍵を置く
  const axisStep = p.axisBeats * beatMs >= AXIS_MS ? p.axisBeats : ([0.5, 1, 2].find((b) => b * beatMs >= AXIS_MS) ?? 2);
  let axisFrom = -1;
  let axisTo = -1;
  if ((units.axis ?? 0) >= 0.1) {
    const length = Math.min(phrases.length, Math.max(phrases.filter((x) => x === 'axis').length, Math.ceil((axisStep * 11) / 2)));
    const start = Math.floor(rng() * (phrases.length - length + 1));
    for (let i = 0; i < phrases.length; i++) if (phrases[i] === 'axis') phrases[i] = 'free';
    phrases.fill('axis', start, start + length);
    [axisFrom, axisTo] = [start * 2, (start + length) * 2];
    // 軸の鍵の間には、別の鍵を挟む
    for (let b = axisFrom; b < axisTo; b += axisStep) {
      if (!onsets.some((o) => Math.abs(o - b) < 0.01)) onsets.push(b);
      if (!onsets.some((o) => o > b + 0.01 && o < b + axisStep - 0.01)) onsets.push(b + axisStep / 2);
    }
    // 足した分は、軸の拍でない所から抜いて、全体の数をそろえる
    const spare = onsets.filter((o) => (o < axisFrom || o >= axisTo || Math.abs(((o - axisFrom) / axisStep) * 2 - Math.round(((o - axisFrom) / axisStep) * 2)) > 0.02) && Math.round(o * 4) % 4 !== 0);
    for (let extra = onsets.length - planned; extra > 0 && spare.length > 0; extra--) onsets.splice(onsets.indexOf(spare.splice(Math.floor(rng() * spare.length), 1)[0]), 1);
    onsets.sort((a, b) => a - b);
  }

  // 合いの手を抜く。拍の頭と、軸の鍵が来る所は残す
  if (tune.thinFillers > 0) {
    const kept = onsets.filter((o) => {
      const phrase = phrases[Math.floor(o / 2)];
      const turn = Math.abs((o - axisFrom) / axisStep - Math.round((o - axisFrom) / axisStep)) < 0.02;
      return (phrase !== 'axis' && phrase !== 'jack') || (phrase === 'axis' && turn) || Number.isInteger(o) || rng() >= tune.thinFillers;
    });
    onsets.splice(0, onsets.length, ...kept);
  }

  // 速さが変わる前後の手加減
  if (tune.grace > 0 || tune.afterChange < 0) {
    const near = (o: number) => tempo.some((t) => o >= t.beat - tune.grace && o < t.beat - 1e-6);
    let after = 0;
    const kept = onsets.filter((o) => !near(o) && !(tune.afterChange < 0 && tempo.some((t) => o > t.beat + 1e-6 && o < t.beat + 1) && after++ % 2 === 0));
    onsets.splice(0, onsets.length, ...kept);
  }

  // 2. 押す数。間隔の広い所に厚いものが行きやすいようにして、無理な連打を避ける
  const sizes = deck(p.sizes.map((share, i) => ({ value: i + 1, share })), onsets.length, rng).sort((a, b) => b - a);
  // 階段は1鍵ずつでないと階段にならないので、薄いものを回す
  const room = onsets.map((b, i) => ({ i, score: (({ stairs: -3, axis: -0.5 } as Partial<Record<Phrase, number>>)[phrases[Math.floor(b / 2)]] ?? 0) + Math.min(1, b - (onsets[i - 1] ?? -1)) * 0.5 + (Number.isInteger(b) ? 0.1 : 0) + rng() }));
  room.sort((a, b) => b.score - a.score);
  const sizeOf = new Array<number>(onsets.length);
  room.forEach(({ i }, k) => (sizeOf[i] = sizes[k]));

  // 3. 皿
  const scratch: number[] = [];
  deck(p.scratch.perBeat.map((s) => ({ value: s.count, share: s.share })), beats, rng).forEach((count, beat) => {
    if (count === 0) return;
    const own = onsets.filter((o) => o >= beat && o < beat + 1);
    const together = own.length > 0 && rng() < p.scratch.withKeys;
    const free = [0, 0.25, 0.5, 0.75].map((x) => beat + x).filter((x) => !own.some((o) => Math.abs(o - x) < 0.05));
    const start = together ? own[Math.floor(rng() * own.length)] : (free[Math.floor(rng() * free.length)] ?? beat);
    for (let i = 0; i < count; i++) {
      const at = count === 1 ? start : beat + i / count;
      if (scratch.length === 0 || (at - scratch.at(-1)!) * beatMs >= p.scratch.minMs - 6) scratch.push(at);
    }
  });

  // 4. 鍵盤の配置。元の並びは知らないので、割合と間隔の決まりだけから選び直す
  const cnLengths = deck(p.cn.beats.map((c) => ({ value: c.length, share: c.share })), 64, rng);
  const lastBeat = new Array<number>(7).fill(-9);
  const busy = new Array<number>(7).fill(-9);
  const runs = new Array<number>(7).fill(0);
  const placed: Placed[] = [];
  const notes: Omit<ChartNote, 'id' | 'timeMs' | 'endTimeMs'>[] = [];
  let [repeats, alternates, lefts, sides, cns, total, quicks] = [0, 0, 0, 0, 0, 0, 0];
  let [focus, direction, phraseAt] = [3, 1, -1];
  onsets.forEach((beat, i) => {
    const [before, before2] = [placed.at(-1)?.mask ?? 0, placed.at(-2)?.mask ?? 0];
    const at = Math.floor(beat / 2);
    const phrase = phrases[at] ?? 'free';
    if (at !== phraseAt) {
      // 軸は長く続いて初めて軸になるので、続きの間は同じ鍵を使う
      if (!(phrase === 'axis' && phrases[phraseAt] === 'axis')) focus = Math.floor(rng() * 7);
      phraseAt = at;
      direction = rng() < 0.5 ? 1 : -1;
    }
    const repeatGoal = p.repeat - repeats / Math.max(1, i);
    const alternateGoal = p.alternate - alternates / Math.max(1, i);
    const leftGoal = p.left - lefts / Math.max(1, sides);
    // 縦連になる速さで同じ鍵へ戻る打鍵が、元より増えないようにする
    const quickGoal = jackShare - (1.6 * quicks) / Math.max(8, total);
    const isQuick = (lane: number) => (beat - lastBeat[lane]) * beatMs <= JACK_MS;
    const open = (lane: number) => (beat - lastBeat[lane]) * beatMs >= p.jackMs - 6 && beat > busy[lane] + 0.05 && ((beat - lastBeat[lane]) * beatMs >= 230 || runs[lane] < p.jackMax);
    let best: number[] = [];
    // 押せる鍵が足りなければ、押す数を減らす
    for (let size = sizeOf[i]; size > 0 && best.length === 0; size--) best = BY_SIZE[size].filter((m) => [0, 1, 2, 3, 4, 5, 6].every((k) => !(m & (1 << k)) || open(k)));
    if (best.length === 0) return;
    // 軸の鍵は、決まった拍でだけ押す
    if (phrase === 'axis') {
      const turn = Math.abs((beat - axisFrom) / axisStep - Math.round((beat - axisFrom) / axisStep)) < 0.02;
      const only = best.filter((m) => !!(m & (1 << focus)) === turn);
      if (only.length > 0) best = only;
    }
    const weights = best.map((m) => {
      const same = popcount(m & before);
      const skip = popcount(m & before2 & ~before);
      if (phrase === 'stairs' && popcount(m) === 1 && popcount(before) === 1) {
        const step = Math.log2(m) - Math.log2(before);
        return step === direction ? 200 : step === direction * 2 ? 20 : 0.05;
      }
      // 同時押しのまま1鍵ずつずれていく、二重階段
      if (phrase === 'stairs' && popcount(m) > 1 && m === (direction > 0 ? before << 1 : before >> 1) && popcount(m) === popcount(before)) return 100;
      let w = 35 * repeatGoal * Math.min(1, same) + 8 * alternateGoal * Math.min(1, skip);
      w -= same > 1 && !(units.gachi ?? 0) ? 0.8 * (same - 1) : 0;
      w += 1.5 * leftGoal * (popcount(m & LEFT) - popcount(m & RIGHT));
      if (tune.scratchSide !== 0 && scratch.some((s) => Math.abs(s - beat) * beatMs < 120)) w += tune.scratchSide * popcount(m & LEFT);
      const quick = [0, 1, 2, 3, 4, 5, 6].filter((k) => m & (1 << k) && isQuick(k)).length;
      w += quick * Math.min(1, 25 * quickGoal - 0.5);
      if (phrase === 'jack' && m & (1 << focus)) w += 7;
      if (phrase === 'trill' && before2 && m === before2) w += 4;
      return Math.exp(Math.min(8, w));
    });
    let r = rng() * weights.reduce((s, w) => s + w, 0);
    const mask = best[Math.max(0, weights.findIndex((w) => (r -= w) <= 0))];
    // 端まで行った階段は折り返す
    if (phrase === 'stairs' && (mask & 1 || mask & 64)) direction = -direction;
    if (mask & before) repeats++;
    if (mask & before2) alternates++;
    placed.push({ beat, mask });
    for (let k = 0; k < 7; k++) {
      if (!(mask & (1 << k))) continue;
      if (isQuick(k)) quicks++;
      runs[k] = (beat - lastBeat[k]) * beatMs < 230 ? runs[k] + 1 : 1;
      lastBeat[k] = beat;
      total++;
      if (k !== 3) sides++;
      if (k < 3) lefts++;
      const holding = busy.filter((b) => b > beat).length;
      const wantsCn = cnLengths.length > 0 && cns < p.cn.rate * (total + scratch.length * (i / onsets.length)) && holding < Math.max(1, p.cn.maxHeld);
      if (wantsCn) {
        const end = beat + cnLengths[cns++ % cnLengths.length];
        if (end <= beats) {
          busy[k] = end;
          notes.push({ t: beat, l: k + 1, type: 1, end });
          continue;
        }
      }
      notes.push({ t: beat, l: k + 1, type: 0 });
    }
  });
  for (const t of scratch) notes.push({ t, l: 0, type: 0 });

  // 5. ズレ。まとまりの一部を、割合と幅の範囲で遅らせる。すぐ次に打鍵がある所では、それとくっつくので遅らせない
  const micro = new Map<number, number>();
  if (p.micro.rate > 0) {
    const gapAfter = (i: number) => ((placed[i + 1]?.beat ?? beats) - placed[i].beat) * beatMs;
    const able = placed.map((_, i) => i).filter((i) => popcount(placed[i].mask) > 1 && gapAfter(i) >= APART_MS);
    const [low, mid, high] = p.micro.gapsMs;
    for (let left = Math.round(p.micro.rate * placed.length); left > 0 && able.length > 0; left--) {
      const i = able.splice(Math.floor(rng() * able.length), 1)[0];
      const own = notes.filter((n) => n.t === placed[i].beat && n.l !== 0);
      const late = own.filter(() => rng() < 0.5).slice(0, own.length - 1);
      const u = rng();
      const delay = u < 0.5 ? low + (mid - low) * u * 2 : mid + (high - mid) * (u * 2 - 1);
      for (const n of late.length ? late : own.slice(0, 1)) micro.set(notes.indexOf(n), Math.min(delay, gapAfter(i) - 20));
    }
  }
  return { notes, tempo, beats, micro };
}

export interface DrillPart { hard: number; fromBeat: number; toBeat: number }
export interface Drill { data: BmsChartData; parts: DrillPart[] }

const LEAD_BEATS = 4;
/** 速さの違う難所へ移るときだけ、持ち直すための1小節を置く。同じ速さなら、休みを入れずにつなぐ */
const GEAR_BEATS = 4;
/** 難所ドリルの長さ（秒）。短ければ、同じ特徴で作り直したものをもう一巡つなぐ */
export const DRILL_SECONDS = { min: 30, max: 60 };

/** 合成で狙う特徴。難しさの段階と重点練習を反映したもの */
export const targetsOf = (blueprint: Blueprint, strength: Strength, weak: readonly Load[] = []) =>
  blueprint.hard.map((h) => focusProfile(scaleProfile(h, blueprint.overall.mainLoad, strength), weak));

/** 難所だけを集めたドリル。同じ引数なら、必ず同じ譜面になる */
export function makeDrill(blueprint: Blueprint, strength: Strength, seed: number, weak: readonly Load[] = []): Drill {
  const targets = targetsOf(blueprint, strength, weak);
  /** 重点練習では、苦手な要素のある難所を先に選ぶ */
  const wanted = (i: number) => blueprint.hard[i].score * (weak.some((l) => hasLoad(blueprint.hard[i], l) && blueprint.hard[i].reasons.includes(l)) ? 1.4 : 1);
  const timeline: BpmSegment[] = [];
  const raw: (Omit<ChartNote, 'id' | 'timeMs' | 'endTimeMs'> & { late: number })[] = [];
  const parts: DrillPart[] = [];
  let beat = LEAD_BEATS;
  let seconds = 0;
  const speed = (at: number, bpm: number) => {
    const last = timeline.at(-1);
    if (last?.bpm === bpm) return;
    timeline.push({ beat: at, bpm, timeMs: last ? last.timeMs + ((at - last.beat) * 60_000) / last.bpm : 0 });
  };
  if (targets.length > 0) speed(0, targets[0].tempo.bpm);
  // 60秒に収まる分だけ、難しい所から先に選ぶ。並べる順番は曲の順
  const lengthOf = (p: Target) => (p.bars * 4 * 60) / p.tempo.bpm;
  const chosen = new Set<number>();
  let sum = 0;
  for (const i of targets.map((_, k) => k).sort((a, b) => wanted(b) - wanted(a))) {
    if (chosen.size > 0 && sum + lengthOf(targets[i]) > DRILL_SECONDS.max) continue;
    chosen.add(i);
    sum += lengthOf(targets[i]);
  }
  for (let round = 0; round < 8 && targets.length > 0 && seconds < DRILL_SECONDS.min; round++) {
    for (const [hard, p] of targets.entries()) {
      const length = lengthOf(p);
      if (!chosen.has(hard) || (seconds > 0 && seconds + length > DRILL_SECONDS.max)) continue;
      const made = synthesize(p, (seed + round * 7919 + hard * 104729) >>> 0);
      const from = timeline.at(-1)!.bpm;
      if (parts.length > 0 && Math.abs(from / p.tempo.bpm - 1) > 0.02) {
        beat += GEAR_BEATS;
        seconds += (GEAR_BEATS * 60) / p.tempo.bpm;
      }
      if (parts.length > 0) speed(from === timeline.at(-1)!.bpm && beat > parts.at(-1)!.toBeat ? beat - GEAR_BEATS / 2 : beat, p.tempo.bpm);
      for (const t of made.tempo) speed(beat + t.beat, p.tempo.bpm * t.ratio);
      made.notes.forEach((n, i) => raw.push({ ...n, t: beat + n.t, ...(n.end === undefined ? {} : { end: beat + n.end }), late: made.micro.get(i) ?? 0 }));
      parts.push({ hard, fromBeat: beat, toBeat: beat + made.beats });
      beat += made.beats;
      seconds += length;
    }
  }
  const clock = clockOf(timeline.length ? timeline : [{ beat: 0, bpm: 150, timeMs: 0 }]);
  const bpmAt = (b: number) => timeline.findLast((s) => s.beat <= b + 1e-9)!.bpm;
  const notes = raw
    .map((n): ChartNote => {
      const t = n.t + (n.late * bpmAt(n.t)) / 60_000;
      return { id: 0, t, timeMs: clock(t), l: n.l, type: n.type, ...(n.end === undefined ? {} : { end: n.end, endTimeMs: clock(n.end) }) };
    })
    .sort((a, b) => a.timeMs - b.timeMs || a.l - b.l)
    // ズレで遅らせたノーツが、同じ鍵の次の打鍵に重なることがある
    .filter((n, i, list) => !list.slice(Math.max(0, i - 12), i).some((m) => m.l === n.l && n.timeMs - (m.endTimeMs ?? m.timeMs) < 25))
    .map((n, i) => ({ ...n, id: i + 1 }));
  return { data: { timeline, bars: Array.from({ length: Math.ceil(beat / 4) }, (_, i) => i * 4), notes }, parts };
}
