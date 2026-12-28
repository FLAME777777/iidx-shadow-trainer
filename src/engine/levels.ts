import { bmsCnBandLabel, isBmsCn } from './cnBms';
import type { ChartMode, DifficultyLevel, GeneratorConfig, ReliefLevel } from './types';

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
    chordCount: Number(atLevel([2.1, 2.7], level).toFixed(1)),
    randaMaxSimul: level <= 3 ? 2 : level <= 11 ? 3 : 4,
    gachiTargetMs: Math.round(atLevel([128, 106], level)),
    gachiMinMs: Math.round(atLevel([118, 98], level)),
    gachiMaxSimul: level <= 6 ? 3 : 4,
    sranGuardMs: Math.round(atLevel([82, 64], level)),
    relief: level <= 6 ? 'standard' : level <= 12 ? 'hard' : 'none',
    cnMaxHolds: level <= 4 ? 1 : level <= 13 ? 2 : 3,
  };
}

export const DIFFICULTY_LEVELS: DifficultyLevelMeta[] = Array.from({ length: 16 }, (_, i) =>
  buildMeta((i + 1) as DifficultyLevel)
);

export function getLevelMeta(level: DifficultyLevel): DifficultyLevelMeta {
  return DIFFICULTY_LEVELS[Math.max(0, Math.min(15, level - 1))];
}

/** 参考にした帯。番号は ☆9 を 0 とする。☆8 以下（負の番号）は CN だけが使う */
const LOWEST_BAND = -4;
const BAND_LABELS = [
  '☆5', '☆6', '☆7', '☆8',
  '☆9', '☆10', '☆11下', '☆11中', '☆11上',
  '☆12 F〜D', '☆12 C〜B', '☆12 B+〜A', '☆12 A+〜S', '☆12 S+',
] as const;

interface ModeRange {
  /** Lv.12 まではこの直線の上にある */
  bands: LevelSpan;
  /** Lv.16 の帯。Lv.12 の帯から直線でつなぐ。なければ bands のまま */
  topBand?: number;
  /** 目標の平均密度（鍵盤、打/秒）。Lv.12 まではこの直線の上にある */
  density: LevelSpan;
  /** Lv.16 の平均密度。Lv.13 からは濃淡で難しくするので、直線より低い */
  top: number;
}

const S9_TO_SPLUS: LevelSpan = [0, 9];

/** 連皿は型によって密度が変わるので、rensaraPhrase 側で決める */
const MODE_RANGES: Record<ChartMode, ModeRange> = {
  randa: { bands: S9_TO_SPLUS, density: [8.5, 20], top: 20 },
  stairs: { bands: S9_TO_SPLUS, density: [8.5, 18.5], top: 16.2 },
  axis: { bands: S9_TO_SPLUS, density: [6, 15], top: 13.6 },
  chord: { bands: S9_TO_SPLUS, density: [8.5, 18], top: 16.3 },
  gachi: { bands: [1, 8], topBand: 9, density: [9.8, 15.3], top: 16.2 },
  sran: { bands: [1, 9], density: [9, 17.6], top: 16.2 },
  zure: { bands: [1, 8], topBand: 9, density: [7.4, 15.4], top: 13.4 },
  cn: { bands: [LOWEST_BAND, 8], topBand: 9, density: [4, 15], top: 16 },
  soflan: { bands: [1, 9], density: [8.5, 19], top: 16.4 },
  scratch: { bands: S9_TO_SPLUS, density: [7.2, 12], top: 11 },
  drill: { bands: S9_TO_SPLUS, density: [8.5, 18], top: 17 },
  mix: { bands: S9_TO_SPLUS, density: [8.5, 19], top: 17.2 },
};

/** 濃淡を広げ始めるレベル。これより上は、平均ではなく山の高さで難しくする */
const CONTRAST_FROM = 12;

/** 濃淡の広げ具合。Lv.12 以下は 0、Lv.16 で 1（Lv.15 でほぼ最大） */
export const contrastAt = (level: DifficultyLevel): number =>
  Math.max(0, Math.min(1, (level - CONTRAST_FROM) / 3.2));

export const modeDensity = (mode: ChartMode, level: DifficultyLevel): number => {
  const { density, top } = MODE_RANGES[mode];
  if (level <= CONTRAST_FROM) return atLevel(density, level);
  const base = atLevel(density, CONTRAST_FROM);
  return base + (top - base) * topProgress(level);
};

/** Lv.12 で 0、Lv.16 で 1。上位のレベルだけを引き上げるときに使う */
export const topProgress = (level: DifficultyLevel): number =>
  Math.max(0, (level - CONTRAST_FROM) / (16 - CONTRAST_FROM));

/** そのレベルが参考にした帯の位置。番号の間も連続した値で返す */
export const modeBandAt = (mode: ChartMode, level: DifficultyLevel): number => {
  const { bands, topBand } = MODE_RANGES[mode];
  if (topBand === undefined || level <= CONTRAST_FROM) return atLevel(bands, level);
  const base = atLevel(bands, CONTRAST_FROM);
  return base + (topBand - base) * topProgress(level);
};

/** そのレベルが参考にした帯の番号（0 = ☆9 〜 9 = ☆12 S+。負は ☆8 以下） */
export const levelBandIndex = (mode: ChartMode, level: DifficultyLevel): number =>
  Math.round(modeBandAt(mode, level));

export const levelBandLabel = (mode: ChartMode, level: DifficultyLevel): string =>
  BAND_LABELS[levelBandIndex(mode, level) - LOWEST_BAND];

/** 設定に合わせた帯の名前。CN の BMS 範囲では LN難易度表の段になる */
export const configBandLabel = (
  config: Pick<GeneratorConfig, 'mode' | 'level' | 'cnRange'>,
  level = config.level
): string => (isBmsCn(config) ? bmsCnBandLabel(level) : levelBandLabel(config.mode, level));

/** 同じ Lv. でも範囲が違うと強さが違うので、BMS 範囲は名前で区別する */
export const configLevelLabel = (
  config: Pick<GeneratorConfig, 'mode' | 'level' | 'cnRange'>
): string => `${isBmsCn(config) ? 'BMS ' : ''}Lv.${config.level}`;
