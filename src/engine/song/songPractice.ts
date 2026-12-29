import { bmsToChart } from '../bms/bmsChart';
import type { BmsChartData } from '../bms/bmsChart';
import { md5 } from '../bms/md5';
import { validateChart } from '../chartValidator';
import type { ChartData } from '../types';
import { loadIn } from './analyzeSong';
import type { Load, SongAnalysis } from './analyzeSong';
import { jackBars, profileOf } from './blueprint';
import type { Blueprint, Figures, Profile } from './blueprint';
import { DRILL_SECONDS, makeDrill, targetsOf } from './drill';
import type { Drill, DrillPart } from './drill';
import type { Strength } from './scale';
import { mixOf } from './mix';
import { checkSimilarity, compareRegions, DEFAULT_LIMITS } from './similarity';
import type { Similarity, SimilarityCheck, SimilarityLimits } from './similarity';
import { SONG_ENGINE_VERSION, climbShare, closeRunOf, spacingsOf, stepsOf, within } from './steps';

/** 作り直す回数の上限 */
export const MAX_TRIES = 5;
/** 特徴のうち、許容幅に入っていなければならない割合 */
export const KEEP_SHARE = 0.8;

export interface FeatureCheck { label: string; target: number; actual: number; ok: boolean; /** ほかがどれだけ合っていても、外れたら使わない */ strict?: boolean }

const meanSize = (p: Profile): number => p.sizes.reduce((s, v, i) => s + v * (i + 1), 0) / (p.sizes.reduce((s, v) => s + v, 0) || 1);
const perBeat = (p: Profile): number => p.scratch.perBeat.reduce((s, x) => s + x.count * x.share, 0);

/** 特徴が残っているか。[見出し, 値, 許す差（割合と、最低限の幅）] */
const FEATURES: [string, (p: Profile) => number, number, number][] = [
  ['密度（1拍あたり）', (p) => p.notesPerBeat, 0.15, 0.4],
  ['同時押しの平均', meanSize, 0.12, 0.15],
  ['3つ以上の同時押し', (p) => p.sizes.slice(2).reduce((s, v) => s + v, 0), 0.25, 0.08],
  ['皿（1拍あたり）', perBeat, 0.25, 0.12],
  ['縦連', (p) => (p.units.jack ?? 0) + (p.units.microJack ?? 0), 0.4, 0.12],
  ['軸', (p) => p.units.axis ?? 0, 0.4, 0.15],
  ['階段', (p) => Math.max(p.units.stairs ?? 0, p.units.slope ?? 0), 0.4, 0.12],
  ['直前と同じ鍵', (p) => p.repeat, 0.25, 0.08],
  ['CN の割合', (p) => p.cn.rate, 0.35, 0.05],
  ['ズレの割合', (p) => p.micro.rate, 0.35, 0.06],
  ['速さの変化の回数', (p) => p.tempo.ratios.length, 0.2, 0.5],
];

export function compareFeatures(target: Profile, actual: Profile): FeatureCheck[] {
  return FEATURES.map(([label, value, ratio, least]) => {
    const [t, a] = [value(target), value(actual)];
    return { label, target: t, actual: a, ok: Math.abs(a - t) <= Math.max(least, t * ratio) };
  });
}

/** 決めた数の鍵が、小節ごとに同じリズムを繰り返しているか。鍵ごとに、隣の小節と叩く位置がそろう割合を見る */
export function laneRepeats(data: BmsChartData, fromBeat: number, bars: number): number[] {
  const slots = (lane: number, bar: number) => new Set(data.notes.filter((n) => n.l === lane && n.t >= fromBeat + bar * 4 - 0.01 && n.t < fromBeat + bar * 4 + 3.99).map((n) => Math.round((n.t - fromBeat - bar * 4) * 4)));
  return [1, 2, 3, 4, 5, 6, 7]
    .map((lane) => {
      let sum = 0;
      for (let bar = 1; bar < bars; bar++) {
        const [a, b] = [slots(lane, bar - 1), slots(lane, bar)];
        sum += [...a].filter((x) => b.has(x)).length / Math.max(1, new Set([...a, ...b]).size);
      }
      return sum / Math.max(1, bars - 1);
    })
    .sort((a, b) => b - a);
}
const REPEATS = 0.8;
function repeatCheck({ hits, share }: NonNullable<Figures['ostinato']>, bands: Profile['bands'], drill: Drill, part: DrillPart): FeatureCheck {
  const range = jackBars(bands) ?? { from: 0, to: Math.max(2, Math.round(((part.toBeat - part.fromBeat) / 4) * share)) };
  const actual = laneRepeats(drill.data, part.fromBeat + range.from * 4, range.to - range.from).filter((v) => v >= REPEATS).length;
  return { label: '同じリズムを繰り返す鍵の数', target: hits.length, actual, ok: actual === hits.length };
}

