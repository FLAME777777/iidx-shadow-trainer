import { TARGET_LAMPS, chartResolver, lampRank, summarizePlays } from '../bms/bmsPlay';
import type { BmsChartInfo, BmsLamp, BmsOption, BmsPlay, TargetLamp } from '../bms/bmsPlay';
import type { BmsRadarValues } from '../bms/bmsRadar';
import type { DifficultyTable } from '../bms/difficultyTable';
import type { ChartAnalysis } from '../bms/playStore';
import type { RivalCard } from '../versus/rivalCard';
import { chartFeatures, levelIndex, predictDifficulty } from './difficulty';
import type { ChartFeatures } from './difficulty';
import type { Domain } from './domains';
import type { TableScale } from './tableScale';
import { clearProbability, fitAbility } from './model';
import type { Ability } from './model';
import { toObservations } from './observations';
import type { Observation, PlayedChart } from './observations';
import { DEFAULT_ABILITY_SETTINGS } from './settings';
import type { AbilitySettings } from './settings';

/** 選曲の候補になる譜面と、今の見込み */
export interface Candidate {
  key: string;
  md5: string;
  sha256: string;
  title: string;
  artist: string;
  owned: boolean;
  features: ChartFeatures;
  best: BmsLamp;
  bestAt: number | null;
  bestBp: number | null;
  bestExScore: number | null;
  playCount: number;
  lastPlayedAt: number | null;
  lastOption: BmsOption | null;
  /** 測った値。譜面を解析していなければない */
  measured?: { radar: Partial<BmsRadarValues>; noteCount: number; analysis: string; bpm?: { min: number; max: number } };
  /** 今遊んだら、そのランプ以上を取れる見込み */
  chance: Record<TargetLamp, number>;
}

export interface Profile {
  domain: Domain;
  now: number;
  ability: Ability;
  /** 傾向を使わずに推定したもの。「総合の地力だけなら」の比較に使う */
  overallOnly: Ability;
  observations: Observation[];
  candidates: Candidate[];
  rivals: RivalCard[];
  /** 読み込んだ表から決めた sl・st の目盛り。表がなければ空 */
  scales: TableScale[];
  /** 特徴は分かるが、記録の一覧に載っていない譜面。推薦には使わず、選曲リストにだけ出す */
  others?: Candidate[];
}

export interface ProfileInput {
  plays: readonly BmsPlay[];
  charts: readonly BmsChartInfo[];
  analyses: readonly ChartAnalysis[];
  tables: readonly DifficultyTable[];
  rivals?: readonly RivalCard[];
  now: number;
  settings?: AbilitySettings;
}

export const chanceOf = (ability: Ability, features: ChartFeatures, chart: string): Record<TargetLamp, number> =>
  Object.fromEntries(TARGET_LAMPS.map((l) => [l, clearProbability(ability, l, features, { chart })])) as Record<TargetLamp, number>;

export function buildProfile({ plays, charts, analyses, tables, rivals = [], now, settings = DEFAULT_ABILITY_SETTINGS }: ProfileInput): Profile {
  const { index: levels, scales } = levelIndex(tables, new Map(analyses.map((a) => [a.md5, predictDifficulty(a.radar)])));
  const byMd5 = new Map(analyses.map((a) => [a.md5, a]));
  const histories = summarizePlays(plays, chartResolver(charts));

  type Info = Pick<Candidate, 'md5' | 'sha256' | 'title' | 'artist' | 'owned'>;
  const infos = new Map<string, Info>();
  for (const c of charts) infos.set(c.md5, { ...c, owned: true });
  const keyBySha = new Map(charts.filter((c) => c.sha256).map((c) => [c.sha256, c.md5]));
  for (const t of tables) {
    for (const e of t.entries) {
      const key = e.md5 || (keyBySha.get(e.sha256) ?? e.sha256);
      if (key && !infos.has(key)) infos.set(key, { md5: e.md5, sha256: e.sha256, title: e.title, artist: e.artist, owned: false });
    }
  }
  const featuresOf = (key: string): ChartFeatures =>
    chartFeatures(levels.get(key) ?? levels.get(infos.get(key)?.sha256 ?? '') ?? null, byMd5.get(key)?.radar ?? null);

  const played: PlayedChart[] = [...histories.values()].map((h) => ({
    key: h.key,
    features: featuresOf(h.key),
    plays: h.plays,
    noteCount: byMd5.get(h.key)?.noteCount,
  }));
  // 難しさがまったく分からない譜面の結果は、推定に使わない
  const observations = toObservations(played.filter((c) => c.features.traits || c.features.levelLabel), settings);
  const ability = fitAbility(observations, { now, settings });
  const overallOnly = fitAbility(observations, { now, settings, useTraits: false });

  const candidates: Candidate[] = [];
  for (const [key, info] of infos) {
    const features = featuresOf(key);
    if (!features.traits && !features.levelLabel) continue;
    const h = histories.get(key);
    const analysis = byMd5.get(key);
    candidates.push({
      ...info,
      key,
      features,
      best: h?.best.lamp ?? 'NO PLAY',
      bestAt: h?.best.achievedAt ?? null,
      bestBp: h?.bestBp ?? null,
      bestExScore: h?.bestExScore ?? null,
      playCount: h?.playCount ?? 0,
      lastPlayedAt: h?.lastPlayedAt ?? null,
      lastOption: h?.lastOption ?? null,
      ...(analysis ? { measured: { radar: analysis.radar, noteCount: analysis.noteCount, analysis: `${key}@${analysis.version}`, bpm: { min: analysis.speed.minBpm, max: analysis.speed.maxBpm } } } : {}),
      chance: chanceOf(ability, features, key),
    });
  }
  return { domain: 'bms', now, ability, overallOnly, observations, candidates, rivals: [...rivals], scales };
}

/** まだ取っていないランプ */
export const openLamps = (c: Pick<Candidate, 'best'>): TargetLamp[] => TARGET_LAMPS.filter((l) => lampRank(l) > lampRank(c.best));
