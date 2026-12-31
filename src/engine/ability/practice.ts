import type { BmsRadarAxis } from '../bms/bmsRadar';
import type { TargetLamp } from '../bms/bmsPlay';
import type { TraitTag } from '../chartTraits';
import { generateChart } from '../generator';
import { randomSeed } from '../prng';
import { DEFAULT_GENERATOR_CONFIG } from '../share';
import { configForTraits } from '../traitGenerator';
import type { CountermeasureLaunchSpec, DifficultyLevel, SelectGauge, GeneratorConfig } from '../types';
import { openLamps } from './candidates';
import type { Candidate, Profile } from './candidates';
import type { ChartFeatures } from './difficulty';
import { RULERS } from './domains';
import { CONFIDENT, TARGET_RANGE } from './folders';
import { clearProbability, traitConfidence } from './model';

/** BMS の軸ごとに、生成で狙う傾向。物量と瞬間密度は、乱打の長さと速さで鍛える */
const AXIS_TAGS: Record<BmsRadarAxis, TraitTag> = {
  NOTES: 'randa', PEAK: 'randa', CHORD: 'chord', gachi: 'gachi', jack: 'jack', axis: 'axis', delay: 'delay',
  SCRATCH: 'scratch', SOFRAN: 'sofran', CHARGE: 'cn',
};
const AXIS_BASE: Partial<Record<BmsRadarAxis, Partial<GeneratorConfig>>> = {
  NOTES: { measures: 96 },
  CHARGE: { cnRange: 'bms' },
};
const MEASURES = 48;

export type PracticeStage = 'warmup' | 'main';
/** その練習譜面を、本人が今どれだけ取れる見込みにするか */
export const PRACTICE_GOALS: Record<PracticeStage, number> = { warmup: 0.85, main: 0.65 };
const STAGE_LABELS: Record<PracticeStage, string> = { warmup: '慣らし', main: '本番' };

export interface Practice {
  spec: CountermeasureLaunchSpec;
  stage: PracticeStage;
  level: DifficultyLevel;
  /** できた譜面を同じ能力推定にかけた結果 */
  chance: number;
  lamp: TargetLamp;
  /** アプリのゲージごとの見込み。遊んだあとの答え合わせに使う */
  chances: Record<SelectGauge, number>;
  /** 狙った傾向が出なかった */
  missed: boolean;
}

/** EASY ゲージは遊ぶ前に選べないので、EASY の見込みで選ぶと、遊ぶときは表示より難しくなる */
const LAMPS_TO_AIM: readonly TargetLamp[] = ['CLEAR', 'HARD'];

/** 練習で狙うのにふつうのランプのうち、いちばん確かに分かっているもので測る */
function surestLamp({ ability, domain }: Profile): TargetLamp {
  // ☆12 までしかない IIDX では、HARD の地力が譜面の範囲を超えて、測れなくなることがある
  const lamps: readonly TargetLamp[] = domain === 'iidx' ? [...LAMPS_TO_AIM, 'EX-HARD'] : LAMPS_TO_AIM;
  return lamps.reduce((a, b) => (ability.lamps[b].overall.sd < ability.lamps[a].overall.sd ? b : a));
}

/**
 * 苦手な傾向の練習譜面を作る。レベルは決め打ちせず、作った譜面を解析して本人の見込みを求め、
 * 目標にいちばん近いレベルを選ぶ。難しくなるほど見込みは下がるので、二分探索で足りる。
 */