/** どれかの鍵が、拍で数えて等間隔に8回以上続いている長さの割合。16分より速い連打は軸に数えない */
export function anchorShare(data: BmsChartData, fromBeat: number, toBeat: number): number {
  const slots = new Uint8Array(Math.ceil((toBeat - fromBeat) * 4));
  for (let lane = 1; lane <= 7; lane++) {
    const at = data.notes.filter((n) => n.l === lane && n.t >= fromBeat - 0.01 && n.t < toBeat - 0.01).map((n) => n.t - fromBeat);
    for (let i = 0; i + 1 < at.length; ) {
      const step = at[i + 1] - at[i];
      let j = i + 1;
      while (j + 1 < at.length && Math.abs(at[j + 1] - at[j] - step) < 0.02) j++;
      if (j - i >= 7 && step >= 0.45 && step <= 1.05) slots.fill(1, Math.round(at[i] * 4), Math.round((at[j] + step) * 4));
      i = j;
    }
  }
  return slots.reduce((s, v) => s + v, 0) / slots.length;
}

/** 速度帯ごとの密度と、縦連の出る速さの上限が守られているか */
export function bandChecks(bands: NonNullable<Profile['bands']>, bpm: number, { data }: Drill, { fromBeat }: DrillPart): FeatureCheck[] {
  let bar = 0;
  return bands.flatMap((b, k) => {
    const [from, to] = [fromBeat + bar * 4, fromBeat + (bar += b.bars) * 4];
    const target = b.onsets * b.sizes.reduce((s, v, i) => s + v * (i + 1), 0) + b.scratch;
    const actual = within(data.notes, from, to).length / (to - from);
    const mix = mixOf(data, from, to);
    const label = b.ratio === undefined ? `BPM${Math.round(bpm * b.to)} まで` : `BPM${Math.round(bpm * b.ratio)}`;
    return [
      { label: `${label}の密度`, target, actual, ok: Math.abs(actual - target) <= Math.max(target * 0.15, b.ratio === undefined ? 0 : 1) },
      ...(b.jack ? [] : [{ label: `${label}の縦連（${k === 0 ? '始まる前' : '上限の先'}）`, target: 0, actual: mix.jack, ok: mix.jack === 0 }]),
    ];
  });
}

/** 前の区間の最後の打鍵から、この区間の最初の打鍵までの拍数。先頭の区間なら 0 */
function blankBefore({ data }: Drill, { fromBeat }: DrillPart): number {
  const before = data.notes.findLast((n) => n.t < fromBeat - 0.01);
  return before ? data.notes.find((n) => n.t >= fromBeat - 0.01)!.t - (before.end ?? before.t) : 0;
}

function climbCheck(climb: number, { data }: Drill, { fromBeat, toBeat }: DrillPart): FeatureCheck {
  const actual = climbShare(stepsOf(within(data.notes, fromBeat, toBeat)).filter((s) => s.mask).map((s) => s.mask));
  return { label: '階段の流れ', target: climb, actual, ok: Math.abs(actual - climb) <= Math.max(0.15, climb * 0.4) };
}

/** 皿の小節ごとのリズムが、決めた周期で繰り返しているか。1周期前の小節と、皿の位置がすべて同じ小節の割合 */
export function cycleShare(data: BmsChartData, fromBeat: number, bars: number, cycle: number): number {
  const rhythm = Array.from({ length: bars }, (_, bar) => within(data.notes, fromBeat + bar * 4, fromBeat + (bar + 1) * 4).filter((n) => n.l === 0).map((n) => Math.round((n.t - fromBeat - bar * 4) * 4)).join());
  return rhythm.slice(cycle).filter((r, i) => r !== '' && r === rhythm[i]).length / Math.max(1, bars - cycle);
}

