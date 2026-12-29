import type { BmsChartData } from '../bms/bmsChart';
import type { ChartNote } from '../types';
import { clockOf, popcount, stepsOf, within } from './steps';

/** 難しさの要素。1ノーツを叩く負荷を 1 として、足し合わせられる形にそろえる */
export const LOADS = ['density', 'chord', 'jack', 'scratch', 'cn', 'delay', 'sofran', 'hand'] as const;
export type Load = (typeof LOADS)[number];
export type Loads = Record<Load, number>;

export const LOAD_LABELS: Record<Load, string> = {
  density: '物量', chord: '同時押し', jack: '縦連・軸', scratch: '皿と皿まわり', cn: 'CN の拘束', delay: 'ズレ', sofran: '速度変化', hand: '片手の負荷',
};
/** 確かに数えられるものと、見方しだいで変わるもの */
export const LOAD_CONFIDENCE: Record<Load, 'sure' | 'estimate'> = {
  density: 'sure', chord: 'sure', jack: 'sure', scratch: 'sure', cn: 'sure', sofran: 'sure', delay: 'estimate', hand: 'estimate',
};
/** RANDOM をかけると変わるもの */
export const PLACEMENT_BOUND: ReadonlySet<Load> = new Set(['hand']);

const none = (): Loads => ({ density: 0, chord: 0, jack: 0, scratch: 0, cn: 0, delay: 0, sofran: 0, hand: 0 });

export interface CurvePoint {
  timeMs: number;
  /** 2秒と6秒の窓を合わせた複合の難しさ。ノーツ／秒に直した目安 */
  total: number;
  loads: Loads;
}

export interface Reason {
  load: Load;
  /** 区間と、曲全体の平均 */
  here: number;
  usual: number;
}

export interface HardSection {
  fromBeat: number;
  toBeat: number;
  fromMs: number;
  toMs: number;
  /** 何小節目か（1から） */
  fromBar: number;
  toBar: number;
  score: number;
  reasons: Reason[];
  /** peak は難しさの山、skill は密度ではなく技術で選んだ所、sustained は山ではないが落ちないまま続く所 */
  /** sofran は、速さの変化を丸ごと含むように取り直した所 */
  kind: 'peak' | 'skill' | 'sustained' | 'sofran';
}

/** 休憩とみなして、練習に入れない区間 */
export interface Rest {
  fromBar: number;
  toBar: number;
  fromMs: number;
  toMs: number;
  /** 曲の中央値に対する負荷 */
  level: number;
}

/** 難所と難所の間の、短い谷 */
export interface Valley {
  fromBar: number;
  toBar: number;
  seconds: number;
  /** 前後の難所に対する負荷 */
  level: number;
  /** kept: 手が休まらないので残した。rested: 手が休まるので外した。split: 休まらないが、つなぐと長すぎるので分けた */
  outcome: 'kept' | 'rested' | 'split';
}

export interface SongAnalysis {
  curve: CurvePoint[];
  average: Loads;
  sections: HardSection[];
  seconds: number;
  averageDensity: number;
  /** 0.5・1・2秒の窓での最大（ノーツ／秒） */
  peaks: { half: number; one: number; two: number };
  /** 平均の1.3倍を超える密度が、いちばん長く続いた秒数 */
  longestDense: number;
  rests: Rest[];
  valleys: Valley[];
  /** 1秒あたりの負荷がこれ以下の小節が続くと、休憩とみなす */
  calm: number;
  /** 難所の置かれ方 */
  shape: string;
}

const STEP_MS = 250;
const [SHORT_MS, LONG_MS] = [2000, 6000];

