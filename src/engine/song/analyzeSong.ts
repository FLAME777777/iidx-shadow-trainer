import type { BmsChartData } from '../bms/bmsChart';
import type { ChartNote } from '../types';
import { clockOf, popcount, stepsOf } from './steps';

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
  /** 密度ではなく、技術的な負荷で選んだ区間か */
  technical: boolean;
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
  rests: { fromMs: number; seconds: number }[];
  /** 難所の置かれ方 */
  shape: string;
}

const STEP_MS = 250;
const [SHORT_MS, LONG_MS] = [2000, 6000];
const REST_MS = 1500;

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
export function loadIn(data: BmsChartData, fromBeat: number, toBeat: number): number {
  const clock = clockOf(data.timeline);
  const [from, to] = [clock(fromBeat), clock(toBeat)];
  return (noteLoads(data).reduce((s, e) => s + (e.timeMs >= from - 1 && e.timeMs < to - 1 ? sum(e.loads) : 0), 0) * 1000) / Math.max(1, to - from);
}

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
  const rests = times.slice(1).flatMap((t, i) => (t - times[i] >= REST_MS ? [{ fromMs: times[i], seconds: (t - times[i]) / 1000 }] : []));
  const sections = findSections(data, curve, average);
  return {
    curve, average, sections, seconds, averageDensity, longestDense, rests,
    peaks: { half: peak(times, 500), one: peak(times, 1000), two: peak(times, 2000) },
    shape: shapeOf(sections, startMs, endMs),
  };
}

const MAX_SECTIONS = 4;
/** 難所の長さ（小節） */
const [MIN_BARS, MAX_BARS] = [2, 8];
const [MIN_MS, MAX_MS] = [4000, 14_000];

function findSections(data: BmsChartData, curve: readonly CurvePoint[], average: Loads): HardSection[] {
  const clock = clockOf(data.timeline);
  const lastBeat = data.notes.at(-1)!.t;
  const bars = [...data.bars.filter((b) => b <= lastBeat + 1e-6)];
  if (bars[0] !== 0) bars.unshift(0);
  bars.push(data.bars.find((b) => b > lastBeat + 1e-6) ?? lastBeat + 4);
  const barMs = bars.map(clock);
  const meanIn = (a: number, b: number, value: (p: CurvePoint) => number): number => {
    const of = curve.filter((p) => p.timeMs >= barMs[a] && p.timeMs < barMs[b]);
    return of.length ? of.reduce((s, p) => s + value(p), 0) / of.length : 0;
  };
  const taken = new Array<boolean>(bars.length).fill(false);
  const found: HardSection[] = [];
  const pick = (value: (p: CurvePoint) => number, least: number, technical: boolean): boolean => {
    const free = curve.filter((p) => {
      const bar = barMs.findLastIndex((ms) => ms <= p.timeMs + 1e-6);
      return bar >= 0 && bar < bars.length - 1 && !taken[bar];
    });
    if (free.length === 0) return false;
    const top = free.reduce((a, b) => (value(b) > value(a) ? b : a));
    if (value(top) < least) return false;
    let a = barMs.findLastIndex((ms) => ms <= top.timeMs + 1e-6);
    let b = a + 1;
    // 山の両側へ、難しさが落ちない間だけ小節ごとに広げる
    while (b - a < MAX_BARS) {
      const left = a > 0 && !taken[a - 1] ? meanIn(a - 1, a, value) : -1;
      const right = b < bars.length - 1 && !taken[b] ? meanIn(b, b + 1, value) : -1;
      const best = Math.max(left, right);
      if (best < 0 || (b - a >= MIN_BARS && barMs[b] - barMs[a] >= MIN_MS && (best < value(top) * 0.85 || barMs[b] - barMs[a] > MAX_MS))) break;
      if (left >= right) a--;
      else b++;
    }
    // 隣り合う難所を細切れにしない
    for (let i = Math.max(0, a - 1); i < Math.min(bars.length, b + 1); i++) taken[i] = true;
    const reasons = LOADS.map((load) => ({ load, here: meanIn(a, b, (p) => p.loads[load]), usual: average[load] }))
      .filter((r) => r.here - r.usual > 0.25)
      .sort((x, y) => y.here - y.usual - (x.here - x.usual))
      .slice(0, 4);
    found.push({ fromBeat: bars[a], toBeat: bars[b], fromMs: barMs[a], toMs: barMs[b], fromBar: a + 1, toBar: b, score: Math.max(...curve.filter((p) => p.timeMs >= barMs[a] && p.timeMs < barMs[b]).map((p) => p.total)), reasons, technical });
    return true;
  };
  const skill = (p: CurvePoint) => p.total * (1 - (p.loads.density + p.loads.chord) / Math.max(1, sum(p.loads)));
  const best = Math.max(...curve.map((p) => p.total));
  while (found.length < MAX_SECTIONS - 1 && pick((p) => p.total, best * 0.8, false));
  // 最後の1つは、密度が低くても技術的に難しい所のために空けておく
  const usualSkill = curve.reduce((s, p) => s + skill(p), 0) / curve.length;
  // 曲の山からあまりに離れた、ただの静かな小節は選ばない
  if (!pick((p) => (p.total >= best * 0.5 ? skill(p) : 0), Math.max(1.5, usualSkill * 1.3), true)) pick((p) => p.total, best * 0.8, false);
  return found.sort((a, b) => a.fromMs - b.fromMs);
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