/** いちばん薄い小節の密度の、平均に対する比 */
export function steadiness(data: BmsChartData, fromBeat: number, toBeat: number): number {
  const counts = Array.from({ length: Math.round((toBeat - fromBeat) / 4) }, (_, i) => within(data.notes, fromBeat + i * 4, fromBeat + (i + 1) * 4).length);
  return Math.min(...counts) / Math.max(1, counts.reduce((s, v) => s + v, 0) / counts.length);
}

/** 区間の終わりに、隣の鍵へ1つずつ、決まった間隔で流れている打鍵の数 */
export function closingRun(data: BmsChartData, toBeat: number, { hits, step }: NonNullable<Figures['closingStairs']>): number {
  const last = within(data.notes, toBeat - Math.ceil(hits * step - 0.01), toBeat).filter((n) => n.l !== 0).sort((a, b) => a.t - b.t);
  return last.length > 0 ? 1 + last.slice(1).filter((n, i) => Math.abs(n.l - last[i].l) === 1 && Math.abs(n.t - last[i].t - step) < 0.02).length : 0;
}

/** 移っていくトリルが、いくつの鍵の組を通るか。2つの鍵が交互に来て、組がそろって1つずつ同じ向きへ動くときだけ数える */
export function trillMoves(data: BmsChartData, fromBeat: number, toBeat: number, { hits, moves, step }: NonNullable<Figures['movingTrill']>): number {
  const all = within(data.notes, fromBeat, toBeat).filter((n) => n.l !== 0);
  let best = 0;
  for (let from = fromBeat; from + hits * moves * step <= toBeat + 0.01; from++) {
    const own = within(all, from, from + hits * moves * step).sort((a, b) => a.t - b.t).map((n) => n.l);
    if (own.length !== hits * moves) continue;
    const pairs = Array.from({ length: own.length / 2 }, (_, i) => [own[i * 2], own[i * 2 + 1]]);
    const jumps = pairs.slice(1).map((p, i) => p[0] - pairs[i][0]).filter((d) => d !== 0);
    const steady = pairs.every(([a, b]) => a !== b && a - b === pairs[0][0] - pairs[0][1]) && jumps.every((d) => d === jumps[0] && Math.abs(d) === 1);
    if (steady) best = Math.max(best, jumps.length + 1);
  }
  return best;
}

/** メモにない要素が、主役のように混ざっていないか */
const STRANGER = { jack: 0.1, trill: 0.45 };
function strangers({ units, figures }: Profile, { data }: Drill, { fromBeat, toBeat }: DrillPart): FeatureCheck[] {
  const mix = mixOf(data, fromBeat, toBeat);
  const jack = (units.jack ?? 0) + (units.microJack ?? 0);
  // 繰り返しのリズムは、合いの手と交互に並びやすい
  const trill = Math.max(units.trill ?? 0, figures?.ostinato ? 0.15 : 0);
  // 32分のトリルでは、同じ鍵が16分ごとに来る
  if (figures?.movingTrill) return [];
  return [
    { label: '16分の縦連の多すぎ', target: jack, actual: mix.jack, ok: mix.jack <= jack + STRANGER.jack },
    { label: 'トリル状の打鍵の多すぎ', target: trill, actual: mix.trill, ok: mix.trill <= trill + STRANGER.trill },
  ];
}

