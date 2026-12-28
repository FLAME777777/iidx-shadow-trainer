import { bmsToChart } from '../bms/bmsChart';
import type { BmsChartData } from '../bms/bmsChart';
import { md5 } from '../bms/md5';
import { validateChart } from '../chartValidator';
import type { ChartData } from '../types';
import { loadIn } from './analyzeSong';
import type { Load, SongAnalysis } from './analyzeSong';
import { profileOf } from './blueprint';
import type { Blueprint, Profile } from './blueprint';
import { DRILL_SECONDS, makeDrill, targetsOf } from './drill';
import type { Drill } from './drill';
import type { Strength } from './scale';
import { checkSimilarity, compareRegions, DEFAULT_LIMITS } from './similarity';
import type { Similarity, SimilarityCheck, SimilarityLimits } from './similarity';
import { SONG_ENGINE_VERSION, stepsOf } from './steps';

/** 作り直す回数の上限 */
export const MAX_TRIES = 5;
/** 特徴のうち、許容幅に入っていなければならない割合 */
export const KEEP_SHARE = 0.8;

export interface FeatureCheck { label: string; target: number; actual: number; ok: boolean }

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
  /** 難所の負荷の、元に対する比 */
  difficulty: number;
  passed: boolean;
  /** 形の上の問題（重なり・範囲外など） */
  issues: string[];
}

export interface Original { data: BmsChartData; analysis: SongAnalysis }

function inspect(blueprint: Blueprint, targets: readonly Profile[], drill: Drill, original: Original | null, limits: SimilarityLimits): Omit<SongPractice, 'drill' | 'seed' | 'strength' | 'tries'> {
  const whole = original && stepsOf(original.data.notes);
  const reports = drill.parts.map((part): PartReport => {
    const features = compareFeatures(targets[part.hard], profileOf(drill.data, part.fromBeat, part.toBeat));
    const section = original?.analysis.sections[part.hard];
    const similarity = original && section && whole ? compareRegions({ data: drill.data, ...part }, { data: original.data, fromBeat: section.fromBeat, toBeat: section.toBeat }, whole) : null;
    return { hard: part.hard, features, kept: features.filter((f) => f.ok).length / features.length, similarity, check: similarity && checkSimilarity(similarity, limits) };
  });
  const kept = reports.reduce((s, r) => s + r.kept, 0) / Math.max(1, reports.length);
  const total = (list: readonly number[]) => list.reduce((s, v) => s + v, 0);
  const difficulty = total(drill.parts.map((p) => loadIn(drill.data, p.fromBeat, p.toBeat))) / Math.max(0.1, total(drill.parts.map((p) => blueprint.hard[p.hard].load)));
  const issues = validateDrill(drill);
  return { reports, kept, difficulty, issues, passed: issues.length === 0 && kept >= KEEP_SHARE && reports.every((r) => r.kept >= KEEP_SHARE - 0.1 && (r.check?.passed ?? true)) };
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

/** 遊べる譜面にする。元の譜面とは別の鍵を付けるので、自己ベストもランプも混ざらない */
export function practiceChart(blueprint: Blueprint, { drill, seed, strength }: SongPractice, label: string): ChartData {
  const id = md5(new TextEncoder().encode(`song-practice/${SONG_ENGINE_VERSION}/${blueprint.chart.chartId}/${strength}/${seed}`));
  return bmsToChart(drill.data, { kind: 'bms', md5: id, title: `${blueprint.chart.title} の難所ドリル（${label}）`, artist: '特徴から新しく合成した練習譜面', level: '', practiceOf: blueprint.chart.chartId });
}

/** 特徴どうしの遠さ。許す幅を1とした、項目ごとの差の平均。どの曲の特徴に近いかを調べるときに使う */
export const featureDistance = (a: Profile, b: Profile): number =>
  FEATURES.reduce((s, [, value, ratio, least]) => s + Math.min(3, Math.abs(value(a) - value(b)) / Math.max(least, value(a) * ratio)), 0) / FEATURES.length;

export { DRILL_SECONDS };