/** ノーツごとの負荷。どれも「1ノーツぶん」を単位にした、決め打ちの重み（docs/song-practice.md） */
function noteLoads({ timeline, notes }: BmsChartData): { timeMs: number; loads: Loads }[] {
  const lastOn = new Array<number>(8).fill(-Infinity);
  const heldUntil = new Array<number>(8).fill(-Infinity);
  const steps = stepsOf(notes);
  const stepOf = new Map<ChartNote, (typeof steps)[number]>();
  for (const s of steps) for (const n of s.notes) stepOf.set(n, s);
  const scratches = notes.filter((n) => n.l === 0).map((n) => n.timeMs);
  const changes = timeline.flatMap((s, i) => {
    const before = timeline.slice(0, i).findLast((x) => !x.stop);
    if (s.stop) return [{ timeMs: s.timeMs, size: 1 }];
    return before && before.bpm !== s.bpm ? [{ timeMs: s.timeMs, size: Math.min(2, Math.abs(Math.log2(s.bpm / before.bpm))) }] : [];
  });
  let lastSame = [-Infinity, -Infinity];
  let nextScratch = 0;
  let nextChange = 0;
  return notes.map((n) => {
    const loads = none();
    loads.density = 1;
    const gap = n.timeMs - lastOn[n.l];
    if (n.l === 0) {
      loads.scratch = 0.8 + (gap < 220 ? 1 : 0);
    } else {
      const step = stepOf.get(n)!;
      loads.chord = (0.5 * (step.notes.length - 1)) / step.notes.length;
      if (gap < 190) loads.jack = Math.min(2.5, ((190 - gap) / 90) * 1.3);
      if (step.spreadMs > 0) loads.delay = 0.6;
      while (nextScratch < scratches.length && scratches[nextScratch] < n.timeMs - 120) nextScratch++;
      const near = Math.abs((scratches[nextScratch] ?? Infinity) - n.timeMs);
      if (near < 20) loads.scratch = 0.5;
      else if (near < 120 && n.l <= 3) loads.scratch = 0.4;
      // 4鍵はどちらの手でも取れるので、数えない
      const side = n.l < 4 ? 0 : 1;
      if (n.l !== 4) {
        if (n.timeMs - lastSame[side] < 115 && n.timeMs > lastSame[side] && gap >= 190) loads.hand = 0.35;
        lastSame = side === 0 ? [n.timeMs, lastSame[1]] : [lastSame[0], n.timeMs];
      }
    }
    const held = heldUntil.filter((end, lane) => lane !== n.l && end > n.timeMs + 1).length;
    loads.cn = 0.5 * Math.min(3, held);
    while (nextChange + 1 < changes.length && changes[nextChange + 1].timeMs <= n.timeMs) nextChange++;
    for (let i = nextChange; i >= 0 && changes[i] && n.timeMs - changes[i].timeMs < 2500; i--) {
      if (n.timeMs >= changes[i].timeMs) loads.sofran += changes[i].size * (1 - (n.timeMs - changes[i].timeMs) / 2500);
    }
    loads.sofran = Math.min(2, loads.sofran);
    lastOn[n.l] = n.timeMs;
    if (n.type === 1) heldUntil[n.l] = n.endTimeMs!;
    return { timeMs: n.timeMs, loads };
  });
}

const sum = (l: Loads): number => LOADS.reduce((s, k) => s + l[k], 0);

/** 区間の中だけで見た、1秒あたりの負荷。前後の休みに左右されないので、作った譜面と比べるときに使う */
export function loadsIn(data: BmsChartData, fromBeat: number, toBeat: number): Loads {
  const clock = clockOf(data.timeline);
  const [from, to] = [clock(fromBeat), clock(toBeat)];
  const total = none();
  for (const e of noteLoads(data)) if (e.timeMs >= from - 1 && e.timeMs < to - 1) for (const k of LOADS) total[k] += (e.loads[k] * 1000) / Math.max(1, to - from);
  return total;
}
export const loadIn = (data: BmsChartData, fromBeat: number, toBeat: number): number => sum(loadsIn(data, fromBeat, toBeat));

function peak(times: readonly number[], windowMs: number): number {
  let best = 0;
  for (let i = 0, j = 0; i < times.length; i++) {
    while (times[i] - times[j] >= windowMs) j++;
    best = Math.max(best, i - j + 1);
  }
  return (best * 1000) / windowMs;
}