/** 元の譜面にない無理。連数の上限と、いちばん細かい間隔 */
function limitChecks({ closeMax, tight, micro, tempo }: Profile, { data }: Drill, { fromBeat, toBeat }: DrillPart): FeatureCheck[] {
  const own = within(data.notes, fromBeat, toBeat);
  const out: FeatureCheck[] = [];
  if (closeMax !== undefined) {
    const actual = closeRunOf(own);
    out.push({ label: '同じ鍵の16分が続く数（上限）', target: closeMax, actual, ok: actual <= closeMax, strict: true });
  }
  if (tight !== undefined) {
    const gaps = spacingsOf(own);
    // ズレのある区間では、ズレの幅の間隔は細かいリズムに数えない
    const zure = micro.rate > 0 ? 47 : 0;
    // 1か所だけの例外は、元の譜面を数えるときと同じく数えない
    const fine = gaps.filter((g) => g < tight && (g * 60_000) / (tempo.bpm * 48) > zure).length;
    const actual = fine <= 1 ? 0 : fine / gaps.length;
    out.push({ label: '元より細かい間隔の割合', target: 0, actual, ok: actual <= 0.03, strict: true });
  }
  return out;
}

export interface PartReport {
  hard: number;
  features: FeatureCheck[];
  kept: number;
  /** 元の譜面が手元にあるときだけ測れる */
  similarity: Similarity | null;
  check: SimilarityCheck | null;
}

export interface SongPractice {
  drill: Drill;
  seed: number;
  strength: Strength;
  tries: number;
  reports: PartReport[];
  kept: number;
  /** 難所の負荷の、元に対する比。元の負荷を測れない（解説から作った）ときは null */
  difficulty: number | null;
  passed: boolean;
  /** 形の上の問題（重なり・範囲外など） */
  issues: string[];
}

export interface Original { data: BmsChartData; analysis: SongAnalysis }

function inspect(blueprint: Blueprint, targets: readonly Profile[], drill: Drill, original: Original | null, limits: SimilarityLimits): Omit<SongPractice, 'drill' | 'seed' | 'strength' | 'tries'> {
  const whole = original && stepsOf(original.data.notes);
  const reports = drill.parts.map((part): PartReport => {
    const target = targets[part.hard];
    // 譜面全体の「軸」の判定は厚い同時押しの中の軸を数えないので、曲メモから作ったものは別の数え方で見る
    const features = compareFeatures(target, profileOf(drill.data, part.fromBeat, part.toBeat)).filter((f) => !(target.figures?.anchor && f.label === '軸') && !(target.figures?.movingTrill && f.label === '縦連'));
    if (target.figures?.ostinato) features.push(repeatCheck(target.figures.ostinato, part.bands, drill, part));
    if (part.bands) features.push(...bandChecks(part.bands, target.tempo.bpm, drill, part));
    if (target.gaps?.before === 0) {
      const actual = blankBefore(drill, part);
      features.push({ label: '前の空白（拍）', target: 0, actual, ok: actual <= 1 });
    }
    if (target.figures?.anchor) {
      const actual = anchorShare(drill.data, part.fromBeat, part.toBeat);
      features.push({ label: '軸の続く長さ', target: target.figures.anchor, actual, ok: actual >= target.figures.anchor - 0.02 });
    }
    if (target.figures?.climb) features.push(climbCheck(target.figures.climb, drill, part));
    const { scratchCycle, movingTrill, steady, closingStairs } = target.figures ?? {};
    const bars = (part.toBeat - part.fromBeat) / 4;
    if (scratchCycle) {
      const actual = cycleShare(drill.data, part.fromBeat, Math.round(bars * scratchCycle.share), scratchCycle.bars.length);
      features.push({ label: '皿のリズムの周期', target: 1, actual, ok: actual >= 0.9 });
    }
    if (movingTrill) {
      const actual = trillMoves(drill.data, part.fromBeat, part.toBeat, movingTrill);
      features.push({ label: 'トリルが移る回数', target: movingTrill.moves, actual, ok: actual === movingTrill.moves });
    }
    if (closingStairs) {
      const actual = closingRun(drill.data, part.toBeat, closingStairs);
      features.push({ label: '終わりの速い階段', target: closingStairs.hits, actual, ok: actual === closingStairs.hits });
    }
    if (steady) {
      const actual = steadiness(drill.data, part.fromBeat, part.toBeat);
      features.push({ label: 'いちばん薄い小節', target: steady, actual, ok: actual >= steady });
    }
    features.push(...limitChecks(target, drill, part));
    if (blueprint.provenance.obtained !== 'local-file') features.push(...strangers(target, drill, part));
    const section = original?.analysis.sections[part.hard];
    const similarity = original && section && whole ? compareRegions({ data: drill.data, ...part }, { data: original.data, fromBeat: section.fromBeat, toBeat: section.toBeat }, whole) : null;
    return { hard: part.hard, features, kept: features.filter((f) => f.ok).length / features.length, similarity, check: similarity && checkSimilarity(similarity, limits) };
  });
  const kept = reports.reduce((s, r) => s + r.kept, 0) / Math.max(1, reports.length);
  const total = (list: readonly number[]) => list.reduce((s, v) => s + v, 0);
  const known = total(drill.parts.map((p) => blueprint.hard[p.hard].load));
  const difficulty = known === 0 ? null : total(drill.parts.map((p) => loadIn(drill.data, p.fromBeat, p.toBeat))) / Math.max(0.1, known);
  const issues = validateDrill(drill);
  return { reports, kept, difficulty, issues, passed: issues.length === 0 && kept >= KEEP_SHARE && reports.every((r) => r.kept >= KEEP_SHARE - 0.1 && r.features.every((f) => f.ok || !f.strict) && (r.check?.passed ?? true)) };
}

