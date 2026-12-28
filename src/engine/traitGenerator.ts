import { isBmsCn } from './cnBms';
import { SLOPE_GAP_MS, TRAIT_LABELS, analyzeChart, radarAmount, speedPointsFromBpm } from './chartTraits';
import type { ChartTraits, TraitTag } from './chartTraits';
import { applyLevelScaling, generateChart, isEndurance } from './generator';
import { laneDensityScale, usedKeys } from './keyLanes';
import { DENSITY_RANGE } from './limits';
import { atLevel, modeDensity } from './levels';
import { radarExcess } from './radarLimits';
import type { RadarExcess } from './radarLimits';
import { rensaraPace } from './rensaraPhrase';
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
    variants: [{}, { stairsDivision: 16 }],
  },
  trill: {
    presetId: 'axis-trill',
    mode: 'axis',
    patch: { axisTrillRate: 0.8 },
    variants: [{}, { axisTrillRate: 1 }, { mode: 'drill', drillPattern: 'double-trill' }],
  },
  // BPM 214 を超えると8分の間隔が軸の範囲より短くなる
  axis: {
    presetId: 'axis-trill',
    mode: 'axis',
    patch: { axisTrillRate: 0 },
    variants: [{}, { bpm: 200 }],
  },
  // 短い譜面では、固めたズレの所が足りずタグに届かないことがある
  delay: {
    presetId: 'zure-48',
    mode: 'zure',
    variants: [{}, { zureRate: 0.08 }, { zureRate: 0.1 }, { zureRate: 0.13 }, { zureRate: 0.2 }],
  },
  jack: {
    presetId: 'sran-tateren',
    mode: 'sran',
    // 系統のプリセットは CN を混ぜるが、縦連だけを狙うと CHARGE が実譜面の上限を超える
    patch: { cnEnabled: false },
    variants: [{}, { mode: 'drill', drillPattern: 'jack-pattern' }],
  },
  chord: { presetId: 'chord-recognition', mode: 'chord' },
  gachi: {
    presetId: 'gachi-16th-st',
    mode: 'gachi',
    // 実譜面のガチ押しに、16分の縦連はほとんど含まれない
    patch: { gachiSran: false },
    // ガチ押しは BPM110〜140 の16分。それより速いと乱打の側になる
    variants: [
      {},
      { gachiDivision: 16, bpm: 122 },
      { gachiDivision: 16, bpm: 113 },
    ],
  },
  scratch: { presetId: 'scratch-complex', mode: 'scratch' },
  rensara: { presetId: 'scratch-rensara-mix', mode: 'scratch' },
  cn: { presetId: 'cn-hold-tap', mode: 'cn', patch: { cnRate: 0.08 }, variants: [{}, { cnStyle: 'mixed' }] },
  sofran: { presetId: 'soflan-step', mode: 'soflan' },
};

const JACK_BPM = 136;
/** ほかの傾向と組み合わせたときに、CN 以外の小節へ混ぜる CN の割合 */
const MIXED_CN_RATE = [0, 0.03] as const;

/** 密度を動かす順番。レベル本来の密度を最優先し、出ないときだけ離れていく。 */
const DENSITY_FACTORS = [1, 0.85, 1.2, 0.7, 1.45, 0.55, 0.4, 0.3];
const MAX_TRIAL_MEASURES = 64;

export interface TraitGenerationResult {
  config: GeneratorConfig;
  /** 作れなかった傾向。空なら狙いどおり */
  missing: TraitTag[];
  /** レベルと傾向の想定を超えたレーダーの指標。空なら想定内 */
  excess: RadarExcess[];
  /** 傾向が出るまでに試した設定の数 */
  tried?: number;
  /** 想定を超えて作り直した回数。0回なら付かない */
  fits?: number;
}

export function analyzeGenerated(chart: ChartData, rate = 1): ChartTraits {
  return analyzeChart(chart.notes, speedPointsFromBpm(chart.bpmTimeline), rate);
}

/**
 * 狙いのうち、譜面に出ていない傾向。wantSlope なら、階段は坂になって初めて出たとみなす。
 * 縦連を狙うときは、点在するだけの微縦連では足りない。
 */