export function analyzeSong(data: BmsChartData): SongAnalysis {
  const { notes } = data;
  const events = noteLoads(data);
  const [startMs, endMs] = [notes[0].timeMs, notes.at(-1)!.timeMs];
  const windowed = (center: number, width: number): Loads => {
    const total = none();
    // 窓の中心を動かすだけなので、二分探索で端を求める
    let [low, high] = [0, events.length];
    while (low < high) {
      const mid = (low + high) >> 1;
      if (events[mid].timeMs < center - width / 2) low = mid + 1;
      else high = mid;
    }
    for (let i = low; i < events.length && events[i].timeMs < center + width / 2; i++) for (const k of LOADS) total[k] += events[i].loads[k];
    for (const k of LOADS) total[k] /= width / 1000;
    return total;
  };
  const raw: { timeMs: number; short: number; long: Loads }[] = [];
  for (let t = startMs; t <= endMs; t += STEP_MS) raw.push({ timeMs: t, short: sum(windowed(t, SHORT_MS)), long: windowed(t, LONG_MS) });

  // 仮想のゲージ。この曲のふつう（上から3割の所）を超えた分だけ減り、下回ると戻る。続く難所ほど深く減る
  const usual = [...raw].sort((a, b) => a.short - b.short)[Math.floor(raw.length * 0.7)].short;
  let drain = 0;
  const curve = raw.map(({ timeMs, short, long }): CurvePoint => {
    drain = Math.max(0, Math.min(1, drain + 0.12 * Math.max(-1, short / Math.max(1, usual) - 1)));
    return { timeMs, total: (0.5 * short + 0.5 * sum(long)) * (1 + 0.15 * drain), loads: long };
  });
  const seconds = Math.max(1, (endMs - startMs) / 1000);
  const average = none();
  for (const e of events) for (const k of LOADS) average[k] += e.loads[k] / seconds;

  const times = notes.map((n) => n.timeMs);
  const averageDensity = notes.length / seconds;
  let [longestDense, run] = [0, 0];
  for (const p of curve) {
    run = p.loads.density >= averageDensity * 1.3 ? run + STEP_MS / 1000 : 0;
    longestDense = Math.max(longestDense, run);
  }
  const eventTimes = events.map((e) => e.timeMs);
  const before = [0];
  for (const e of events) before.push(before.at(-1)! + sum(e.loads));
  const at = (ms: number) => { const i = eventTimes.findIndex((t) => t >= ms - 1); return before[i < 0 ? events.length : i]; };
  const { sections: found, ...divided } = divideSong(data, curve, average, (from, to) => ((at(to) - at(from)) * 1000) / Math.max(1, to - from));
  const sections = withSofran(data, curve, average, found);
  return {
    curve, average, ...divided, rests: divided.rests.filter((r) => !sections.some((s) => s.kind === 'sofran' && r.fromMs < s.toMs && r.toMs > s.fromMs)), sections, seconds, averageDensity, longestDense,
    peaks: { half: peak(times, 500), one: peak(times, 1000), two: peak(times, 2000) },
    shape: shapeOf(sections, startMs, endMs),
  };
}