function validateDrill(drill: Drill): string[] {
  if (drill.data.notes.length === 0) return ['ノーツがありません'];
  return validateChart(bmsToChart(drill.data, { kind: 'bms', md5: '0'.repeat(32), title: '', artist: '', level: '' })).filter((i) => i.severity === 'error').map((i) => i.message);
}

/**
 * Blueprint から難所ドリルを作り、形式・特徴・難しさ・似すぎを確かめる。基準に届かなければ Seed を変えて作り直す。
 * original を渡さないと、似すぎの検査はできない。
 */
export function practiceFor(blueprint: Blueprint, strength: Strength, seed: number, original: Original | null = null, weak: readonly Load[] = [], limits = DEFAULT_LIMITS): SongPractice {
  const targets = targetsOf(blueprint, strength, weak);
  let best: SongPractice | null = null;
  const rank = (p: SongPractice) => (p.issues.length === 0 ? 4 : 0) + (p.reports.every((r) => r.check?.passed ?? true) ? 2 : 0) + p.kept;
  for (let tries = 1; tries <= MAX_TRIES; tries++) {
    const own = (seed + (tries - 1) * 15_485_863) >>> 0;
    const drill = makeDrill(blueprint, strength, own, weak);
    const made: SongPractice = { drill, seed: own, strength, tries, ...inspect(blueprint, targets, drill, original, limits) };
    if (made.passed) return made;
    if (!best || rank(made) > rank(best)) best = made;
  }
  return { ...best!, tries: MAX_TRIES };
}

/** ドリルの指紋。確かめたときと同じ物ができるかを見る */
export const drillPrint = (blueprint: Blueprint, strength: Strength, seed: number): string =>
  md5(new TextEncoder().encode(JSON.stringify(makeDrill(blueprint, strength, seed).data.notes.map((n) => [n.t, n.l, n.end ?? 0])))).slice(0, 12);

/** 遊べる譜面にする。元の譜面とは別の鍵を付けるので、自己ベストもランプも混ざらない */
export function practiceChart(blueprint: Blueprint, { drill, seed, strength }: SongPractice, label: string): ChartData {
  const id = md5(new TextEncoder().encode(`song-practice/${SONG_ENGINE_VERSION}/${blueprint.chart.chartId}/${strength}/${seed}`));
  return bmsToChart(drill.data, { kind: 'bms', md5: id, title: `${blueprint.chart.title} の難所ドリル（${label}）`, artist: '特徴から新しく合成した練習譜面', level: '', practiceOf: blueprint.chart.chartId });
}

/** 特徴どうしの遠さ。許す幅を1とした、項目ごとの差の平均。どの曲の特徴に近いかを調べるときに使う */
export const featureDistance = (a: Profile, b: Profile): number =>
  FEATURES.reduce((s, [, value, ratio, least]) => s + Math.min(3, Math.abs(value(a) - value(b)) / Math.max(least, value(a) * ratio)), 0) / FEATURES.length;

export { DRILL_SECONDS };