export function missingTraits(
  { tags, slope, microJack }: Pick<ChartTraits, 'tags' | 'slope' | 'microJack'>,
  targets: readonly TraitTag[],
  wantSlope: boolean
): TraitTag[] {
  return targets.filter(
    (t) => !tags.includes(t) || (t === 'stairs' && wantSlope && !slope) || (t === 'jack' && microJack)
  );
}

const NEEDS_TWO_KEYS: ReadonlySet<TraitTag> = new Set(['randa', 'trill', 'axis', 'delay', 'gachi']);

/** 使う鍵盤の選び方だけで、作れないと決まる傾向の理由。作れる余地があれば null */
export function laneLimitReason(tag: TraitTag, config: Pick<GeneratorConfig, 'keyLanes'>): string | null {
  const keys = usedKeys(config);
  if (tag === 'stairs') {
    // 隣か1つ飛ばしで、同じ方向に4鍵つながること
    let run = 1;
    let longest = 1;
    for (let i = 1; i < keys.length; i++) {
      run = keys[i] - keys[i - 1] <= 2 ? run + 1 : 1;
      longest = Math.max(longest, run);
    }
    return longest < 4 ? '階段には、隣か1つ飛ばしでつながる4鍵以上が必要です' : null;
  }
  if (tag === 'chord' && (keys[0] > 3 || keys[keys.length - 1] < 5)) {
    return '同時押しには、左側（1〜3）と右側（5〜7）の両方の鍵盤が必要です';
  }
  if (NEEDS_TWO_KEYS.has(tag) && keys.length < 2) {
    return `${TRAIT_LABELS[tag]}には、2鍵以上が必要です`;
  }
  return null;
}

/** 階段が坂の間隔に収まる、分割と BPM の組。今の BPM で足りるならそのまま使う */
const slopeStairs = (bpm: number) =>
  ([32, 24] as const).map((stairsDivision) => ({
    stairsDivision,
    stairsRandomize: false,
    bpm: Math.max(bpm, Math.ceil(240_000 / stairsDivision / SLOPE_GAP_MS)),
  }));

/** 1打あたりの鍵数。これより厚いと、1鍵ずつの坂が崩れる */
const SLOPE_KEYS_PER_STEP = 1.1;

/**
 * 坂だけを狙うときの候補。階段は1打1鍵で埋まるので、レベル本来の密度に見合う速さを選ぶ。
 * 最も遅い坂でも密度を超えるレベルでは、乱打の合間に坂を挟む。
 */
function slopeVariants(config: GeneratorConfig): Partial<GeneratorConfig>[] {
  const { bpm, density } = config;
  // 設定の密度は7鍵ぶん。鍵盤を絞ると、実際に流れる量は scale 倍になる
  const scale = laneDensityScale(config);
  const pure = slopeStairs(bpm).map((v) => {
    const stepsPerSecond = (v.bpm * v.stairsDivision) / 240;
    return { stepsPerSecond, config: { ...v, density: Math.min(density, (stepsPerSecond * SLOPE_KEYS_PER_STEP) / scale) } };
  });
  const fitting = pure.filter((v) => v.stepsPerSecond <= density * scale).map((v) => v.config);
  const mixed: Partial<GeneratorConfig> = {
    ...slopeStairs(bpm)[1],
    // 坂の小節は打鍵の速さで濃くなるので、低いレベルほど全体の目標を下げる
    density: density * atLevel([0.75, 1], config.level),
    mode: 'mix',
    mixModes: ['stairs', 'randa'],
    mixBlockMeasures: 4,
  };
  return [...fitting, mixed];
}

/**
 * base の小節数・Seed・縦連制御などはそのまま使い、傾向に関わる設定だけを決め直す。
 * 同じ base・レベル・傾向なら必ず同じ結果になる。
 */
export function configForTraits(
  base: GeneratorConfig,
  level: DifficultyLevel,
  targets: readonly TraitTag[],
  wantSlope = false
): TraitGenerationResult {
  const check = (config: GeneratorConfig) => checkTraits(config, targets, wantSlope);
  if (base.rensaraStyles && !targets.includes('rensara')) {
    base = { ...base };
    delete base.rensaraStyles;
  }
  if (targets.length === 0) return { config: { ...base, level }, missing: [], excess: [] };
  let best: TraitGenerationResult | null = null;
  let tried = 0;
  const candidates = targets.length === 1 ? singleCandidates : mixedCandidates;
  for (const candidate of candidates(base, level, targets, wantSlope)) {
    // 長い譜面は先頭部分で試し、採用候補だけ全体で確かめる
    const long = !candidate.infinite && candidate.measures > MAX_TRIAL_MEASURES;
    let result = check(long ? { ...candidate, measures: MAX_TRIAL_MEASURES } : candidate);
    if (result.missing.length === 0 && long) result = check(candidate);
    tried++;
    if (result.missing.length === 0) return fitToLimits({ ...result, config: candidate, tried }, check);
    if (!best || result.missing.length < best.missing.length) best = { ...result, config: candidate };
  }
  return { ...best!, tried };
}

