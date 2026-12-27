import type { ChartMode, DifficultyLevel, ReliefLevel } from './types';

/**
 * Lv.1〜16 の練習強度。レベルは全傾向で共通だが、刻む範囲（IIDX のどこからどこまでか）は傾向ごとに違う。
 * 値は実譜面の集計から決めた本アプリ独自の目安で、公式の難易度ではない。根拠は docs/level-design.md。
 */
export interface DifficultyLevelMeta {
  level: DifficultyLevel;
  tier: 'low' | 'mid' | 'high';
  shortLabel: string;
  bpmScale: number;
  /** 同時押し認識モードの平均同時数 */
  chordCount: number;
  /** 乱打系での1打の最大同時数 */
  randaMaxSimul: number;
  /** ガチ押しの自動間隔の目標と下限（ms） */
  gachiTargetMs: number;
  gachiMinMs: number;
  gachiMaxSimul: number;
  sranGuardMs: number;
  relief: ReliefLevel;
  cnMaxHolds: 1 | 2 | 3;
}

/** レベルの位置。Lv.1 が 0、Lv.16 が 1 */
export const levelProgress = (level: DifficultyLevel): number => (level - 1) / 15;

export type LevelSpan = readonly [lv1: number, lv16: number];

export const atLevel = ([from, to]: LevelSpan, level: DifficultyLevel): number =>
  from + (to - from) * levelProgress(level);

function buildMeta(level: DifficultyLevel): DifficultyLevelMeta {
  return {
    level,
    tier: level <= 5 ? 'low' : level <= 11 ? 'mid' : 'high',
    shortLabel: `Lv.${level}`,
    bpmScale: atLevel([0.84, 1.05], level),
    chordCount: Number(atLevel([2.1, 3], level).toFixed(1)),
    randaMaxSimul: level <= 3 ? 2 : level <= 11 ? 3 : 4,
    gachiTargetMs: Math.round(atLevel([128, 106], level)),
    gachiMinMs: Math.round(atLevel([118, 98], level)),
    gachiMaxSimul: level <= 6 ? 3 : 4,
    sranGuardMs: Math.round(atLevel([82, 64], level)),
    relief: level <= 6 ? 'standard' : level <= 12 ? 'hard' : 'none',
    cnMaxHolds: level <= 3 ? 1 : level <= 11 ? 2 : 3,
  };
}

export const DIFFICULTY_LEVELS: DifficultyLevelMeta[] = Array.from({ length: 16 }, (_, i) =>
  buildMeta((i + 1) as DifficultyLevel)
);

export function getLevelMeta(level: DifficultyLevel): DifficultyLevelMeta {
  return DIFFICULTY_LEVELS[Math.max(0, Math.min(15, level - 1))];
}

/** 参考にした帯。番号は BAND_LABELS の位置 */
const BAND_LABELS = [
  '☆9', '☆10', '☆11下', '☆11中', '☆11上',
  '☆12 F〜D', '☆12 C〜B', '☆12 B+〜A', '☆12 A+〜S', '☆12 S+',
] as const;

interface ModeRange {
  bands: LevelSpan;
  /** 目標の平均密度（鍵盤、打/秒） */
  density: LevelSpan;
}

const S9_TO_SPLUS: LevelSpan = [0, 9];

/** 連皿は型によって密度が変わるので、rensaraPhrase 側で決める */
const MODE_RANGES: Record<ChartMode, ModeRange> = {
  randa: { bands: S9_TO_SPLUS, density: [8.5, 20] },
  stairs: { bands: S9_TO_SPLUS, density: [9, 20] },
  axis: { bands: S9_TO_SPLUS, density: [7.5, 17] },
  chord: { bands: S9_TO_SPLUS, density: [8.5, 18] },
  gachi: { bands: [1, 8], density: [13.5, 19.5] },
  sran: { bands: [1, 9], density: [9, 20] },
  zure: { bands: [1, 8], density: [7, 17] },
  cn: { bands: [1, 9], density: [6.5, 10.5] },
  soflan: { bands: [1, 9], density: [8.5, 19] },
  scratch: { bands: S9_TO_SPLUS, density: [7.5, 17] },
  drill: { bands: S9_TO_SPLUS, density: [8.5, 18] },
  mix: { bands: S9_TO_SPLUS, density: [8.5, 19] },
};

export const modeDensity = (mode: ChartMode, level: DifficultyLevel): number =>
  atLevel(MODE_RANGES[mode].density, level);

/** そのレベルが参考にした帯の番号（0 = ☆9 〜 9 = ☆12 S+） */
export const levelBandIndex = (mode: ChartMode, level: DifficultyLevel): number =>
  Math.round(atLevel(MODE_RANGES[mode].bands, level));

export const levelBandLabel = (mode: ChartMode, level: DifficultyLevel): string =>
  BAND_LABELS[levelBandIndex(mode, level)];
