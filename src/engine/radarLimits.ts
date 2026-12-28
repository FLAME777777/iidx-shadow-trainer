import { RADAR_AXES } from './chartTraits';
import type { RadarAxis, RadarValues, TraitTag } from './chartTraits';
import { atLevel, modeBandSpan } from './levels';
import type { ChartMode, DifficultyLevel, GeneratorConfig } from './types';

/**
 * レベル・傾向ごとの、ノーツレーダーの想定範囲。できた譜面を測ったあとの確認に使う。
 * 実譜面（SP 全体の公式値）を ☆・地力の帯ごとに集計した値で、決め方は docs/radar-limits.md。
 * IIDX の範囲だけの決まり。BMS は上限を超えること自体に意味があるので、BMS には使わない。
 */
type BandTable = Record<RadarAxis, readonly number[]>;

/** 表の先頭の帯（levels.ts の番号。-4 = ☆5、9 = ☆12 S+） */
const FIRST_BAND = -4;

/** ふつうの譜面の上端（帯の上位5%） */
const ORDINARY: BandTable = {
  NOTES: [50, 59, 69, 78, 91, 108, 125, 129, 133, 151, 157, 168, 182, 195],
  PEAK: [53, 60, 71, 79, 89, 104, 116, 124, 133, 138, 146, 170, 182, 222],
  SCRATCH: [47, 67, 67, 69, 83, 104, 104, 128, 154, 154, 154, 166, 185, 200],
  SOFRAN: [31, 31, 38, 41, 41, 64, 64, 64, 152, 153, 153, 153, 153, 179],
  CHARGE: [16, 27, 38, 40, 63, 94, 133, 145, 145, 145, 152, 174, 187, 187],
  CHORD: [25, 35, 52, 69, 90, 111, 126, 128, 134, 159, 159, 177, 194, 196],
};

/** 密度の上端（帯の上位1%）。200以上は、譜面を測った実際の高さに置き換えてある */
const DENSE: Pick<BandTable, 'NOTES' | 'PEAK'> = {
  NOTES: [54, 67, 73, 84, 95, 114, 131, 136, 142, 157, 161, 176, 191, 207],
  PEAK: [59, 67, 84, 91, 99, 116, 122, 136, 141, 165, 171, 187, 191, 222],
};

/** その傾向に特化した譜面の上端（帯の最大） */
const SPECIAL: Omit<BandTable, 'NOTES' | 'PEAK'> = {
  SCRATCH: [107, 142, 162, 162, 162, 182, 182, 183, 183, 183, 183, 183, 218, 218],
  SOFRAN: [178, 178, 178, 198, 198, 217, 217, 217, 217, 217, 217, 217, 217, 217],
  CHARGE: [53, 73, 107, 125, 158, 177, 177, 198, 198, 198, 198, 229, 229, 229],
  CHORD: [55, 62, 77, 111, 117, 129, 141, 163, 163, 184, 215, 215, 215, 215],
};

/** ふつうの譜面の下端（NOTES、帯の下位5%）。1つ下の帯の値と比べるので、☆4 から始まる */
const THIN_NOTES = [26, 33, 40, 48, 58, 67, 77, 91, 91, 91, 101, 120, 123, 128, 128];

/** 傾向ごとに、高くて当然の指標。皿の傾向は BSS も増えるので CHARGE を、乱打は上位で同時押しも厚くなるので CHORD を含む */
const OWN_AXES: Partial<Record<TraitTag, readonly (keyof typeof SPECIAL)[]>> = {
  randa: ['CHORD'],
  chord: ['CHORD'],
  gachi: ['CHORD'],
  scratch: ['SCRATCH', 'CHARGE'],
  rensara: ['SCRATCH', 'CHARGE'],
  cn: ['CHARGE'],
  sofran: ['SOFRAN'],
};

const TRAIT_MODE: Record<TraitTag, ChartMode> = {
  randa: 'randa', stairs: 'stairs', trill: 'axis', axis: 'axis', delay: 'zure', jack: 'sran',
  chord: 'chord', gachi: 'gachi', scratch: 'scratch', rensara: 'scratch', cn: 'cn', sofran: 'soflan',
};

/** 帯と帯の間は直線で結ぶ */
function atBand(values: readonly number[], band: number): number {
  const x = Math.max(0, Math.min(values.length - 1, band - FIRST_BAND));
  const i = Math.floor(x);
  const next = values[Math.min(values.length - 1, i + 1)];
  return values[i] + (next - values[i]) * (x - i);
}

function traitLimits(tag: TraitTag, level: DifficultyLevel): RadarValues {
  const band = atLevel(modeBandSpan(TRAIT_MODE[tag]), level);
  const own = OWN_AXES[tag] ?? [];
  const limit = (axis: RadarAxis): number => {
    // 練習用に濃くしてあるので、密度と得意な指標は1つ上の帯まで認める
    if (axis === 'NOTES' || axis === 'PEAK') return atBand(DENSE[axis], band + 1);
    return own.includes(axis) ? atBand(SPECIAL[axis], band + 1) : atBand(ORDINARY[axis], band);
  };
  return Object.fromEntries(RADAR_AXES.map((axis) => [axis, Math.round(limit(axis))])) as RadarValues;
}

/** 組み合わせたときは、指標ごとに最も高い上限を使う */
export function radarLimits(targets: readonly TraitTag[], level: DifficultyLevel): RadarValues {
  const all = targets.map((t) => traitLimits(t, level));
  return Object.fromEntries(
    RADAR_AXES.map((axis) => [axis, Math.max(...all.map((l) => l[axis]))])
  ) as RadarValues;
}

const MODE_TRAITS: Record<Exclude<ChartMode, 'mix'>, readonly TraitTag[]> = {
  randa: ['randa'], stairs: ['stairs'], axis: ['axis'], zure: ['delay'], sran: ['jack'],
  chord: ['chord'], gachi: ['gachi'], scratch: ['scratch'], cn: ['cn'], soflan: ['sofran'],
  drill: ['randa', 'chord'],
};

/** 傾向を選ばずに系統や設定から作った譜面が、何を狙ったものとみなすか */
export function traitsOfConfig(
  config: Pick<GeneratorConfig, 'mode' | 'mixModes' | 'cnEnabled'>
): TraitTag[] {
  const modes = config.mode === 'mix' ? config.mixModes : [config.mode];
  const tags = modes.flatMap((m) => MODE_TRAITS[m]);
  if (config.cnEnabled) tags.push('cn');
  return [...new Set(tags)];
}

export interface RadarExcess {
  axis: RadarAxis;
  value: number;
  limit: number;
}

/** CN は、押さえている間に叩く量を抑える設計なので、ふつうの譜面より薄くてよい */
const CN_THIN = 0.85;

/** NOTES の下限。これより薄いと、選んだレベルの練習にならない */
export const notesFloor = (targets: readonly TraitTag[], level: DifficultyLevel): number =>
  Math.round(
    Math.min(
      ...targets.map(
        (t) => atBand(THIN_NOTES, atLevel(modeBandSpan(TRAIT_MODE[t]), level)) * (t === 'cn' ? CN_THIN : 1)
      )
    )
  );

/** 上限を超えた指標。空なら、レベルと傾向の想定内 */
export function radarExcess(
  radar: RadarValues,
  targets: readonly TraitTag[],
  level: DifficultyLevel
): RadarExcess[] {
  if (targets.length === 0) return [];
  const limits = radarLimits(targets, level);
  return RADAR_AXES.filter((axis) => radar[axis] > limits[axis]).map((axis) => ({
    axis, value: radar[axis], limit: limits[axis],
  }));
}