/** 速さの変化とみなす、いちばん小さい比。続きとみなす間隔（拍）、前後に付ける長さ（拍）、いちばん長い区間（拍） */
const [MOVE, JOINED, AROUND_MOVE, LONGEST_MOVE] = [1.04, 24, 8, 80];
/** ソフランの区間が難所から外れている・途中で切れているときは、変化のまとまりを丸ごと1つの難所にする */
function withSofran(data: BmsChartData, curve: readonly CurvePoint[], average: Loads, sections: readonly HardSection[]): HardSection[] {
  const speeds = data.timeline.filter((s) => !s.stop);
  const lastBeat = data.notes.at(-1)!.t;
  const moves = speeds.slice(1).map((s, i) => ({ beat: s.beat, size: Math.abs(Math.log2(s.bpm / speeds[i].bpm)) })).filter((m) => m.size >= Math.log2(MOVE) && m.beat > 0 && m.beat < lastBeat);
  const groups: { beat: number; size: number }[][] = [];
  for (const m of moves) {
    const own = groups.at(-1);
    if (own && m.beat - own.at(-1)!.beat <= JOINED && m.beat - own[0].beat <= LONGEST_MOVE - 2 * AROUND_MOVE) own.push(m);
    else groups.push([m]);
  }
  const total = (g: { size: number }[]) => g.reduce((s, m) => s + m.size, 0);
  const main = groups.sort((a, b) => total(b) - total(a))[0];
  // 3回以上動くか、1.4倍を超えて動くものだけ。わずかな揺れは、ソフランの練習にならない
  if (!main || (main.length < 3 && total(main) < Math.log2(1.4))) return [...sections];
  if (sections.some((s) => main.every((m) => m.beat > s.fromBeat - 1e-6 && m.beat < s.toBeat))) return [...sections];
  const bars = data.bars.filter((b) => b <= lastBeat + 4);
  const a = Math.max(0, bars.findLastIndex((b) => b <= Math.max(0, main[0].beat - AROUND_MOVE) + 1e-6));
  const end = bars.findIndex((b) => b >= main.at(-1)!.beat + AROUND_MOVE - 1e-6);
  const b = end < 0 ? bars.length - 1 : end;
  const [fromBeat, toBeat] = [bars[a], bars[b]];
  // 1分間に数打しかない導入や余韻の揺れは、難所にしない
  if (within(data.notes, fromBeat, toBeat).length < (toBeat - fromBeat) * 2) return [...sections];
  const clock = clockOf(data.timeline);
  const [fromMs, toMs] = [clock(fromBeat), clock(toBeat)];
  const inside = curve.filter((p) => p.timeMs >= fromMs && p.timeMs < toMs);
  if (inside.length === 0) return [...sections];
  const own: HardSection = {
    fromBeat, toBeat, fromMs, toMs, fromBar: a + 1, toBar: b, kind: 'sofran', score: Math.max(...inside.map((p) => p.total)),
    reasons: LOADS.map((load) => ({ load, here: inside.reduce((s, p) => s + p.loads[load], 0) / inside.length, usual: average[load] })).filter((r) => r.load === 'sofran' || r.here - r.usual > 0.25).sort((x, y) => (x.load === 'sofran' ? -1 : y.load === 'sofran' ? 1 : y.here - y.usual - (x.here - x.usual))).slice(0, 4),
  };
  const kept = sections.filter((s) => s.toBeat <= fromBeat + 1e-6 || s.fromBeat >= toBeat - 1e-6).sort((x, y) => y.score - x.score).slice(0, MAX_PEAKS);
  return [...kept, own].sort((x, y) => x.fromBeat - y.fromBeat);
}

/** 難所の長さ（小節と時間） */
const [MIN_BARS, MAX_BARS] = [2, 8];
const [MIN_MS, MAX_MS] = [4000, 14_000];
/** 難所は、密度も含めた山が3つまでと、技術で難しい所が1つまで */
const MAX_PEAKS = 3;
/** 曲の中央値のこの倍率までを「落ちている」とみなす。山が低い曲では、山の高さとの比で決める */
const [CALM_OF_MEDIAN, CALM_OF_PEAK] = [1, 0.7];
/** 1拍がふだんのこの倍率より長ければ、低速の所とみなす */
const SLOW = 1.15;
/** これだけ続けば休憩。難所と難所の間で、これより短い谷は、中身を見て決める */
const REST_BLOCK_MS = 3000;
const VALLEY_MS = 6000;
/** 谷で、難所の負荷のこの割合を下回れば、手が休まる */
const RECOVERY_LEVEL = 0.7;
/** 難所でなくても、落ちないままこれだけ続けば、持続してしんどい所とする */
const SUSTAINED_MS = 12_000;

