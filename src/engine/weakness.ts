import { NOTE_UNITS, noteUnits, speedPointsFromBpm } from './chartTraits';
import type { NoteUnit } from './chartTraits';
import { JUDGE_TIMINGS } from './judge';
import { buildDigest, replayRun, windowsOf } from './replay';
import type { InputColumns, RunBundle, RunRecord } from './runTypes';
import type { ChartNote, JudgeRecord, JudgeTiming } from './types';

/**
 * ミスが多い配置を見つける。
 * 難しい所ほどミスは増えるので、全体の平均ではなく、密度の近い別の配置と比べる。
 * 示すのは「どの配置でミスが多いか」だけで、押し方や原因には触れない。
 */

/** 前後この時間に来るノーツの数で、その場所の密度を測る（ms、実時間） */
const DENSITY_HALF_WINDOW_MS = 1000;
/** 密度をこの幅で区切り、同じ区切りの中で比べる（個/秒） */
const DENSITY_STEP = 2;
/** 前後この時間に打鍵が1つもない所は、弾いていないとみなして数えない（ms、実時間） */
const IDLE_MS = 2000;

interface Tally {
  notes: number;
  misses: number;
}

/** 1回のプレイの集計。密度の区切りごとに、配置の種類の組（NOTE_UNITS の並びのビット）で分ける */
export interface PlaySample {
  chartHash: string;
  cells: Map<number, Map<number, Tally>>;
}

const bitOf = (unit: NoteUnit): number => 1 << NOTE_UNITS.indexOf(unit);

const isMiss = (r: JudgeRecord): boolean => r.judge === 'BAD' || r.judge === 'POOR';

const add = (into: Tally, missed: boolean): void => {
  into.notes++;
  if (missed) into.misses++;
};

/** 倍率を途中で変えたプレイは、配置の種類も密度も変わるので、倍率ごとに分ける */
function rateSpans(record: RunRecord): { from: number; to: number; rate: number }[] {
  const spans = [{ from: -Infinity, to: Infinity, rate: record.initialRate }];
  for (const c of record.controls) {
    const last = spans[spans.length - 1];
    if (c.type !== 'rate' || c.rate === last.rate) continue;
    last.to = c.chartMs;
    spans.push({ from: c.chartMs, to: Infinity, rate: c.rate });
  }
  return spans;
}

/**
 * 叩けたノーツの id。打鍵とノーツを、GOOD の幅の中で最も多く対応するように組にする。
 * 判定の結果をそのまま使うと、同じ鍵が続く所では1回の打ち損ねで後の打鍵がずれて BAD が連なり、
 * 縦連などのミスが実際より多く見えてしまう。
 */
function hitNotes(notes: readonly ChartNote[], inputs: InputColumns, goodMs: number): Set<number> {
  const presses: number[][] = Array.from({ length: 8 }, () => []);
  for (let i = 0; i < inputs.count; i++) {
    if (inputs.judged[i] && inputs.kind[i] === 0) presses[inputs.lane[i]].push(inputs.chartMs[i]);
  }
  for (const lane of presses) lane.sort((a, b) => a - b);
  const next = new Array<number>(8).fill(0);
  const hit = new Set<number>();
  for (const n of [...notes].sort((a, b) => a.timeMs - b.timeMs)) {
    const lane = presses[n.l];
    while (next[n.l] < lane.length && lane[next[n.l]] < n.timeMs - goodMs) next[n.l]++;
    if (next[n.l] >= lane.length || lane[next[n.l]] > n.timeMs + goodMs) continue;
    next[n.l]++;
    hit.add(n.id);
  }
  return hit;
}

/** 今の設定と同じ判定幅で遊んだ記録か。設定名ではなく数値で見るので、あとで値を見直しても混ざらない */
export function isSameTiming(record: RunRecord, timing: JudgeTiming): boolean {
  const used = windowsOf(record);
  const now = JUDGE_TIMINGS[timing];
  return (['tap', 'tail'] as const).every((part) =>
    (['PGREAT', 'GREAT', 'GOOD', 'BAD'] as const).every((kind) => used[part][kind] === now[part][kind])
  );
}