function checkTraits(
  config: GeneratorConfig,
  targets: readonly TraitTag[],
  wantSlope: boolean
): TraitGenerationResult {
  const traits = analyzeGenerated(generateChart(config));
  return {
    config,
    missing: missingTraits(traits, targets, wantSlope),
    excess: isBmsCn(config) ? [] : radarExcess(traits.radar, targets, config.level),
  };
}

const MAX_FITS = 5;
/** 目標より少しだけ下をねらう。量と設定値は、きれいには比例しない */
const FIT_MARGIN = 0.97;

/**
 * 想定を超えた指標だけ、その量を決めている設定を下げて作り直す。
 * 傾向が消えるか、直しきれないときは、元の設定のまま返す（画面で知らせる）。
 */
function fitToLimits(
  first: TraitGenerationResult,
  check: (config: GeneratorConfig) => TraitGenerationResult
): TraitGenerationResult {
  let result = first;
  let fits = 0;
  const { tried } = first;
  while (fits < MAX_FITS && result.excess.length > 0) {
    fits++;
    const config = { ...result.config };
    const ratioOf = (axes: readonly string[]) =>
      Math.min(
        1,
        ...result.excess
          .filter((e) => axes.includes(e.axis))
          .map((e) => (FIT_MARGIN * radarAmount(e.axis, e.limit)) / radarAmount(e.axis, e.value))
      );
    config.density = withDensity(config, ratioOf(['NOTES', 'PEAK', 'CHORD'])).density;
    const scratch = ratioOf(['SCRATCH']);
    if (config.mode === 'scratch' || config.mode === 'mix') {
      // 皿の系統は、皿の量を割合ではなくレベルから決めている
      if (scratch < 1) config.scratchEase = Number(Math.max(0.3, (config.scratchEase ?? 1) * scratch).toFixed(2));
    }
    config.scratchRate = Number((config.scratchRate * scratch).toFixed(2));
    config.cnRate = Number((config.cnRate * ratioOf(['CHARGE'])).toFixed(2));
    result = check(config);
    if (result.missing.length > 0) return { ...first, fits };
  }
  return { ...(result.excess.length === 0 ? result : first), ...(tried === undefined ? {} : { tried }), ...(fits > 0 ? { fits } : {}) };
}

/** Seed だけを変える。狙いが外れたら設定から決め直す。 */
export function reseedForTraits(
  config: GeneratorConfig,
  targets: readonly TraitTag[],
  seed: number,
  wantSlope = false
): TraitGenerationResult {
  const next = { ...config, seed };
  const check = (c: GeneratorConfig) => checkTraits(c, targets, wantSlope);
  const result = check(next);
  if (result.missing.length > 0) return configForTraits(next, config.level, targets, wantSlope);
  // 利用者が自分で濃くした設定は直さない。Seed の偶然で超えたときだけ直す
  return result.excess.length > 0 && check(config).excess.length === 0
    ? fitToLimits(result, check)
    : result;
}

function withDensity(config: GeneratorConfig, factor: number): GeneratorConfig {
  return {
    ...config,
    density: Number(Math.max(DENSITY_RANGE.min, Math.min(DENSITY_RANGE.max, config.density * factor)).toFixed(1)),
  };
}