/** 難所・持続区間・休憩を、小節の単位で切り分ける */
function divideSong(data: BmsChartData, curve: readonly CurvePoint[], average: Loads, loadPerMs: (from: number, to: number) => number): Pick<SongAnalysis, 'sections' | 'rests' | 'valleys' | 'calm'> {
  const clock = clockOf(data.timeline);
  const lastBeat = data.notes.at(-1)!.t;
  const bars = [...data.bars.filter((b) => b <= lastBeat + 1e-6)];
  if (bars[0] !== 0) bars.unshift(0);
  bars.push(data.bars.find((b) => b > lastBeat + 1e-6) ?? lastBeat + 4);
  const barMs = bars.map(clock);
  const count = bars.length - 1;
  const barAt = (ms: number) => barMs.findLastIndex((x) => x <= ms + 1e-6);
  const meanIn = (a: number, b: number, value: (p: CurvePoint) => number): number => {
    const of = curve.filter((p) => p.timeMs >= barMs[a] && p.timeMs < barMs[b]);
    return of.length ? of.reduce((s, p) => s + value(p), 0) / of.length : 0;
  };
  // 窓を通した曲線は、難所のすぐ後ろまで高く残る。休憩かどうかは、その小節に入っている負荷だけで見る
  const load = Array.from({ length: count }, (_, i) => loadPerMs(barMs[i], barMs[i + 1]));
  const played = load.filter((v) => v > 0).sort((x, y) => x - y);
  const median = played[played.length >> 1] ?? 0;
  const high = played[Math.floor(played.length * 0.95)] ?? 0;
  const calm = Math.min(median * CALM_OF_MEDIAN, high * CALM_OF_PEAK);
  // 曲のふだんより遅い所は、時間あたりでは軽く見えても、譜面は詰まっていて読みにくい。拍あたりでも軽いときだけ休憩にする
  const msPerBeat = load.map((_, i) => (barMs[i + 1] - barMs[i]) / Math.max(1e-6, bars[i + 1] - bars[i]));
  const usualPace = msPerBeat.toSorted((x, y) => x - y)[count >> 1];
  const crowded = load.map((v, i) => msPerBeat[i] > usualPace * SLOW && v * msPerBeat[i] > calm * usualPace);
  const resting = load.map((v, i) => v <= calm && !crowded[i]);
  // 1小節だけ落ちた所は休憩に数えない（フレーズの切れ目）。続けて落ちていて、初めて休憩になる
  const spans: { a: number; b: number }[] = [];
  for (let i = 0; i < count; ) {
    let j = i;
    while (j < count && resting[j]) j++;
    if (j > i) spans.push({ a: i, b: j });
    i = Math.max(j, i + 1);
  }
  const isRest = new Array<boolean>(count).fill(false);
  for (const { a, b } of spans) if (barMs[b] - barMs[a] >= REST_BLOCK_MS) isRest.fill(true, a, b);

  const taken = [...isRest];
  const found: { a: number; b: number; kind: HardSection['kind'] }[] = [];
  const pick = (value: (p: CurvePoint) => number, least: number, kind: HardSection['kind']): boolean => {
    const free = curve.filter((p) => {
      const bar = barAt(p.timeMs);
      return bar >= 0 && bar < count && !taken[bar];
    });
    if (free.length === 0) return false;
    const top = free.reduce((a, b) => (value(b) > value(a) ? b : a));
    if (value(top) < least) return false;
    let a = barAt(top.timeMs);
    let b = a + 1;
    // 山の両側へ、難しさが落ちない間だけ小節ごとに広げる
    while (b - a < MAX_BARS) {
      const left = a > 0 && !taken[a - 1] ? meanIn(a - 1, a, value) : -1;
      const right = b < count && !taken[b] ? meanIn(b, b + 1, value) : -1;
      const best = Math.max(left, right);
      if (best < 0 || (b - a >= MIN_BARS && barMs[b] - barMs[a] >= MIN_MS && (best < value(top) * 0.85 || barMs[b] - barMs[a] > MAX_MS))) break;
      if (left >= right) a--;
      else b++;
    }
    // 突入の仕方も難所のうち。落ち着いていない小節がすぐ前にあれば、助走として1小節入れる
    if (b - a < MAX_BARS && a > 0 && !taken[a - 1] && !resting[a - 1]) a--;
    taken.fill(true, a, b);
    found.push({ a, b, kind });
    return true;
  };
  const skill = (p: CurvePoint) => p.total * (1 - (p.loads.density + p.loads.chord) / Math.max(1, sum(p.loads)));
  const best = Math.max(...curve.map((p) => p.total));
  while (found.length < MAX_PEAKS && pick((p) => p.total, best * 0.8, 'peak'));
  // 密度が低くても技術的に難しい所のために、1つ空けておく。曲の山からあまりに離れた、ただの静かな小節は選ばない
  const usualSkill = curve.reduce((s, p) => s + skill(p), 0) / curve.length;
  pick((p) => (p.total >= best * 0.5 ? skill(p) : 0), Math.max(1.5, usualSkill * 1.3), 'skill');
  // 山ではないが、休みなく続いてしんどい所。いちばん長いものから、重い所を切り出す
  let [longA, longB] = [0, 0];
  for (let i = 0; i < count; ) {
    let j = i;
    while (j < count && !taken[j]) j++;
    if (barMs[j] - barMs[i] > barMs[longB] - barMs[longA]) [longA, longB] = [i, j];
    i = Math.max(j, i + 1);
  }
  if (barMs[longB] - barMs[longA] >= SUSTAINED_MS) {
    const size = Math.min(MAX_BARS, longB - longA);
    const starts = Array.from({ length: longB - longA - size + 1 }, (_, i) => longA + i);
    const a = starts.reduce((x, y) => (meanIn(y, y + size, (p) => p.total) > meanIn(x, x + size, (p) => p.total) ? y : x));
    found.push({ a, b: a + size, kind: 'sustained' });
  }
  found.sort((x, y) => x.a - y.a);

  // 難所と難所の間の短い谷。手が休まらないものは、つながった1つの難所として残す
  const valleys: Valley[] = [];
  for (let i = 0; i + 1 < found.length; ) {
    const [x, y] = [found[i], found[i + 1]];
    const ms = barMs[y.a] - barMs[x.b];
    if (ms > VALLEY_MS) { i++; continue; }
    const around = (loadPerMs(barMs[x.a], barMs[x.b]) + loadPerMs(barMs[y.a], barMs[y.b])) / 2;
    const level = y.a > x.b ? loadPerMs(barMs[x.b], barMs[y.a]) / Math.max(1e-9, around) : 1;
    const tired = level >= RECOVERY_LEVEL;
    const fits = y.b - x.a <= MAX_BARS * 1.5;
    if (y.a > x.b) valleys.push({ fromBar: x.b + 1, toBar: y.a, seconds: ms / 1000, level, outcome: !tired ? 'rested' : fits ? 'kept' : 'split' });
    if (tired && fits) found.splice(i, 2, { a: x.a, b: y.b, kind: x.kind === 'sustained' ? y.kind : x.kind });
    else i++;
  }
  const inside = (i: number) => found.some((f) => i >= f.a && i < f.b);
  const rests: Rest[] = [];
  for (const { a, b } of spans) {
    if (!isRest[a] || inside(a)) continue;
    rests.push({ fromBar: a + 1, toBar: b, fromMs: barMs[a], toMs: barMs[b], level: loadPerMs(barMs[a], barMs[b]) / Math.max(1e-9, median) });
  }
  const sections = found.map(({ a, b, kind }): HardSection => ({
    fromBeat: bars[a], toBeat: bars[b], fromMs: barMs[a], toMs: barMs[b], fromBar: a + 1, toBar: b, kind,
    score: Math.max(...curve.filter((p) => p.timeMs >= barMs[a] && p.timeMs < barMs[b]).map((p) => p.total)),
    reasons: LOADS.map((l) => ({ load: l, here: meanIn(a, b, (p) => p.loads[l]), usual: average[l] }))
      .filter((r) => r.here - r.usual > 0.25)
      .sort((x, y) => y.here - y.usual - (x.here - x.usual))
      .slice(0, 4),
  }));
  return { sections, rests, valleys, calm };
}