/** 記録から判定をやり直して集計する。記録と合わないものは使わない */
export function samplePlay(bundle: RunBundle): PlaySample | null {
  const { record, chart, inputs } = bundle;
  const judge = replayRun(bundle);
  if (buildDigest(judge).recordsHash !== record.digest.recordsHash) return null;

  // CN は、押し始められても離しを逃したらミス1個と数える
  const hit = hitNotes(chart.notes, inputs, windowsOf(record).tap.GOOD);
  const missed = new Map<number, boolean>();
  const started = new Set<number>();
  for (const r of judge.getRecords()) {
    if (r.isEmptyPoor || r.noteId < 0) continue;
    if (r.phase === 'cn-tail') {
      if (started.has(r.noteId) && isMiss(r)) missed.set(r.noteId, true);
      continue;
    }
    missed.set(r.noteId, !hit.has(r.noteId));
    if (!isMiss(r)) started.add(r.noteId);
  }
  const presses = Array.from(inputs.chartMs).filter((_, i) => inputs.judged[i] && inputs.kind[i] === 0);
  presses.sort((a, b) => a - b);

  const speeds = speedPointsFromBpm(chart.bpmTimeline);
  const cells: PlaySample['cells'] = new Map();
  for (const { from, to, rate } of rateSpans(record)) {
    const notes = chart.notes.filter((n) => n.timeMs >= from && n.timeMs < to);
    tallyNotes(cells, notes, noteUnits(notes, speeds, rate), missed, presses, rate);
  }
  return { chartHash: record.chartHash, cells };
}

function tallyNotes(
  cells: PlaySample['cells'],
  source: readonly ChartNote[],
  units: ReadonlyMap<number, readonly NoteUnit[]>,
  missed: ReadonlyMap<number, boolean>,
  presses: readonly number[],
  rate: number
): void {
  const notes = [...source].sort((a, b) => a.timeMs - b.timeMs);
  const half = DENSITY_HALF_WINDOW_MS * rate;
  const idle = IDLE_MS * rate;
  let left = 0;
  let right = 0;
  let press = 0;
  for (const n of notes) {
    while (notes[left].timeMs < n.timeMs - half) left++;
    while (right < notes.length && notes[right].timeMs <= n.timeMs + half) right++;
    while (press < presses.length && presses[press] < n.timeMs - idle) press++;
    const result = missed.get(n.id);
    if (result === undefined || press >= presses.length || presses[press] > n.timeMs + idle) continue;
    const density = (right - left) / ((2 * DENSITY_HALF_WINDOW_MS) / 1000);
    const key = Math.floor(density / DENSITY_STEP);
    let cell = cells.get(key);
    if (!cell) cells.set(key, (cell = new Map()));
    const kinds = (units.get(n.id) ?? []).reduce((mask, unit) => mask | bitOf(unit), 0);
    let tally = cell.get(kinds);
    if (!tally) cell.set(kinds, (tally = { notes: 0, misses: 0 }));
    add(tally, result);
  }
}

/** 同じプレイの中に比べる相手がこれだけあれば、そのプレイの中だけで比べる */
const MIN_PEERS_IN_PLAY = 15;
/** ないときは、ほかの譜面の近い密度と比べる。そのとき必要な数 */
const MIN_PEERS_ELSEWHERE = 100;

/** 判断に必要な量。同じ譜面は何回遊んでも1つと数える */
export const MIN_CHARTS = 4;
export const MIN_NOTES = 150;
/** 該当ノーツと比べる相手を合わせた、最低限のミスの数 */
const MIN_MISSES = 10;
/** ミスが少なくても、これだけのノーツがあれば「差なし」と言える */
const PLENTY_NOTES = 800;
/** 偶然の範囲を超えていても、差がこれより小さければ苦手としない */
const MIN_RATIO = 1.3;
const MIN_GAP = 0.01;

export interface UnitResult {
  unit: NoteUnit;
  verdict: 'weak' | 'even' | 'unknown';
  /** 比べられた譜面とノーツの数 */
  charts: number;
  notes: number;
  /** ミスの割合と、密度の近い別の配置でのミスの割合 */
  missRate: number;
  peerMissRate: number;
}

interface Comparison {
  charts: Set<string>;
  notes: number;
  misses: number;
  peerMisses: number;
  /** ミスの割合の比 */
  ratio: number;
}

/** 該当するノーツと、そうでないノーツに分ける。skip に入る種類のノーツはどちらにも数えない */
function split(cell: ReadonlyMap<number, Tally>, bit: number, skip: number): [own: Tally, peer: Tally] {
  const own = { notes: 0, misses: 0 };
  const peer = { notes: 0, misses: 0 };
  for (const [kinds, tally] of cell) {
    if (kinds & skip) continue;
    const side = kinds & bit ? own : peer;
    side.notes += tally.notes;
    side.misses += tally.misses;
  }
  return [own, peer];
}