function* singleCandidates(
  base: GeneratorConfig,
  level: DifficultyLevel,
  [target]: readonly TraitTag[],
  wantSlope: boolean
): Generator<GeneratorConfig> {
  const recipe = RECIPES[target];
  const scaled = { ...applyLevelScaling(base, level, recipe.presetId), ...recipe.patch };
  const variants =
    target === 'stairs' && wantSlope ? slopeVariants(scaled) : (recipe.variants ?? [{}]);
  // 反復ドリルは密度も繰り返しも桁違いに濃いので、ふつうの生成で少し密度を変えても出ないときだけ使う
  const isDrill = (variant: Partial<GeneratorConfig>) => variant.mode === 'drill';
  const mild = variants.filter((v) => !isDrill(v));
  const drills = variants.filter(isDrill);
  if (drills.length > 0) {
    for (const factor of DENSITY_FACTORS.slice(0, 3)) {
      for (const variant of mild) yield withDensity({ ...scaled, ...variant }, factor);
    }
  }
  for (const factor of DENSITY_FACTORS) {
    for (const variant of variants) {
      yield withDensity({ ...scaled, ...variant }, factor);
    }
  }
}

function* mixedCandidates(
  base: GeneratorConfig,
  level: DifficultyLevel,
  targets: readonly TraitTag[],
  wantSlope: boolean
): Generator<GeneratorConfig> {
  // 傾向ごとの細かい設定を順に重ね、最後に mix としてまとめる
  let merged = applyLevelScaling(base, level, 'all-mix');
  for (const t of targets) {
    const { density, bpm, scratchRate, cnRate } = merged;
    merged = applyLevelScaling({ ...merged, mode: RECIPES[t].mode }, level, RECIPES[t].presetId);
    merged = { ...merged, ...RECIPES[t].patch, density, bpm, scratchRate, cnRate };
  }
  const has = (t: TraitTag) => targets.includes(t);
  const modesOf = (tags: readonly TraitTag[]) => [...new Set(tags.map((t) => RECIPES[t].mode))];
  const keyModes = modesOf(targets.filter((t) => t !== 'rensara' && t !== 'scratch'));
  const mixed: GeneratorConfig = {
    ...merged,
    mode: 'mix',
    mixBlockMeasures: 4,
    mixModes: modesOf(targets),
    axisTrillRate: has('trill') ? (has('axis') ? 0.5 : 0.8) : 0,
    scratchStyle: has('rensara') ? 'rensara' : 'complex',
    scratchRate: has('scratch') ? 0.45 : 0.1,
    cnEnabled: has('cn'),
    // ほかの系統の小節には、押さえながら叩く量を抑える仕組みがないので、少しだけ混ぜる
    cnRate: has('cn') ? Number(atLevel(MIXED_CN_RATE, level).toFixed(3)) : 0.05,
  };
  // 皿は鍵盤に重ね、鍵盤どうしは2小節ずつ分け合う。それで傾向が出ないときは4小節ごとに切り替える
  const layered: GeneratorConfig | null =
    keyModes.length === 0
      ? null
      : {
          ...mixed,
          mixModes: keyModes,
          mixBlockMeasures: keyModes.includes('soflan') ? 4 : 2,
          ...(has('scratch') ? { scratchRate: Number(atLevel([0.3, 0.5], level).toFixed(2)) } : {}),
          ...(has('rensara')
            ? {
                rensaraOverlay: has('scratch') ? ('alternate' as const) : ('all' as const),
                bpm: Math.round(Math.min(mixed.bpm, rensaraPace(base, level).bpm + 10)),
              }
            : {}),
        };
  let shapes = layered ? [layered, mixed] : [mixed];
  if (shapes.every(isEndurance)) {
    // 密度を下げる前に、ズレの割合を上げて傾向を出す
    const density = modeDensity('randa', level);
    shapes = shapes.flatMap((shape) =>
      [1, 1.5, 2].map((k) => ({ ...shape, density, zureRate: Number((shape.zureRate * k).toFixed(3)) }))
    );
  }
  for (const factor of DENSITY_FACTORS) {
    for (const shape of shapes) {
      if (has('stairs') && wantSlope) {
        for (const variant of slopeStairs(shape.bpm)) yield withDensity({ ...shape, ...variant }, factor);
        continue;
      }
      yield withDensity(shape, factor);
      // 縦連は、16分が同じ鍵盤で押せる速さでないと出ない
      if (has('jack')) yield withDensity({ ...shape, bpm: JACK_BPM }, factor);
      if (has('stairs')) yield withDensity({ ...shape, stairsDivision: 24 }, factor);
      if (has('gachi')) yield withDensity({ ...shape, gachiDivision: 16, bpm: 125 }, factor);
    }
  }
}