export function makePractice(profile: Profile, axis: BmsRadarAxis, stage: PracticeStage, seed = randomSeed()): Practice {
  const tag = AXIS_TAGS[axis];
  const lamp = surestLamp(profile);
  const base: GeneratorConfig = { ...DEFAULT_GENERATOR_CONFIG, measures: MEASURES, seed, ...AXIS_BASE[axis] };
  if (profile.domain === 'iidx') delete base.cnRange;
  const ruler = RULERS[profile.domain];
  const chanceFor = (l: TargetLamp, features: ChartFeatures) => clearProbability(profile.ability, l, features);
  const attempt = (level: number): Practice & { difficulty: number } => {
    const { config, missing } = configForTraits(base, level as DifficultyLevel, [tag]);
    const chart = generateChart(config);
    const features = ruler.measure(chart);
    return {
      stage, lamp, level: level as DifficultyLevel, missed: missing.length > 0,
      chance: chanceFor(lamp, features),
      chances: { normal: chanceFor('CLEAR', features), hard: chanceFor('HARD', features), 'ex-hard': chanceFor('EX-HARD', features) },
      difficulty: features.difficulty,
      spec: { title: '', reason: '', config, placement: 'regular', playbackRate: 1, targetTags: [tag] },
    };
  };
  const goal = PRACTICE_GOALS[stage];
  let [low, high] = [1, 16];
  let best = attempt(8);
  const gap = (p: Practice) => Math.abs(p.chance - goal);
  const consider = (p: Practice & { difficulty: number }) => {
    // 狙った傾向が出たものを優先し、その中で目標に近いものを選ぶ
    if (p.missed === best.missed ? gap(p) < gap(best) : !p.missed) best = p;
    if (p.chance > goal) low = p.level + 1;
    else high = p.level - 1;
  };
  if (best.chance > goal) low = 9;
  else high = 7;
  while (low <= high) consider(attempt(Math.floor((low + high) / 2)));

  const label = ruler.axisLabels[axis];
  const { difficulty, ...practice } = best;
  practice.spec.title = `${label}の練習・${STAGE_LABELS[stage]}（Lv.${best.level}）`;
  practice.spec.reason = `${label}を狙って生成。あなたが ${lamp} を取れる見込みは ${Math.round(best.chance * 100)}%（${ruler.label(difficulty)} 相当）です。${best.level === 16 && best.chance > goal + 0.1 ? 'これが、いちばん難しいレベルです。' : ''}`;
  return practice;
}

export interface WeakPoint {
  axis: BmsRadarAxis;
  /** 段数。必ず負 */
  steps: number;
  /** 練習したあとに、もう一度挑む譜面 */
  retry: { chart: Candidate; lamp: TargetLamp; chance: number }[];
}

const RETRY_COUNT = 5;
const RETRY_MIN = 0.3;

/** 苦手だと言い切れる傾向を、苦手な順に出す。誤差の範囲に 0 が入るものと、推定中のものは入れない */
export function weakPoints(profile: Profile): WeakPoint[] {
  const { ability, candidates } = profile;
  return (Object.keys(AXIS_TAGS) as BmsRadarAxis[])
    .map((axis) => ({ axis, ...ability.common.traits[axis] }))
    .filter((t) => t.value + 1.96 * t.sd < 0 && traitConfidence(ability, t.axis) >= CONFIDENT)
    .sort((a, b) => a.value - b.value)
    .map(({ axis, value }) => ({
      axis,
      steps: RULERS[profile.domain].steps(value, ability.lamps[surestLamp(profile)].overall.value),
      // その傾向が濃く、前に挑んだことがあり、あと少しで更新できる譜面
      retry: candidates
        .filter((c) => c.owned && c.playCount > 0 && (c.features.traits?.[axis] ?? 0) >= 1)
        .flatMap((chart) => {
          const lamp = openLamps(chart)[0];
          const chance = lamp ? chart.chance[lamp] : 0;
          return lamp && lamp !== 'FULL COMBO' && chance >= RETRY_MIN && chance <= TARGET_RANGE.max ? [{ chart, lamp, chance }] : [];
        })
        .sort((a, b) => (b.chart.lastPlayedAt ?? 0) - (a.chart.lastPlayedAt ?? 0))
        .slice(0, RETRY_COUNT),
    }));
}