function shapeOf(sections: readonly HardSection[], startMs: number, endMs: number): string {
  if (sections.length === 0) return '目立つ難所はありません';
  const at = (s: HardSection) => ((s.fromMs + s.toMs) / 2 - startMs) / Math.max(1, endMs - startMs);
  const hardest = sections.reduce((a, b) => (b.score > a.score ? b : a));
  const place = at(hardest);
  return place > 0.8 ? 'ラスト殺し（いちばんの難所が終盤）' : place > 0.55 ? '後半に難所' : place > 0.3 ? '中盤に難所' : '前半に難所';
}

/** 区間でよく使う鍵盤の組み合わせ。画面で見るためだけのもので、Blueprint には入れない */
export function commonShapes(data: BmsChartData, { fromBeat, toBeat }: Pick<HardSection, 'fromBeat' | 'toBeat'>, top = 5): { keys: number[]; count: number }[] {
  const counts = new Map<number, number>();
  for (const s of stepsOf(data.notes)) if (s.beat >= fromBeat && s.beat < toBeat && popcount(s.mask) > 1) counts.set(s.mask, (counts.get(s.mask) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, top).map(([mask, count]) => ({ keys: [1, 2, 3, 4, 5, 6, 7].filter((k) => mask & (1 << (k - 1))), count }));
}
