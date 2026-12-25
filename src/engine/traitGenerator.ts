import { analyzeChart, speedPointsFromBpm } from './chartTraits';
import type { ChartTraits, TraitTag } from './chartTraits';
import { applyLevelScaling, generateChart } from './generator';
import type { ChartData, DifficultyLevel, GeneratorConfig, MixableMode } from './types';

/**
 * 「鍛えたい傾向」から生成設定を求める。
 * 系統（mode）は内部の部品として使い、できた譜面を測って、狙った傾向が出たものを採用する。
 * 結果はふつうの GeneratorConfig なので、共有コードや保存譜面はこれまでと同じ形で扱える。
 */
interface Recipe {
  presetId: string;
  /** 他の傾向と組み合わせるときに使う系統。生成部品としての値だけを渡す */
  mode: MixableMode;
  patch?: Partial<GeneratorConfig>;
  /** 単独で狙うときの追加候補（上から順に試す） */
  variants?: Partial<GeneratorConfig>[];
}

const RECIPES: Record<TraitTag, Recipe> = {
  randa: { presetId: 'heavy-randa', mode: 'randa' },
  stairs: {
    presetId: 'stairs-24',
    mode: 'stairs',
    variants: [{}, { stairsDivision: 32 }, { stairsDivision: 16 }],
  },
  trill: {
    presetId: 'axis-trill',
    mode: 'axis',
    patch: { axisTrillRate: 0.8 },
    variants: [{}, { mode: 'drill', drillPattern: 'double-trill' }],
  },
  // BPM 214 を超えると8分の間隔が軸の範囲より短くなる
  axis: {
    presetId: 'axis-trill',
    mode: 'axis',
    patch: { axisTrillRate: 0 },
    variants: [{}, { bpm: 200 }],
  },
  delay: { presetId: 'zure-48', mode: 'zure', variants: [{}, { zureRate: 0.4 }] },
  jack: {
    presetId: 'sran-tateren',
    mode: 'sran',
    variants: [{}, { mode: 'drill', drillPattern: 'jack-pattern' }],
  },
  chord: { presetId: 'chord-recognition', mode: 'chord' },
  gachi: {
    presetId: 'gachi-physical',
    mode: 'gachi',
    // ガチ押しは BPM110〜140 の16分。それより速いと乱打の側になる
    variants: [
      { gachiDivision: 16, bpm: 132 },
      { gachiDivision: 16, bpm: 122 },
      { gachiDivision: 16, bpm: 113 },
    ],
  },
  scratch: { presetId: 'scratch-complex', mode: 'scratch' },
  rensara: { presetId: 'scratch-rensara-mix', mode: 'scratch' },
  cn: { presetId: 'cn-hold-tap', mode: 'cn', patch: { cnRate: 0.08 }, variants: [{}, { cnStyle: 'mixed' }] },
  sofran: { presetId: 'soflan-step', mode: 'soflan' },
};

/** 密度を動かす順番。レベル本来の密度を最優先し、出ないときだけ離れていく。 */
const DENSITY_FACTORS = [1, 0.85, 1.2, 0.7, 1.45, 0.55, 0.4, 0.3];
const MAX_TRIAL_MEASURES = 64;

export interface TraitGenerationResult {
  config: GeneratorConfig;
  /** 作れなかった傾向。空なら狙いどおり */
  missing: TraitTag[];
}

export function analyzeGenerated(chart: ChartData, rate = 1): ChartTraits {
  return analyzeChart(chart.notes, speedPointsFromBpm(chart.bpmTimeline), rate);
}

function missingTags(config: GeneratorConfig, targets: readonly TraitTag[]): TraitTag[] {
  const { tags } = analyzeGenerated(generateChart(config));
  return targets.filter((t) => !tags.includes(t));
}

/**
 * base の小節数・Seed・縦連制御などはそのまま使い、傾向に関わる設定だけを決め直す。
 * 同じ base・レベル・傾向なら必ず同じ結果になる。
 */
export function configForTraits(
  base: GeneratorConfig,
  level: DifficultyLevel,
  targets: readonly TraitTag[]
): TraitGenerationResult {
  if (targets.length === 0) return { config: { ...base, level }, missing: [] };
  let best: TraitGenerationResult | null = null;
  const candidates = targets.length === 1 ? singleCandidates : mixedCandidates;
  for (const candidate of candidates(base, level, targets)) {
    // 長い譜面は先頭部分で試し、採用候補だけ全体で確かめる
    const long = !candidate.infinite && candidate.measures > MAX_TRIAL_MEASURES;
    let missing = missingTags(
      long ? { ...candidate, measures: MAX_TRIAL_MEASURES } : candidate,
      targets
    );
    if (missing.length === 0 && long) missing = missingTags(candidate, targets);
    if (missing.length === 0) return { config: candidate, missing };
    if (!best || missing.length < best.missing.length) best = { config: candidate, missing };
  }
  return best!;
}

/** Seed だけを変える。狙いが外れたら設定から決め直す。 */
export function reseedForTraits(
  config: GeneratorConfig,
  targets: readonly TraitTag[],
  seed: number
): TraitGenerationResult {
  const next = { ...config, seed };
  const missing = missingTags(next, targets);
  return missing.length === 0
    ? { config: next, missing }
    : configForTraits(next, config.level, targets);
}

function withDensity(config: GeneratorConfig, factor: number): GeneratorConfig {
  return {
    ...config,
    density: Number(Math.max(4, Math.min(70, config.density * factor)).toFixed(1)),
  };
}

function* singleCandidates(
  base: GeneratorConfig,
  level: DifficultyLevel,
  [target]: readonly TraitTag[]
): Generator<GeneratorConfig> {
  const recipe = RECIPES[target];
  const scaled = { ...applyLevelScaling(base, level, recipe.presetId), ...recipe.patch };
  for (const factor of DENSITY_FACTORS) {
    for (const variant of recipe.variants ?? [{}]) {
      yield withDensity({ ...scaled, ...variant }, factor);
    }
  }
}

function* mixedCandidates(
  base: GeneratorConfig,
  level: DifficultyLevel,
  targets: readonly TraitTag[]
): Generator<GeneratorConfig> {
  // 傾向ごとの細かい設定を順に重ね、最後に mix としてまとめる
  let merged = applyLevelScaling(base, level, 'all-mix');
  for (const t of targets) {
    const { density, bpm, scratchRate, cnRate } = merged;
    merged = applyLevelScaling({ ...merged, mode: RECIPES[t].mode }, level, RECIPES[t].presetId);
    merged = { ...merged, ...RECIPES[t].patch, density, bpm, scratchRate, cnRate };
  }
  const has = (t: TraitTag) => targets.includes(t);
  const mixed: GeneratorConfig = {
    ...merged,
    mode: 'mix',
    mixBlockMeasures: 4,
    mixModes: [...new Set(targets.map((t) => RECIPES[t].mode))],
    axisTrillRate: has('trill') ? (has('axis') ? 0.5 : 0.8) : 0,
    scratchStyle: has('rensara') ? 'rensara' : 'complex',
    scratchRate: has('rensara') ? 0.65 : has('scratch') ? 0.45 : 0.1,
    cnEnabled: has('cn'),
    cnRate: has('cn') ? 0.2 : 0.05,
  };
  for (const factor of DENSITY_FACTORS) {
    yield withDensity(mixed, factor);
    if (has('stairs')) yield withDensity({ ...mixed, stairsDivision: 32 }, factor);
    if (has('gachi')) yield withDensity({ ...mixed, gachiDivision: 16, bpm: 125 }, factor);
  }
}