/** 層ごとの比を、ノーツ数で重み付けしてまとめる（マンテル・ヘンツェル法） */
function compare(samples: readonly PlaySample[], unit: NoteUnit, skip: number): Comparison {
  const bit = bitOf(unit);
  const elsewhere = new Map<number, Tally>();
  const layers: { chartHash: string; key: number; own: Tally; peer: Tally }[] = [];
  for (const { chartHash, cells } of samples)
    for (const [key, cell] of cells) {
      const [own, peer] = split(cell, bit, skip);
      const pool = elsewhere.get(key) ?? { notes: 0, misses: 0 };
      pool.notes += peer.notes;
      pool.misses += peer.misses;
      elsewhere.set(key, pool);
      if (own.notes > 0) layers.push({ chartHash, key, own, peer });
    }

  const out: Comparison = { charts: new Set(), notes: 0, misses: 0, peerMisses: 0, ratio: 1 };
  let up = 0;
  let down = 0;
  const layer = (own: Tally, peer: Tally) => {
    const total = own.notes + peer.notes;
    up += (own.misses * peer.notes) / total;
    down += (peer.misses * own.notes) / total;
    out.peerMisses += peer.misses;
  };
  const leftover = new Map<number, Tally>();
  for (const { chartHash, key, own, peer } of layers) {
    if (peer.notes >= MIN_PEERS_IN_PLAY) layer(own, peer);
    else if (elsewhere.get(key)!.notes >= MIN_PEERS_ELSEWHERE) {
      const rest = leftover.get(key) ?? { notes: 0, misses: 0 };
      rest.notes += own.notes;
      rest.misses += own.misses;
      leftover.set(key, rest);
    } else continue;
    out.charts.add(chartHash);
    out.notes += own.notes;
    out.misses += own.misses;
  }
  for (const [key, own] of leftover) layer(own, elsewhere.get(key)!);
  // どちらかが0でも比を求められるように、半分ずつ足す
  out.ratio = (up + 0.5) / (down + 0.5);
  return out;
}

/** 自由度 df の t 分布の片側 0.5% 点（近似）。14種類を一度に調べるので、厳しめにとる */
function tCritical(df: number): number {
  const z = 2.576;
  return z + (z ** 3 + z) / (4 * df) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * df * df);
}

/** 譜面を1つずつ抜いて比がどれだけ動くかを見て、偶然でも起こりうる幅の下の端を求める */
function lowerRatio(
  samples: readonly PlaySample[],
  unit: NoteUnit,
  skip: number,
  whole: Comparison
): number {
  const charts = [...whole.charts];
  const logs = charts.map((hash) =>
    Math.log(compare(samples.filter((s) => s.chartHash !== hash), unit, skip).ratio)
  );
  const mean = logs.reduce((a, b) => a + b, 0) / logs.length;
  const spread = logs.reduce((sum, v) => sum + (v - mean) ** 2, 0);
  const error = Math.sqrt(((logs.length - 1) / logs.length) * spread);
  return Math.exp(Math.log(whole.ratio) - tCritical(logs.length - 1) * error);
}

function judgeUnit(samples: readonly PlaySample[], unit: NoteUnit, skip: number): UnitResult {
  const whole = compare(samples, unit, skip);
  const { notes, misses, peerMisses, ratio } = whole;
  const charts = whole.charts.size;
  const missRate = notes > 0 ? misses / notes : 0;
  const peerMissRate = missRate / ratio;
  const base = { unit, charts, notes, missRate, peerMissRate };
  if (charts < MIN_CHARTS || notes < MIN_NOTES) return { ...base, verdict: 'unknown' };
  if (misses + peerMisses < MIN_MISSES) {
    return { ...base, verdict: notes >= PLENTY_NOTES ? 'even' : 'unknown' };
  }
  const weak =
    ratio >= MIN_RATIO &&
    missRate - peerMissRate >= MIN_GAP &&
    lowerRatio(samples, unit, skip, whole) > 1;
  return { ...base, verdict: weak ? 'weak' : 'even' };
}

const gapOf = (r: UnitResult): number => r.missRate - r.peerMissRate;

/**
 * 1つのノーツは複数の種類に入るので、苦手な配置と重なるだけの種類も差が出てしまう。
 * 差の大きいものから1つずつ決め、決めたもののノーツを除いて残りを調べ直す。
 * 除くとデータが減って偶然の差も出やすくなるので、除く前にも差があったものだけを苦手とし、
 * それ以外は判断を保留する。
 */
export function findWeaknesses(samples: readonly PlaySample[]): UnitResult[] {
  const found: UnitResult[] = [];
  const suspects = new Set<NoteUnit>();
  let skip = 0;
  let rest = [...NOTE_UNITS];
  for (;;) {
    const results = rest.map((unit) => judgeUnit(samples, unit, skip)).sort((a, b) => gapOf(b) - gapOf(a));
    if (skip === 0) {
      for (const r of results) if (r.missRate >= r.peerMissRate * MIN_RATIO) suspects.add(r.unit);
    }
    const next = results.find((r) => r.verdict === 'weak' && suspects.has(r.unit));
    if (!next) {
      return [
        ...found,
        ...results.map((r) => (r.verdict === 'weak' ? { ...r, verdict: 'unknown' as const } : r)),
      ];
    }
    found.push(next);
    skip |= bitOf(next.unit);
    rest = rest.filter((unit) => unit !== next.unit);
  }
}
