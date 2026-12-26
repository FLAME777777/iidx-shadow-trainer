import { ALL_KEYS, laneDensityScale, usedKeys } from './keyLanes';
import { createRng } from './prng';
import { applyScratchKeys } from './scratchKeys';
import type {
  BpmSegment,
  ChartData,
  ChartMode,
  ChartNote,
  DifficultyLevel,
  DrillPatternId,
  GachiDivision,
  GeneratorConfig,
  MeasureStat,
  MixableMode,
  PlacementOption,
  ReliefLevel,
  ScratchRhythmMode,
} from './types';

export const MIXABLE_MODE_LABELS: Record<Exclude<ChartMode, 'mix'>, string> = {
  randa: '16分乱打',
  stairs: '階段',
  gachi: 'ガチ押し',
  chord: '同時押し',
  scratch: '皿曲',
  cn: 'CN特化',
  sran: 'S乱・縦連',
  zure: 'ズレ・認識難',
  soflan: 'ソフラン',
  axis: '軸・トリル',
  drill: 'パターン練習',
};

export interface DifficultyLevelMeta {
  level: DifficultyLevel;
  tier: 'iidx' | 'satellite' | 'stella';
  shortLabel: string;
  tableTag: string;
  title: string;
  densityBase: number;        // 基準「平均」密度 (n/s)
  peakGuide: number;          // 瞬間最大密度の目安 (n/s)
  bpmScale: number;
  chordCount: number;         // 同時押し認識モードの平均同時数
  randaMaxSimul: number;      // 乱打系での1打最大同時数（全押し化を完全防止）
  gachiTargetMs: number;      // ガチ押し自動間隔の目標(ms)
  gachiMinMs: number;         // ガチ押し自動間隔の安全下限(ms)
  gachiMaxSimul: number;      // ガチ押しの1打最大同時数
  sranGuardMs: number;
  relief: ReliefLevel;
  cnMaxHolds: 1 | 2 | 3;
}

// 本家☆10〜☆12最上位と Satellite(sl0〜12)・Stella(st0〜12)・発狂(★)・第2発狂(▼) の実重複を反映した16段階
export const DIFFICULTY_LEVELS: DifficultyLevelMeta[] = [
  {
    level: 1,
    tier: 'iidx',
    shortLabel: 'Lv.1',
    tableTag: '☆10',
    title: 'Lv.1（本家 ☆10 相当｜平均~7.5 / 瞬間~11 n/s）',
    densityBase: 7.5,
    peakGuide: 11,
    bpmScale: 0.84,
    chordCount: 2.2,
    randaMaxSimul: 2,
    gachiTargetMs: 162,
    gachiMinMs: 145,
    gachiMaxSimul: 2,
    sranGuardMs: 82,
    relief: 'standard',
    cnMaxHolds: 1,
  },
  {
    level: 2,
    tier: 'iidx',
    shortLabel: 'Lv.2',
    tableTag: '☆11/sl0下',
    title: 'Lv.2（本家 ☆11 〜 sl0下位｜平均~9.5 / 瞬間~14 n/s）',
    densityBase: 9.5,
    peakGuide: 14,
    bpmScale: 0.89,
    chordCount: 2.5,
    randaMaxSimul: 2,
    gachiTargetMs: 150,
    gachiMinMs: 136,
    gachiMaxSimul: 3,
    sranGuardMs: 74,
    relief: 'standard',
    cnMaxHolds: 1,
  },
  {
    level: 3,
    tier: 'iidx',
    shortLabel: 'Lv.3',
    tableTag: '☆12下/sl0-1',
    title: 'Lv.3（☆12下[D〜C] / sl0〜1 / ★1 / ▼1｜平均~11.5 / 瞬間~17 n/s）',
    densityBase: 11.5,
    peakGuide: 17,
    bpmScale: 0.93,
    chordCount: 2.9,
    randaMaxSimul: 3,
    gachiTargetMs: 142,
    gachiMinMs: 128,
    gachiMaxSimul: 3,
    sranGuardMs: 68,
    relief: 'standard',
    cnMaxHolds: 1,
  },
  {
    level: 4,
    tier: 'iidx',
    shortLabel: 'Lv.4',
    tableTag: '☆12中/sl2-3',
    title: 'Lv.4（☆12中[B〜A] / sl2〜3 / ★2〜5 / ▼2〜5｜平均~13.5 / 瞬間~20 n/s）',
    densityBase: 13.5,
    peakGuide: 20,
    bpmScale: 0.96,
    chordCount: 3.3,
    randaMaxSimul: 3,
    gachiTargetMs: 134,
    gachiMinMs: 122,
    gachiMaxSimul: 3,
    sranGuardMs: 64,
    relief: 'standard',
    cnMaxHolds: 2,
  },
  {
    level: 5,
    tier: 'iidx',
    shortLabel: 'Lv.5',
    tableTag: '☆12上/sl4-5',
    title: 'Lv.5（☆12上[A+〜S] / sl4〜5 / ★6〜9 / ▼6〜9｜平均~15.5 / 瞬間~23 n/s）',
    densityBase: 15.5,
    peakGuide: 23,
    bpmScale: 1.0,
    chordCount: 3.6,
    randaMaxSimul: 3,
    gachiTargetMs: 128,
    gachiMinMs: 116,
    gachiMaxSimul: 4,
    sranGuardMs: 60,
    relief: 'standard',
    cnMaxHolds: 2,
  },
  {
    level: 6,
    tier: 'satellite',
    shortLabel: 'Lv.6',
    tableTag: 'S+/sl6-8',
    title: 'Lv.6（☆12最上位[S+] / sl6〜8 / ★10〜13 / ▼10〜13｜平均~18.0 / 瞬間~26 n/s）',
    densityBase: 18.0,
    peakGuide: 26,
    bpmScale: 1.02,
    chordCount: 4.0,
    randaMaxSimul: 3,
    gachiTargetMs: 122,
    gachiMinMs: 110,
    gachiMaxSimul: 4,
    sranGuardMs: 58,
    relief: 'standard',
    cnMaxHolds: 2,
  },
  {
    level: 7,
    tier: 'satellite',
    shortLabel: 'Lv.7',
    tableTag: 'sl9-10/★14-17',
    title: 'Lv.7（sl9〜10 / ★14〜17 / ▼14〜17｜平均~20.5 / 瞬間~30 n/s）',
    densityBase: 20.5,
    peakGuide: 30,
    bpmScale: 1.04,
    chordCount: 4.3,
    randaMaxSimul: 3,
    gachiTargetMs: 116,
    gachiMinMs: 105,
    gachiMaxSimul: 4,
    sranGuardMs: 55,
    relief: 'hard',
    cnMaxHolds: 2,
  },
  {
    level: 8,
    tier: 'satellite',
    shortLabel: 'Lv.8',
    tableTag: 'sl11-12/★18-19',
    title: 'Lv.8（sl11〜12 / ★18〜19 / ▼18〜19｜平均~23.0 / 瞬間~33 n/s）',
    densityBase: 23.0,
    peakGuide: 33,
    bpmScale: 1.06,
    chordCount: 4.5,
    randaMaxSimul: 4,
    gachiTargetMs: 112,
    gachiMinMs: 100,
    gachiMaxSimul: 5,
    sranGuardMs: 52,
    relief: 'hard',
    cnMaxHolds: 2,
  },
  {
    level: 9,
    tier: 'stella',
    shortLabel: 'Lv.9',
    tableTag: 'st0-1/★20-21',
    title: 'Lv.9（st0〜1 / ★20〜21 / ▼20〜21｜平均~25.5 / 瞬間~37 n/s）',
    densityBase: 25.5,
    peakGuide: 37,
    bpmScale: 1.08,
    chordCount: 4.7,
    randaMaxSimul: 4,
    gachiTargetMs: 108,
    gachiMinMs: 96,
    gachiMaxSimul: 5,
    sranGuardMs: 50,
    relief: 'hard',
    cnMaxHolds: 3,
  },
  {
    level: 10,
    tier: 'stella',
    shortLabel: 'Lv.10',
    tableTag: 'st2-3/★22-23',
    title: 'Lv.10（st2〜3 / ★22〜23 / ▼22〜23｜平均~28.0 / 瞬間~41 n/s）',
    densityBase: 28.0,
    peakGuide: 41,
    bpmScale: 1.1,
    chordCount: 4.9,
    randaMaxSimul: 4,
    gachiTargetMs: 104,
    gachiMinMs: 94,
    gachiMaxSimul: 5,
    sranGuardMs: 46,
    relief: 'hard',
    cnMaxHolds: 3,
  },
  {
    level: 11,
    tier: 'stella',
    shortLabel: 'Lv.11',
    tableTag: 'st4-5/★24',
    title: 'Lv.11（st4〜5 / ★24 / ▼24〜25｜平均~31.0 / 瞬間~45 n/s）',
    densityBase: 31.0,
    peakGuide: 45,
    bpmScale: 1.12,
    chordCount: 5.1,
    randaMaxSimul: 4,
    gachiTargetMs: 101,
    gachiMinMs: 92,
    gachiMaxSimul: 6,
    sranGuardMs: 42,
    relief: 'hard',
    cnMaxHolds: 3,
  },
  {
    level: 12,
    tier: 'stella',
    shortLabel: 'Lv.12',
    tableTag: 'st6/★★1-2',
    title: 'Lv.12（st6 / ★★1〜2｜平均~34.0 / 瞬間~49 n/s）',
    densityBase: 34.0,
    peakGuide: 49,
    bpmScale: 1.13,
    chordCount: 5.3,
    randaMaxSimul: 4,
    gachiTargetMs: 98,
    gachiMinMs: 90,
    gachiMaxSimul: 6,
    sranGuardMs: 38,
    relief: 'hard',
    cnMaxHolds: 3,
  },
  {
    level: 13,
    tier: 'stella',
    shortLabel: 'Lv.13',
    tableTag: 'st7-8/★★3-4',
    title: 'Lv.13（st7〜8 / ★★3〜4｜平均~37.5 / 瞬間~53 n/s）',
    densityBase: 37.5,
    peakGuide: 53,
    bpmScale: 1.15,
    chordCount: 5.5,
    randaMaxSimul: 5,
    gachiTargetMs: 96,
    gachiMinMs: 88,
    gachiMaxSimul: 6,
    sranGuardMs: 34,
    relief: 'none',
    cnMaxHolds: 3,
  },
  {
    level: 14,
    tier: 'stella',
    shortLabel: 'Lv.14',
    tableTag: 'st9/★★5',
    title: 'Lv.14（st9 / ★★5｜平均~41.5 / 瞬間~58 n/s・6個空き探し開始）',
    densityBase: 41.5,
    peakGuide: 58,
    bpmScale: 1.16,
    chordCount: 5.6,
    randaMaxSimul: 5,
    gachiTargetMs: 94,
    gachiMinMs: 85,
    gachiMaxSimul: 7,
    sranGuardMs: 30,
    relief: 'none',
    cnMaxHolds: 3,
  },
  {
    level: 15,
    tier: 'stella',
    shortLabel: 'Lv.15',
    tableTag: 'st10/★★6',
    title: 'Lv.15（st10 / ★★6｜平均~46.0 / 瞬間~63 n/s・5〜6個空き移動＋7個混）',
    densityBase: 46.0,
    peakGuide: 63,
    bpmScale: 1.18,
    chordCount: 5.8,
    randaMaxSimul: 5,
    gachiTargetMs: 92,
    gachiMinMs: 82,
    gachiMaxSimul: 7,
    sranGuardMs: 26,
    relief: 'none',
    cnMaxHolds: 3,
  },
  {
    level: 16,
    tier: 'stella',
    shortLabel: 'Lv.16',
    tableTag: 'st11-12/★★7',
    title: 'Lv.16（st11〜12 / ★★7〜｜平均~51.0 / 瞬間~69 n/s・最上位物量＆技術）',
    densityBase: 51.0,
    peakGuide: 69,
    bpmScale: 1.2,
    chordCount: 6.0,
    randaMaxSimul: 5,
    gachiTargetMs: 88,
    gachiMinMs: 78,
    gachiMaxSimul: 7,
    sranGuardMs: 22,
    relief: 'none',
    cnMaxHolds: 3,
  },
];

export const DRILL_PATTERN_LIST: {
  id: DrillPatternId;
  label: string;
  desc: string;
}[] = [
  { id: 'double-trill', label: '二重トリル', desc: '13-24 / 35-46 などの二重交互押し反復' },
  { id: 'denim', label: 'デニム・白黒交互', desc: '白鍵(1357)と黒鍵(246)の高速交互認識・処理' },
  { id: 'adjacent', label: '隣接・桂馬同時', desc: '1-2 / 3-4 / 5-6 / 6-7 隣り合う同時押しの反復' },
  { id: 'double-stairs', label: '螺旋・二重階段', desc: '折り返し螺旋と二重階段の反復' },
  { id: 'onehand-drill', label: '片手独立ドリル', desc: '1〜4鍵・4〜7鍵の片手階段＆片手トリル強化' },
  { id: 'scratch-pattern', label: '皿複合定型', desc: '表裏皿＋357同時・皿絡み交互の定番形反復' },
  { id: 'jack-pattern', label: '縦連＋ゴミ処理', desc: '2〜3連打の縦連を維持しながら別鍵盤を叩く練習' },
  { id: 'cn-stairs', label: 'CN固定階段・持ち替え', desc: '端鍵盤CNを押さえた階段＆交互CN持ち替え' },
];

export interface TrainingPreset {
  id: string;
  name: string;
  description: string;
  baseBpm: number;
  densityOffset: number;
  fixedBpmBand?: boolean;
  patch: Partial<GeneratorConfig>;
}

export const TRAINING_PRESETS: TrainingPreset[] = [
  {
    id: 'heavy-randa',
    name: '重乱打・二重乱打（高Lvで24/32分ディレイ自動昇格）',
    description: '乱打の特性を保ったまま緩急と技術配置で段階強化',
    baseBpm: 180,
    densityOffset: 0.5,
    patch: { mode: 'randa', scratchRate: 0.08, cnEnabled: false },
  },
  {
    id: 'fast-randa',
    name: '高速物量乱打',
    description: '高BPM帯の16分物量耐性・高速認識',
    baseBpm: 200,
    densityOffset: 0.5,
    patch: { mode: 'randa', scratchRate: 0.1, cnEnabled: false },
  },
  {
    id: 'gachi-16th-st',
    name: '超高密度ガチ押し（16分・空きレーン移動・st帯対応）',
    description: 'BPM155〜165の16分腕押し。高Lvで5〜6個空き移動＋アクセント7個押し',
    baseBpm: 158,
    densityOffset: 2.0,
    fixedBpmBand: true,
    patch: { mode: 'gachi', gachiDivision: 16, gachiSran: true, scratchRate: 0.08, cnEnabled: false },
  },
  {
    id: 'gachi-physical',
    name: '高速ガチ押し（自動間隔・縦連あり）',
    description: 'レベル別に無理のない間隔を自動選択して腕押しフィジカルを鍛える',
    baseBpm: 245,
    densityOffset: 0,
    patch: { mode: 'gachi', gachiDivision: 'auto', gachiSran: true, scratchRate: 0.1, cnEnabled: false },
  },
  {
    id: 'chord-recognition',
    name: '重同時押し（認識力・視力検査）',
    description: '中速8分主体・非縦連優先で厚い同時押しを見切る認識強化',
    baseBpm: 154,
    densityOffset: 0,
    fixedBpmBand: true,
    patch: { mode: 'chord', scratchRate: 0.12, cnEnabled: false },
  },
  {
    id: 'scratch-complex',
    name: '皿複合（裏皿・2〜3枚皿）',
    description: '鍵盤と皿が絶え間なく絡む皿複合トレーニング',
    baseBpm: 150,
    densityOffset: -1.5,
    fixedBpmBand: true,
    patch: { mode: 'scratch', scratchStyle: 'complex', scratchRhythm: '16', scratchRate: 0.45, cnEnabled: false },
  },
  {
    id: 'scratch-rensara-mix',
    name: '連皿・音楽的混合リズム（16/12/24分）',
    description: '拍境界で16分・12分・24分が自然に切り替わる連皿特訓',
    baseBpm: 152,
    densityOffset: -2.0,
    fixedBpmBand: true,
    patch: { mode: 'scratch', scratchStyle: 'rensara', scratchRhythm: 'musical-mix', scratchRate: 0.65, cnEnabled: false },
  },
  {
    id: 'cn-hold-tap',
    name: 'CN拘束＋鍵盤処理（16段階レベル対応）',
    description: 'Lv.1(☆10: 1本・左右分離)からst帯(3本・高密度)まで段階練習',
    baseBpm: 165,
    densityOffset: -1.5,
    patch: { mode: 'cn', cnStyle: 'hold-and-tap', scratchRate: 0.08 },
  },
  {
    id: 'cn-complex-mixed',
    name: 'CN複雑入れ替え・混合（16段階レベル対応）',
    description: '複数CNのズレ持ち替えと拘束処理の段階的トレーニング',
    baseBpm: 170,
    densityOffset: -2.0,
    patch: { mode: 'cn', cnStyle: 'mixed', scratchRate: 0.08 },
  },
  {
    id: 'stairs-24',
    name: '24分高速階段・折り返し',
    description: '24分間隔の滑らかな高速階段・折り返し練習',
    baseBpm: 175,
    densityOffset: 0,
    patch: { mode: 'stairs', stairsDivision: 24, stairsTurn: true, stairsRandomize: false, scratchRate: 0.06, cnEnabled: false },
  },
  {
    id: 'stairs-32',
    name: '32分超高速階段・折り返し',
    description: '高BPM帯の32分階段・視認力強化',
    baseBpm: 235,
    densityOffset: -1.0,
    patch: { mode: 'stairs', stairsDivision: 32, stairsTurn: true, stairsRandomize: false, scratchRate: 0.06, cnEnabled: false },
  },
  {
    id: 'sran-tateren',
    name: 'S乱・縦連対策',
    description: '縦連ガード付きS乱配置＋CN混入トレーニング',
    baseBpm: 162,
    densityOffset: 0,
    patch: { mode: 'sran', scratchRate: 0.1, cnEnabled: true, cnRate: 0.06 },
  },
  {
    id: 'zure-48',
    name: '微ズレ・認識難（48分混）',
    description: '16分乱打に24/48分の微ズレと局所階段を混入',
    baseBpm: 186,
    densityOffset: 0,
    patch: { mode: 'zure', zureDivision: 48, zureRate: 0.22, scratchRate: 0.1, cnEnabled: false },
  },
  {
    id: 'soflan-step',
    name: '段階加速ソフラン',
    description: '低速から1小節ごとに段階加速するギアチェン練習',
    baseBpm: 200,
    densityOffset: -1.0,
    patch: { mode: 'soflan', soflanType: 'step-up', soflanMinBpm: 100, soflanMaxBpm: 200, scratchRate: 0.08, cnEnabled: false },
  },
  {
    id: 'axis-trill',
    name: '軸・トリル・デニム',
    description: '8分軸押し＋片手乱打＋二重トリル混入',
    baseBpm: 190,
    densityOffset: 0,
    patch: { mode: 'axis', axisCount: 1, axisDivision: 8, axisTrillRate: 0.25, scratchRate: 0.12, cnEnabled: false },
  },
  {
    id: 'drill-technique',
    name: 'パターン練習ドリル（定型難所反復）',
    description: '二重トリル・デニム・隣接・片手・CN固定階段などの反復',
    baseBpm: 175,
    densityOffset: -1.0,
    patch: { mode: 'drill', drillPattern: 'double-trill', drillMirrorAlternate: true, scratchRate: 0.1, cnEnabled: false },
  },
  {
    id: 'all-mix',
    name: '総合地力ミックス（4小節切替）',
    description: '乱打・階段・ガチ押し・同時押し・皿・CN・ズレ・軸の総合試験',
    baseBpm: 192,
    densityOffset: 0,
    patch: {
      mode: 'mix',
      mixBlockMeasures: 4,
      mixModes: ['randa', 'stairs', 'gachi', 'chord', 'scratch', 'cn', 'zure', 'axis'],
      scratchRate: 0.14,
      cnEnabled: true,
      cnRate: 0.05,
    },
  },
];

export function getLevelMeta(level: DifficultyLevel): DifficultyLevelMeta {
  return DIFFICULTY_LEVELS[Math.max(0, Math.min(15, level - 1))];
}

export function applyLevelScaling(
  prev: GeneratorConfig,
  level: DifficultyLevel,
  presetId?: string
): GeneratorConfig {
  const meta = getLevelMeta(level);
  const preset = presetId ? TRAINING_PRESETS.find((p) => p.id === presetId) : undefined;
  const merged: GeneratorConfig = preset ? { ...prev, ...preset.patch } : { ...prev };

  const baseBpm = preset ? preset.baseBpm : merged.bpm;
  let scaledBpm = merged.bpm;
  if (preset) {
    if (preset.fixedBpmBand) {
      const gentleScale = 0.94 + ((level - 1) / 15) * 0.11;
      scaledBpm = Math.max(125, Math.min(180, Math.round(baseBpm * gentleScale)));
    } else {
      scaledBpm = Math.max(90, Math.min(320, Math.round(baseBpm * meta.bpmScale)));
    }
  }

  const densityOffset = preset ? preset.densityOffset : 0;
  const density = Number(
    Math.max(5, Math.min(70, meta.densityBase + densityOffset)).toFixed(1)
  );

  let stairsDivision = merged.stairsDivision;
  if (preset && merged.mode === 'stairs') {
    if (level <= 3) stairsDivision = 16;
    else if (level <= 6 && stairsDivision === 32) stairsDivision = 24;
  }

  let cnStyle = merged.cnStyle;
  if (preset && merged.mode === 'cn' && level <= 3) {
    cnStyle = 'hold-and-tap';
  }

  return {
    ...merged,
    level,
    bpm: scaledBpm,
    density,
    chordAvgCount: meta.chordCount,
    sranGuardMs: meta.sranGuardMs,
    reliefLevel: meta.relief,
    cnMaxHolds: meta.cnMaxHolds,
    stairsDivision,
    cnStyle,
    soflanMinBpm:
      merged.mode === 'soflan'
        ? Math.max(70, Math.round(100 * meta.bpmScale))
        : merged.soflanMinBpm,
    soflanMaxBpm:
      merged.mode === 'soflan'
        ? Math.min(320, Math.round(200 * meta.bpmScale))
        : merged.soflanMaxBpm,
  };
}

/**
 * レベルだけを変える。プリセットの既定値から利用者が変えた項目（MIX の選択、CN タイプなど）は残す。
 * BPM・密度などレベルに連動する値は、これまでどおりレベル側で決め直す。
 */
export function rescaleLevelKeepingEdits(
  prev: GeneratorConfig,
  level: DifficultyLevel,
  presetId?: string
): GeneratorConfig {
  const next = applyLevelScaling(prev, level, presetId);
  const preset = presetId ? TRAINING_PRESETS.find((p) => p.id === presetId) : undefined;
  if (!preset) return next;
  const untouched = applyLevelScaling(prev, prev.level, presetId);
  const edited = (Object.keys(preset.patch) as (keyof GeneratorConfig)[]).filter(
    (k) => JSON.stringify(prev[k]) !== JSON.stringify(untouched[k])
  );
  return { ...next, ...Object.fromEntries(edited.map((k) => [k, prev[k]])) };
}

// REV-15: 縦連モード（standard / strict / wild）に応じた同一レーン最小間隔(ms)を算出
export function resolveEffectiveJackGuardMs(
  sranGuardMs: number,
  jackMode: GeneratorConfig['jackMode']
): number {
  if (jackMode === 'strict') return Math.max(sranGuardMs, 75);
  if (jackMode === 'wild') return Math.min(sranGuardMs, 20);
  return sranGuardMs;
}

// ガチ押し用：レベルごとの安全下限(gachiMinMs)を守りつつ目標間隔に最も近い分割を選択（4分まで安全フォールバック）
export function resolveGachiDivision(
  bpm: number,
  setting: GachiDivision,
  level: DifficultyLevel
): 4 | 8 | 12 | 16 {
  if (setting !== 'auto') return setting;
  const meta = getLevelMeta(level);
  const candidates: (4 | 8 | 12 | 16)[] = [4, 8, 12, 16];
  const valid = candidates.filter((div) => ((4 / div) * 60_000) / bpm >= meta.gachiMinMs);
  const pool = valid.length > 0 ? valid : [4 as const];

  let best: 4 | 8 | 12 | 16 = pool[0];
  let bestDiff = Infinity;
  for (const div of pool) {
    const ms = ((4 / div) * 60_000) / bpm;
    const diff = Math.abs(ms - meta.gachiTargetMs);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = div;
    }
  }
  return best;
}

export function getGachiIntervalInfo(
  bpm: number,
  setting: GachiDivision,
  level: DifficultyLevel
): {
  div: 4 | 8 | 12 | 16;
  intervalMs: number;
  equiv16thBpm: number;
  equiv8thBpm: number;
  belowMinWarning: boolean;
  minAllowedMs: number;
} {
  const meta = getLevelMeta(level);
  const div = resolveGachiDivision(bpm, setting, level);
  const stepBeats = 4 / div;
  const intervalMs = (stepBeats * 60_000) / bpm;
  const equiv16thBpm = Math.round(15_000 / intervalMs);
  const equiv8thBpm = Math.round(30_000 / intervalMs);
  return {
    div,
    intervalMs,
    equiv16thBpm,
    equiv8thBpm,
    belowMinWarning: intervalMs < meta.gachiMinMs - 0.1,
    minAllowedMs: meta.gachiMinMs,
  };
}

// 実測の平均密度＆1秒スライディング窓での最大瞬間密度を算出
export function computeActualDensityStats(
  notes: ChartNote[],
  bpmTimeline: BpmSegment[],
  leadInBeats: number,
  totalMeasures: number,
  playbackRate = 1.0
): { avgDensity: number; peakDensity: number } {
  if (notes.length === 0 || totalMeasures <= 0) {
    return { avgDensity: 0, peakDensity: 0 };
  }
  const startMs = beatToTimeMs(bpmTimeline, leadInBeats);
  const endMs = beatToTimeMs(bpmTimeline, leadInBeats + totalMeasures * 4);
  const playableSec = Math.max(0.5, (endMs - startMs) / 1000 / Math.max(0.25, playbackRate));
  const avgDensity = notes.length / playableSec;

  const windowChartMs = 1000 * Math.max(0.25, playbackRate);
  let left = 0;
  let peak = 0;
  for (let right = 0; right < notes.length; right++) {
    while (notes[right].timeMs - notes[left].timeMs > windowChartMs) {
      left++;
    }
    const count = right - left + 1;
    if (count > peak) peak = count;
  }

  return {
    avgDensity: Number(avgDensity.toFixed(1)),
    peakDensity: peak,
  };
}

// --- 10種の配置オプション変換エンジン ---

export interface PlacementProcessor {
  process: (notes: ChartNote[]) => ChartNote[];
}

export function createPlacementProcessor(
  placement: PlacementOption,
  placementSeed: number,
  sranGuardMs: number,
  leadInBeats: number,
  /** 使う鍵盤と皿絡みの指定。入れ替えたあとも守る */
  config?: GeneratorConfig
): PlacementProcessor {
  const keys = config ? usedKeys(config) : ALL_KEYS;
  const rng = createRng(placementSeed);
  const laneMap = (to: (index: number) => number): number[] => {
    const map = [0, 1, 2, 3, 4, 5, 6, 7];
    keys.forEach((k, i) => {
      map[k] = keys[to(i)];
    });
    return map;
  };
  const mirrorMap = laneMap((i) => keys.length - 1 - i);

  let staticMap: number[] | null = null;
  if (placement === 'regular') {
    staticMap = laneMap((i) => i);
  } else if (placement === 'mirror') {
    staticMap = mirrorMap;
  } else if (placement === 'random') {
    const order = shuffleInPlace(
      keys.map((_, i) => i),
      rng
    );
    staticMap = laneMap((i) => order[i]);
  } else if (placement === 'r-random') {
    const n = keys.length;
    const shift = 1 + Math.floor(rng() * (n - 1));
    const reversed = rng() < 0.5;
    staticMap = laneMap((i) => {
      const shifted = (i + shift) % n;
      return reversed ? n - 1 - shifted : shifted;
    });
  }

  const lastLaneEndMs = new Array<number>(8).fill(-1e9);
  const activeCnEndMs = new Array<number>(8).fill(-1e9);
  let lastScratchMs = -1e9;

  const process = (inputNotes: ChartNote[]): ChartNote[] => {
    if (staticMap) {
      return inputNotes.map((n) => ({ ...n, l: staticMap![n.l] ?? n.l }));
    }

    if (placement === 'no-scratch') {
      return inputNotes.filter((n) => n.l !== 0).map((n) => ({ ...n }));
    }

    const groups: ChartNote[][] = [];
    for (const note of inputNotes) {
      const lastGroup = groups[groups.length - 1];
      if (lastGroup && Math.abs(lastGroup[0].timeMs - note.timeMs) < 0.5) {
        lastGroup.push(note);
      } else {
        groups.push([note]);
      }
    }

    const out: ChartNote[] = [];

    if (placement === 'alt-mirror') {
      for (const group of groups) {
        const timeMs = group[0].timeMs;
        const mIdx = Math.floor((group[0].t - leadInBeats) / 4);
        const mirrored = Math.floor(mIdx / 2) % 2 === 1;
        const usedInGroup = new Set<number>();

        for (const note of group) {
          if (note.l === 0) {
            out.push({ ...note });
            continue;
          }
          let targetLane = mirrored ? mirrorMap[note.l] : note.l;
          if (activeCnEndMs[targetLane] > timeMs || usedInGroup.has(targetLane)) {
            const fallback = keys.find(
              (k) => activeCnEndMs[k] <= timeMs && !usedInGroup.has(k)
            );
            if (fallback === undefined) continue;
            targetLane = fallback;
          }
          usedInGroup.add(targetLane);
          const endMs = note.endTimeMs ?? note.timeMs;
          if (note.type === 1) activeCnEndMs[targetLane] = endMs;
          out.push({ ...note, l: targetLane });
        }
      }
      return out;
    }

    if (placement === 'all-scratch') {
      for (const group of groups) {
        const timeMs = group[0].timeMs;
        const hasScratch = group.some((n) => n.l === 0);
        if (hasScratch) {
          lastScratchMs = timeMs;
          for (const n of group) out.push({ ...n });
          continue;
        }

        const candidateIdx = group.findIndex((n) => n.type === 0 && n.l >= 1);
        if (candidateIdx >= 0 && timeMs - lastScratchMs >= 28) {
          lastScratchMs = timeMs;
          for (let i = 0; i < group.length; i++) {
            out.push(i === candidateIdx ? { ...group[i], l: 0 } : { ...group[i] });
          }
        } else {
          for (const n of group) out.push({ ...n });
        }
      }
      out.sort((a, b) => (a.timeMs !== b.timeMs ? a.timeMs - b.timeMs : a.l - b.l));
      return out;
    }

    const guardMs =
      placement === 's-random-pure'
        ? 1
        : placement === 'h-random'
          ? Math.max(sranGuardMs * 1.9, 120)
          : sranGuardMs;

    for (const group of groups) {
      const timeMs = group[0].timeMs;
      const scratches = group.filter((n) => n.l === 0);
      const keyNotes = group.filter((n) => n.l >= 1);

      for (const sc of scratches) out.push({ ...sc });
      if (keyNotes.length === 0) continue;

      const freeLanes = keys.filter((k) => activeCnEndMs[k] <= timeMs);
      const safe = freeLanes.filter((k) => timeMs - lastLaneEndMs[k] >= guardMs);
      const unsafe = freeLanes.filter((k) => timeMs - lastLaneEndMs[k] < guardMs);

      shuffleInPlace(safe, rng);
      if (placement === 'h-random') {
        unsafe.sort((a, b) => lastLaneEndMs[a] - lastLaneEndMs[b]);
      } else {
        shuffleInPlace(unsafe, rng);
      }

      const pool = [...safe, ...unsafe];
      for (let i = 0; i < keyNotes.length; i++) {
        if (i >= pool.length) break;
        const note = keyNotes[i];
        const targetLane = pool[i];
        const endMs = note.endTimeMs ?? note.timeMs;
        lastLaneEndMs[targetLane] = endMs;
        if (note.type === 1) activeCnEndMs[targetLane] = endMs;
        out.push({ ...note, l: targetLane });
      }
    }

    out.sort((a, b) => (a.timeMs !== b.timeMs ? a.timeMs - b.timeMs : a.l - b.l));
    return out;
  };

  // 入れ替えで皿絡みの左右が崩れるので、皿と同時の鍵盤だけ選び直す
  const side = config?.scratchKeys === 'left' || config?.scratchKeys === 'right';
  if (!config || !side || ['regular', 'all-scratch', 'no-scratch'].includes(placement)) {
    return { process };
  }
  const laneEndMs = new Array<number>(8).fill(-1e9);
  return {
    process: (notes) => {
      const next = applyScratchKeys(process(notes), config, { guardMs: sranGuardMs, laneEndMs });
      for (const n of next) laneEndMs[n.l] = Math.max(laneEndMs[n.l], n.endTimeMs ?? n.timeMs);
      return next;
    },
  };
}

export function rebuildMeasureStats(
  baseStats: MeasureStat[],
  notes: ChartNote[],
  leadInBeats: number
): MeasureStat[] {
  const next: MeasureStat[] = baseStats.map((s) => ({
    ...s,
    normal: 0,
    cn: 0,
    scratch: 0,
    total: 0,
  }));

  for (const note of notes) {
    const mIdx = Math.floor((note.t - leadInBeats) / 4);
    if (mIdx < 0 || mIdx >= next.length) continue;
    const stat = next[mIdx];
    if (note.l === 0) stat.scratch++;
    else if (note.type === 1) stat.cn++;
    else stat.normal++;
    stat.total++;
  }
  return next;
}

export function beatToTimeMs(timeline: BpmSegment[], beat: number): number {
  if (timeline.length === 0) return beat * 500;
  if (beat <= timeline[0].beat) {
    return timeline[0].timeMs + ((beat - timeline[0].beat) * 60_000) / timeline[0].bpm;
  }
  let lo = 0;
  let hi = timeline.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (timeline[mid].beat <= beat) lo = mid;
    else hi = mid - 1;
  }
  const seg = timeline[lo];
  return seg.timeMs + ((beat - seg.beat) * 60_000) / seg.bpm;
}

export function timeMsToBeatAndBpm(
  timeline: BpmSegment[],
  timeMs: number
): { beat: number; bpm: number } {
  if (timeline.length === 0) return { beat: timeMs / 500, bpm: 120 };
  if (timeMs <= timeline[0].timeMs) {
    const seg = timeline[0];
    return {
      beat: seg.beat + ((timeMs - seg.timeMs) * seg.bpm) / 60_000,
      bpm: seg.bpm,
    };
  }
  let lo = 0;
  let hi = timeline.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (timeline[mid].timeMs <= timeMs) lo = mid;
    else hi = mid - 1;
  }
  const seg = timeline[lo];
  return {
    beat: seg.beat + ((timeMs - seg.timeMs) * seg.bpm) / 60_000,
    bpm: seg.bpm,
  };
}

function appendBpmSegment(timeline: BpmSegment[], beat: number, bpm: number): void {
  const safeBpm = Math.max(40, Math.min(400, Math.round(bpm)));
  if (timeline.length === 0) {
    timeline.push({ beat, bpm: safeBpm, timeMs: 0 });
    return;
  }
  const last = timeline[timeline.length - 1];
  if (beat <= last.beat) {
    last.bpm = safeBpm;
    return;
  }
  if (last.bpm === safeBpm) return;
  const nextTimeMs = last.timeMs + ((beat - last.beat) * 60_000) / last.bpm;
  timeline.push({ beat, bpm: safeBpm, timeMs: nextTimeMs });
}

function shuffleInPlace<T>(arr: T[], rng: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function weightedOrderKeys(
  lanes: number[],
  handBalance: number,
  rng: () => number
): number[] {
  if (Math.abs(handBalance) < 0.05) {
    return shuffleInPlace([...lanes], rng);
  }
  return [...lanes]
    .map((lane) => {
      const pos = (lane - 4) / 3;
      const weight = Math.max(0.15, 1 + pos * handBalance * 1.45);
      const score = -Math.log(Math.max(1e-6, rng())) / weight;
      return { lane, score };
    })
    .sort((a, b) => a.score - b.score)
    .map((x) => x.lane);
}

/** 量をそろえるときの揺らぎ（ノーツ数） */
const EVEN_KEYS_JITTER = 3;

// 4小節周期の緩急ウェーブ（実譜面のように回復と瞬間発狂のメリハリを演出）
const MEASURE_WAVE = [0.84, 0.96, 1.04, 1.18];

function resolveSoflanMeasureBpm(
  config: GeneratorConfig,
  localMeasureIndex: number,
  blockMeasures: number
): number {
  const minB = Math.min(config.soflanMinBpm, config.soflanMaxBpm);
  const maxB = Math.max(config.soflanMinBpm, config.soflanMaxBpm);
  const span = Math.max(1, maxB - minB);

  if (config.soflanType === 'step-up') {
    const cycle = 12;
    const pos = localMeasureIndex % cycle;
    if (pos < 8) {
      const ratio = pos / 7;
      return Math.round((minB + span * ratio) / 5) * 5;
    }
    return maxB;
  }

  if (config.soflanType === 'rapid-ramp') {
    const cycle = 8;
    const pos = localMeasureIndex % cycle;
    if (pos < 5) {
      const ratio = pos / 4;
      return Math.round(minB + span * ratio);
    }
    return maxB;
  }

  const half = Math.max(2, Math.min(4, Math.floor(blockMeasures / 2) || 2));
  return Math.floor(localMeasureIndex / half) % 2 === 0 ? minB : maxB;
}

function buildRensaraMeasureOffsets(
  rhythmMode: ScratchRhythmMode,
  measureIdx: number,
  rng: () => number
): number[] {
  const offsets: number[] = [];

  const pushGrid = (startBeat: number, durationBeats: number, perBeat: number, skipProb = 0) => {
    const count = Math.round(durationBeats * perBeat);
    for (let i = 0; i < count; i++) {
      if (i > 0 && skipProb > 0 && rng() < skipProb) continue;
      offsets.push(startBeat + i / perBeat);
    }
  };

  if (rhythmMode === '16') {
    const pattern = Math.floor(rng() * 3);
    if (pattern === 0) {
      pushGrid(0, 1.75, 4);
      pushGrid(2, 1.25, 4);
      offsets.push(3.5);
    } else if (pattern === 1) {
      pushGrid(0, 0.75, 4);
      pushGrid(1, 0.75, 4);
      pushGrid(2, 1.25, 4);
      offsets.push(3.5);
    } else {
      pushGrid(0, 4, 4, 0.14);
    }
    return offsets;
  }

  if (rhythmMode === '12') {
    const pattern = Math.floor(rng() * 3);
    if (pattern === 0) {
      pushGrid(0, 2, 3);
      pushGrid(2, 1, 3);
      offsets.push(3.0, 3 + 2 / 3);
    } else if (pattern === 1) {
      pushGrid(0, 4, 3, 0.1);
    } else {
      pushGrid(0, 1, 3);
      offsets.push(1.5);
      pushGrid(2, 2, 3, 0.12);
    }
    return offsets;
  }

  if (rhythmMode === '24') {
    const pattern = Math.floor(rng() * 3);
    if (pattern === 0) {
      pushGrid(0, 5 / 6, 6);
      offsets.push(1.5);
      pushGrid(2, 5 / 6, 6);
      pushGrid(3, 1, 6);
    } else if (pattern === 1) {
      pushGrid(0, 1.5, 6);
      offsets.push(2.0, 2.5);
      pushGrid(3, 0.5, 6);
      offsets.push(3.5);
    } else {
      pushGrid(0, 0.5, 6);
      pushGrid(1, 5 / 6, 6);
      pushGrid(2, 7 / 6, 6);
      offsets.push(3.5);
    }
    return offsets;
  }

  const phrase = (measureIdx + Math.floor(rng() * 2)) % 4;
  if (phrase === 0) {
    pushGrid(0, 1.25, 4);
    pushGrid(1.5, 1.25, 4);
    pushGrid(3, 1, 6);
  } else if (phrase === 1) {
    pushGrid(0, 2, 3, 0.08);
    pushGrid(2, 1.25, 4);
    offsets.push(3.5);
  } else if (phrase === 2) {
    pushGrid(0, 2, 3);
    pushGrid(2, 1.5, 6);
  } else {
    pushGrid(0, 1.75, 4);
    pushGrid(2, 1, 3);
    pushGrid(3, 0.5, 6);
    offsets.push(3.5);
  }
  return offsets;
}

function generateChunkMeasures(
  chart: ChartData,
  startMeasureIdx: number,
  measureCount: number
): void {
  const { config, leadInBeats, bpmTimeline, notes, measureStats, _state } = chart;
  const rng = createRng((config.seed + _state.chunkIndex * 7919) >>> 0);
  _state.chunkIndex++;

  const keys = usedKeys(config);
  const keyCount = keys.length;
  const limited = keyCount < ALL_KEYS.length;
  const density = config.density * laneDensityScale(config);
  const effectiveJackGuardMs = resolveEffectiveJackGuardMs(config.sranGuardMs, config.jackMode);
  const strictFloorMs = config.jackMode === 'strict' ? effectiveJackGuardMs : 0;
  const levelMeta = getLevelMeta(config.level);
  const blockSize = config.mode === 'mix' ? config.mixBlockMeasures : Math.max(4, measureCount);
  const activeMixPool: MixableMode[] =
    config.mixModes.length > 0 ? config.mixModes : ['randa', 'stairs', 'chord'];

  const reliefStrength =
    config.reliefLevel === 'standard' ? 1.0 : config.reliefLevel === 'hard' ? 0.45 : 0.0;
  const blendRelief = (targetFactor: number): number =>
    1.0 - (1.0 - targetFactor) * reliefStrength;

  const plan: { mode: Exclude<ChartMode, 'mix'>; bpm: number; measureIdx: number }[] = [];
  for (let i = 0; i < measureCount; i++) {
    const mIdx = startMeasureIdx + i;
    const mBeat = leadInBeats + mIdx * 4;

    let mode: Exclude<ChartMode, 'mix'>;
    if (config.mode === 'mix') {
      const blockIdx = Math.floor(mIdx / blockSize);
      mode = activeMixPool[blockIdx % activeMixPool.length];
    } else {
      mode = config.mode;
    }

    const bpm =
      mode === 'soflan'
        ? resolveSoflanMeasureBpm(config, mIdx, blockSize)
        : config.bpm;

    appendBpmSegment(bpmTimeline, mBeat, bpm);
    plan.push({ mode, bpm, measureIdx: mIdx });
  }

  const endBeatLimit = leadInBeats + (startMeasureIdx + measureCount) * 4;

  const countActiveCn = (timeMs: number): number => {
    let count = 0;
    for (let lane = 1; lane <= 7; lane++) {
      if (_state.activeCnEndMs[lane] > timeMs) count++;
    }
    return count;
  };

  const getActiveCnLanes = (timeMs: number): number[] => {
    const res: number[] = [];
    for (let lane = 1; lane <= 7; lane++) {
      if (_state.activeCnEndMs[lane] > timeMs) res.push(lane);
    }
    return res;
  };

  const applyCnRelief = (rawCount: number, timeMs: number): number => {
    if (reliefStrength === 0) return rawCount;
    const active = countActiveCn(timeMs);
    if (active === 0) return rawCount;
    if (active === 1) {
      const mult = blendRelief(0.7);
      const cap = config.reliefLevel === 'standard' ? 2 : 3;
      return Math.min(cap, Math.max(0, Math.round(rawCount * mult)));
    }
    if (active === 2) {
      const mult = blendRelief(0.48);
      return Math.max(0, Math.round(rawCount * mult));
    }
    const mult = blendRelief(0.35);
    return Math.min(2, Math.max(0, Math.round(rawCount * mult)));
  };

  const canPlaceLane = (lane: number, timeMs: number, guardMs: number): boolean => {
    const appliedGuard = lane === 0 ? guardMs : Math.max(guardMs, strictFloorMs);
    return timeMs - _state.lastLaneEndMs[lane] >= appliedGuard;
  };

  const tryPlaceExplicitCn = (
    beat: number,
    lane: number,
    lengthBeats: number,
    guardMs: number
  ): boolean => {
    const timeMs = beatToTimeMs(bpmTimeline, beat);
    if (!canPlaceLane(lane, timeMs, guardMs)) return false;

    const endBeat = Math.min(endBeatLimit, beat + lengthBeats);
    if (endBeat - beat < 0.25) return false;
    const endTimeMs = beatToTimeMs(bpmTimeline, endBeat);

    notes.push({
      id: _state.nextId++,
      t: beat,
      timeMs,
      l: lane,
      type: 1,
      end: endBeat,
      endTimeMs,
    });
    _state.lastLaneEndMs[lane] = endTimeMs;
    _state.activeCnEndMs[lane] = endTimeMs;
    return true;
  };

  const tryPlaceKeyNote = (
    beat: number,
    lane: number,
    guardMs: number,
    allowCn = true
  ): boolean => {
    const timeMs = beatToTimeMs(bpmTimeline, beat);
    if (!canPlaceLane(lane, timeMs, guardMs)) return false;

    const remainingBeats = endBeatLimit - beat;
    const shouldBeCn =
      allowCn &&
      config.cnEnabled &&
      remainingBeats >= 1.0 &&
      countActiveCn(timeMs) < 2 &&
      rng() < config.cnRate;

    if (shouldBeCn) {
      const lenCandidates = [0.5, 1.0, 1.5, 2.0].filter((l) => l <= remainingBeats);
      const cnBeats = lenCandidates[Math.floor(rng() * lenCandidates.length)] ?? 0.5;
      return tryPlaceExplicitCn(beat, lane, cnBeats, guardMs);
    }

    notes.push({
      id: _state.nextId++,
      t: beat,
      timeMs,
      l: lane,
      type: 0,
    });
    _state.lastLaneEndMs[lane] = timeMs;
    return true;
  };

  const tryPlaceScratch = (beat: number, forceProb?: number, customGuardMs?: number): boolean => {
    const prob = forceProb ?? config.scratchRate;
    if (prob <= 0) return false;
    const timeMs = beatToTimeMs(bpmTimeline, beat);
    const scratchGuard = customGuardMs ?? Math.max(config.sranGuardMs, 105);
    if (canPlaceLane(0, timeMs, scratchGuard) && rng() < prob) {
      notes.push({
        id: _state.nextId++,
        t: beat,
        timeMs,
        l: 0,
        type: 0,
      });
      _state.lastLaneEndMs[0] = timeMs;
      return true;
    }
    return false;
  };

  // 鍵盤ごとの量をそろえるときは、ここまでに少ない鍵盤ほど先に選ぶ（少しだけ揺らして単調さを避ける）
  const laneLoad = new Array<number>(8).fill(0);
  for (const n of notes) laneLoad[n.l]++;
  let counted = notes.length;
  const orderKeys = (lanes: number[]): number[] => {
    if (!config.evenKeys) return weightedOrderKeys(lanes, config.handBalance, rng);
    for (; counted < notes.length; counted++) laneLoad[notes[counted].l]++;
    return lanes
      .map((lane) => ({ lane, score: laneLoad[lane] + rng() * EVEN_KEYS_JITTER }))
      .sort((a, b) => a.score - b.score)
      .map((x) => x.lane);
  };

  const randaMaxSimul = levelMeta.randaMaxSimul;

  let prevLanes = new Set<number>(_state.prevLanes);
  let prevEmptyLanes = new Set<number>();
  let stairsOrder = [...keys];
  let stairsIdx = 0;
  let stairsDir = 1;
  let currentAxisLanes: number[] = [keys[0]];
  let lastCnLane = keys[0];

  const startNoteIdx = notes.length;
  const laneEndBefore = [..._state.lastLaneEndMs];

  for (let i = 0; i < plan.length; i++) {
    const { mode, bpm, measureIdx } = plan[i];
    const measureStartBeat = leadInBeats + measureIdx * 4;
    const barWave = MEASURE_WAVE[measureIdx % MEASURE_WAVE.length];

    if (i === 0 || plan[i - 1].mode !== mode || measureIdx % 4 === 0) {
      stairsOrder = config.stairsRandomize ? shuffleInPlace([...keys], rng) : [...keys];
      const axisCandidates = orderKeys(keys);
      currentAxisLanes = axisCandidates.slice(0, Math.min(config.axisCount, Math.max(1, keyCount - 1)));
    }

    if (mode === 'randa' || mode === 'sran' || mode === 'soflan') {
      // 乱打系は「同時押し上限(最大5)」を守り、低BPM×高密度では24分/32分高速乱打へ自動昇格して全押し崩壊を防ぐ
      const rawSoflanFactor =
        mode === 'soflan' && bpm < chart.referenceBpm * 0.85
          ? 0.52 + 0.48 * (bpm / chart.referenceBpm)
          : 1.0;
      const soflanRelief = blendRelief(rawSoflanFactor);
      const effectiveDensity = density * barWave * soflanRelief;

      const slotsPerSec16 = (bpm / 60) * 4;
      const notesPer16th = effectiveDensity / slotsPerSec16;

      let div = 16;
      if (mode !== 'soflan') {
        if (notesPer16th > randaMaxSimul * 0.92) {
          div = 32; // 超高密度 or 低BPM高Lv -> 32分乱打へ昇格
        } else if (notesPer16th > randaMaxSimul * 0.66) {
          div = 24; // 24分高速乱打へ昇格
        }
      }

      const stepBeats = 4 / div;
      const stepSec = (stepBeats * 60) / bpm;
      const stepMs = stepSec * 1000;

      // Stella上位(Lv.9+)では「微縦連」や「直前隣接シフト」を混ぜて乱打の技術難度を上げる
      const microJackChance =
        config.jackMode === 'strict'
          ? mode === 'sran'
            ? 0.2
            : 0
          : config.jackMode === 'wild'
            ? 0.55
            : mode === 'sran'
              ? 0.42
              : config.level >= 13
                ? 0.24
                : config.level >= 9
                  ? 0.14
                  : 0;

      for (let s = 0; s < div; s++) {
        const beat = measureStartBeat + s * stepBeats;
        const timeMs = beatToTimeMs(bpmTimeline, beat);
        const expected = effectiveDensity * stepSec;
        const base = Math.floor(expected);
        // 1打の同時押しは必ず randaMaxSimul（最大5個）以下。6〜7個全押し化を完全防止
        const rawCount = Math.min(randaMaxSimul, base + (rng() < expected - base ? 1 : 0));
        const count = applyCnRelief(rawCount, timeMs);

        const chosen = new Set<number>();
        const allowJackThisStep = mode === 'sran' || rng() < microJackChance;

        let candidates: number[];
        if (allowJackThisStep) {
          candidates = orderKeys(keys);
        } else {
          // 非縦連優先＋高Lvでは直前レーンの隣接（±1）を優先して運指を忙しくする
          const nonPrev = keys.filter((k) => !prevLanes.has(k));
          const adjacentToPrev = nonPrev.filter(
            (k) => prevLanes.has(k - 1) || prevLanes.has(k + 1)
          );
          const farFromPrev = nonPrev.filter(
            (k) => !prevLanes.has(k - 1) && !prevLanes.has(k + 1)
          );
          const preferAdj = config.level >= 8 && rng() < 0.55;
          const orderedNonPrev = preferAdj
            ? [
                ...orderKeys(adjacentToPrev),
                ...orderKeys(farFromPrev),
              ]
            : orderKeys(nonPrev);
          // 鍵盤を絞ると直前の鍵盤しか残らないことがある。縦連になるくらいなら置かない
          candidates = limited
            ? orderedNonPrev
            : [
                ...orderedNonPrev,
                ...orderKeys(
                  keys.filter((k) => prevLanes.has(k))),
              ];
        }

        const guardMs =
          mode === 'randa' && !allowJackThisStep
            ? Math.max(Math.min(config.sranGuardMs, stepMs * 0.95), stepMs * 0.88)
            : Math.min(config.sranGuardMs, stepMs * 0.85);

        for (const lane of candidates) {
          if (chosen.size >= count) break;
          if (canPlaceLane(lane, timeMs, guardMs)) {
            if (tryPlaceKeyNote(beat, lane, guardMs)) {
              chosen.add(lane);
            }
          }
        }
        prevLanes = chosen;
        if (s % Math.max(1, Math.round(div / 8)) === 0) tryPlaceScratch(beat);
      }
    } else if (mode === 'gachi') {
      // ガチ押し（腕押しフィジカル）：縦連標準混入 ＋ 高Lvでは「空きレーン毎打移動＋アクセント7個全押し（連続禁止）」
      const div = resolveGachiDivision(bpm, config.gachiDivision, config.level);
      const stepBeats = 4 / div;
      const stepSec = (stepBeats * 60) / bpm;
      const stepMs = stepSec * 1000;

      const maxGachiSimul = Math.min(7, levelMeta.gachiMaxSimul);
      const gachiWave = 0.88 + (barWave - 0.84) * 0.72;

      for (let s = 0; s < div; s++) {
        const beat = measureStartBeat + s * stepBeats;
        const timeMs = beatToTimeMs(bpmTimeline, beat);

        const expected = density * gachiWave * stepSec;
        const accent = s % 2 === 0 ? 0.3 : -0.2;
        const spread = (rng() - 0.5) * 1.5 + accent;
        let rawCount = Math.max(1, Math.min(maxGachiSimul, keyCount, Math.round(expected + spread)));

        // Lv.14〜16 のアクセント拍（小節頭、Lv.15以上は3拍目頭も対象）で明示的に7個全押しを抽選（連続禁止）
        const isAccentBeat = s === 0 || (config.level >= 15 && s === Math.floor(div / 2));
        const prevWasFull = prevLanes.size >= 7;
        const accentSevenProb =
          config.level === 14 ? 0.14 : config.level === 15 ? 0.18 : 0.22;

        if (
          !limited &&
          maxGachiSimul >= 7 &&
          isAccentBeat &&
          !prevWasFull &&
          countActiveCn(timeMs) === 0 &&
          rng() < accentSevenProb
        ) {
          rawCount = 7;
        } else if (rawCount >= 7) {
          if (prevWasFull || rng() > 0.2) {
            rawCount = 6;
          }
        }

        const count = applyCnRelief(rawCount, timeMs);
        const chosen = new Set<number>();

        if (count === 7) {
          const fastGuard = Math.min(config.sranGuardMs, stepMs * 0.75);
          for (const lane of keys) {
            if (tryPlaceKeyNote(beat, lane, fastGuard, false)) {
              chosen.add(lane);
            }
          }
          prevEmptyLanes = new Set<number>();
        } else if (count === 5 || count === 6) {
          const gapCount = keyCount - count;
          const nonPrevGaps = keys.filter((k) => !prevEmptyLanes.has(k));
          const gapPool = [
            ...shuffleInPlace([...nonPrevGaps], rng),
            ...shuffleInPlace(
              keys.filter((k) => prevEmptyLanes.has(k)),
              rng
            ),
          ];
          const chosenGaps = new Set<number>(gapPool.slice(0, gapCount));
          const targetKeys = keys.filter((k) => !chosenGaps.has(k));
          const fastGuard = Math.min(config.sranGuardMs, stepMs * 0.75);

          for (const lane of targetKeys) {
            if (tryPlaceKeyNote(beat, lane, fastGuard)) {
              chosen.add(lane);
            }
          }
          prevEmptyLanes = chosenGaps;
        } else {
          const guardMs = config.gachiSran
            ? Math.min(config.sranGuardMs, stepMs * 0.78)
            : Math.max(config.sranGuardMs, stepMs * 1.05);

          const candidates = config.gachiSran
            ? orderKeys(keys)
            : [
                ...orderKeys(
                  keys.filter((k) => !prevLanes.has(k))),
                ...orderKeys(
                  keys.filter((k) => prevLanes.has(k))),
              ];

          for (const lane of candidates) {
            if (chosen.size >= count) break;
            if (tryPlaceKeyNote(beat, lane, guardMs)) {
              chosen.add(lane);
            }
          }
          if (chosen.size < count) {
            for (const lane of candidates) {
              if (chosen.size >= count) break;
              if (chosen.has(lane)) continue;
              if (tryPlaceKeyNote(beat, lane, stepMs * 0.75)) {
                chosen.add(lane);
              }
            }
          }
          prevEmptyLanes = new Set(keys.filter((k) => !chosen.has(k)));
        }

        prevLanes = chosen;
        if (s % 2 === 0) tryPlaceScratch(beat);
      }
    } else if (mode === 'chord') {
      // 同時押し（認識力・視力検査特化）：中速8分主体・非縦連優先・最大6個（全押し禁止）
      const stepBeats = 0.5;
      const stepSec = (stepBeats * 60) / bpm;

      for (let s = 0; s < 8; s++) {
        const beat = measureStartBeat + s * stepBeats;
        const timeMs = beatToTimeMs(bpmTimeline, beat);
        if (s % 2 === 1 && rng() > 0.82) continue;

        const jitter = (rng() - 0.5) * 1.4;
        const rawCount = Math.min(
          keyCount,
          Math.max(2, Math.min(6, Math.round(config.chordAvgCount + jitter)))
        );
        const count = applyCnRelief(rawCount, timeMs);

        const chosen = new Set<number>();
        const guardMs = Math.max(config.sranGuardMs, stepSec * 1000 * 0.85);
        const candidates = [
          ...orderKeys(
            keys.filter((k) => !prevLanes.has(k))),
          ...orderKeys(
            keys.filter((k) => prevLanes.has(k))),
        ];

        for (const lane of candidates) {
          if (chosen.size >= count) break;
          if (tryPlaceKeyNote(beat, lane, guardMs)) {
            chosen.add(lane);
          }
        }
        prevLanes = chosen;
        tryPlaceScratch(beat);
      }
    } else if (mode === 'cn') {
      const lv = config.level;
      const stepBeats = 0.25;
      const stepSec = (stepBeats * 60) / bpm;

      const maxHolds = lv <= 3 ? 1 : Math.min(config.cnMaxHolds, lv <= 8 ? 2 : 3);
      const restGapBeats = lv <= 2 ? 1.0 : lv <= 4 ? 0.5 : lv <= 7 ? 0.25 : 0;
      const restGapMs = (restGapBeats * 60_000) / bpm;

      const effectiveStyle =
        lv <= 2
          ? 'hold-and-tap'
          : config.cnStyle === 'mixed'
            ? Math.floor(measureIdx / 2) % 2 === 0
              ? 'hold-and-tap'
              : 'complex-swap'
            : config.cnStyle;

      if (effectiveStyle === 'hold-and-tap') {
        const refillStepMod = lv <= 3 ? 4 : 2;
        for (let s = 0; s < 16; s++) {
          const beat = measureStartBeat + s * stepBeats;
          const timeMs = beatToTimeMs(bpmTimeline, beat);
          const cnGuardMs = Math.max(config.sranGuardMs, stepSec * 1000 * 1.1, restGapMs);

          if (s % refillStepMod === 0) {
            let active = countActiveCn(timeMs);
            if (active < maxHolds) {
              const pool =
                lv <= 3
                  ? [1, 7, 2, 6, 3, 5, 4].filter((k) => keys.includes(k) && canPlaceLane(k, timeMs, cnGuardMs))
                  : orderKeys(
                      keys.filter((k) => canPlaceLane(k, timeMs, cnGuardMs)));
              const candidates = lv <= 3 ? shuffleInPlace(pool.slice(0, 4), rng) : pool;
              for (const lane of candidates) {
                if (active >= maxHolds) break;
                const lengths =
                  lv <= 2 ? [2.0, 3.0] : lv <= 4 ? [1.5, 2.0, 3.0] : [1.5, 2.0, 2.5, 3.0];
                const len = lengths[Math.floor(rng() * lengths.length)];
                if (tryPlaceExplicitCn(beat, lane, len, cnGuardMs)) {
                  active++;
                  lastCnLane = lane;
                }
              }
            }
          }

          if (lv <= 2 && s % 2 === 1 && rng() > 0.2) continue;

          const activeCnLanes = getActiveCnLanes(timeMs);
          let freeKeys = keys.filter(
            (k) => _state.activeCnEndMs[k] <= timeMs && canPlaceLane(k, timeMs, config.sranGuardMs)
          );

          if (activeCnLanes.length === 1 && (lv <= 2 || (lv === 3 && rng() < 0.7))) {
            const holdLane = activeCnLanes[0];
            const separated = freeKeys.filter((k) => (holdLane <= 3 ? k >= 4 : k <= 4));
            if (separated.length > 0) freeKeys = separated;
          }

          if (freeKeys.length > 0) {
            const holdReliefBase =
              lv <= 3 ? 0.65 : maxHolds === 1 ? 0.78 : maxHolds === 2 ? 0.62 : 0.48;
            const mult = blendRelief(holdReliefBase);
            const expected = density * barWave * mult * stepSec;
            const base = Math.floor(expected);
            const maxTaps =
              lv <= 2
                ? 1
                : config.reliefLevel === 'none'
                  ? Math.min(4, freeKeys.length)
                  : Math.min(freeKeys.length, Math.max(1, 4 - maxHolds));
            const tapCount = Math.min(maxTaps, base + (rng() < expected - base ? 1 : 0));

            const orderedFree = [
              ...orderKeys(
                freeKeys.filter((k) => !prevLanes.has(k))),
              ...orderKeys(
                freeKeys.filter((k) => prevLanes.has(k))),
            ];
            const chosen = new Set<number>();
            for (const lane of orderedFree) {
              if (chosen.size >= tapCount) break;
              if (
                tryPlaceKeyNote(
                  beat,
                  lane,
                  Math.min(config.sranGuardMs, stepSec * 1000 * 0.9),
                  false
                )
              ) {
                chosen.add(lane);
              }
            }
            prevLanes = chosen;
          }
          if (s % 4 === 0) tryPlaceScratch(beat);
        }
      } else {
        const swapMod = lv <= 5 ? 4 : 2;
        for (let s = 0; s < 16; s++) {
          const beat = measureStartBeat + s * stepBeats;
          const timeMs = beatToTimeMs(bpmTimeline, beat);
          const cnGuardMs = Math.max(config.sranGuardMs, stepSec * 1000 * 0.95, restGapMs);

          const shouldTrySwap =
            s % swapMod === 0 || (lv >= 10 && density >= 26 && rng() < 0.28);
          if (shouldTrySwap) {
            let active = countActiveCn(timeMs);
            const swapTarget = Math.min(3, Math.max(1, maxHolds));
            if (active < swapTarget) {
              const available = keys.filter((k) => canPlaceLane(k, timeMs, cnGuardMs));
              const otherHand = orderKeys(
                available.filter((k) => (lastCnLane <= 3 ? k >= 4 : k <= 3)));
              const sameHand = orderKeys(
                available.filter((k) => (lastCnLane <= 3 ? k <= 3 : k >= 4)));
              const candidates = [...otherHand, ...sameHand];

              for (const lane of candidates) {
                if (active >= swapTarget) break;
                const lengths =
                  lv <= 5 ? [1.0, 1.5, 2.0] : [0.5, 0.75, 1.0, 1.25];
                const len = lengths[Math.floor(rng() * lengths.length)];
                if (tryPlaceExplicitCn(beat, lane, len, cnGuardMs)) {
                  active++;
                  lastCnLane = lane;
                  if (rng() < 0.72) break;
                }
              }
            }
          }

          const freeKeys = keys.filter(
            (k) => _state.activeCnEndMs[k] <= timeMs && canPlaceLane(k, timeMs, config.sranGuardMs)
          );
          if (freeKeys.length > 0 && !(lv <= 3 && s % 2 === 1)) {
            const swapTapMult = blendRelief(lv <= 5 ? 0.35 : 0.5);
            const expected = density * barWave * swapTapMult * stepSec;
            const maxTaps =
              config.reliefLevel === 'none' ? Math.min(4, freeKeys.length) : lv <= 5 ? 1 : 2;
            const tapCount = Math.min(
              maxTaps,
              freeKeys.length,
              Math.floor(expected) + (rng() < expected % 1 ? 1 : 0)
            );
            const candidates = orderKeys(freeKeys);
            const chosen = new Set<number>();
            for (const lane of candidates) {
              if (chosen.size >= tapCount) break;
              if (tryPlaceKeyNote(beat, lane, cnGuardMs, false)) {
                chosen.add(lane);
              }
            }
            prevLanes = chosen;
          }
          if (s % 4 === 0) tryPlaceScratch(beat);
        }
      }
    } else if (mode === 'drill') {
      const isMirroredBar = config.drillMirrorAlternate && Math.floor(measureIdx / 2) % 2 === 1;
      const mapDrillLane = (lane: number): number => {
        if (lane === 0) return 0;
        return keys[((isMirroredBar ? 8 - lane : lane) - 1) % keyCount];
      };

      const lv = config.level;
      const pat = config.drillPattern;

      if (pat === 'double-trill') {
        const pairs: [number[], number[]][] = [
          [[1, 3], [2, 4]],
          [[3, 5], [4, 6]],
          [[5, 7], [4, 6]],
          [[1, 5], [2, 6]],
        ];
        const [a, b] = pairs[Math.floor(measureIdx / 2) % pairs.length];
        const div = lv <= 1 ? 8 : lv >= 12 ? 24 : 16;
        const stepB = 4 / div;
        for (let s = 0; s < div; s++) {
          const beat = measureStartBeat + s * stepB;
          const group = s % 2 === 0 ? a : b;
          for (const lane of group) {
            tryPlaceKeyNote(beat, mapDrillLane(lane), 20, false);
          }
          if (lv >= 8 && s % 2 === 0) {
            const extra = mapDrillLane(group[0] <= 3 ? 7 : 1);
            tryPlaceKeyNote(beat, extra, 20, false);
          }
          if (lv >= 13 && s % 2 === 1) {
            const extra2 = mapDrillLane(group[0] <= 3 ? 6 : 2);
            tryPlaceKeyNote(beat, extra2, 20, false);
          }
        }
      } else if (pat === 'denim') {
        const div = lv <= 1 ? 8 : 16;
        const stepB = 4 / div;
        const whiteGroup = lv <= 2 ? [1, 3, 5] : [1, 3, 5, 7];
        const blueGroup = lv <= 2 ? [2, 4] : [2, 4, 6];
        for (let s = 0; s < div; s++) {
          const beat = measureStartBeat + s * stepB;
          const group = s % 2 === 0 ? whiteGroup : blueGroup;
          for (const lane of group) {
            tryPlaceKeyNote(beat, mapDrillLane(lane), 20, false);
          }
          if (s % 4 === 0) tryPlaceScratch(beat);
        }
      } else if (pat === 'adjacent') {
        const seq: number[][] = [
          [1, 2],
          [3, 4],
          [5, 6],
          [6, 7],
          [4, 5],
          [2, 3],
          [1, 2, 5],
          [3, 4, 7],
        ];
        const div = lv <= 2 ? 8 : 16;
        const stepB = 4 / div;
        for (let s = 0; s < div; s++) {
          const beat = measureStartBeat + s * stepB;
          const chord = seq[(s + measureIdx) % seq.length];
          for (const lane of chord) {
            tryPlaceKeyNote(beat, mapDrillLane(lane), 20, false);
          }
          if (lv >= 9 && s % 2 === 0) {
            const extra = ((chord[0] + 3) % 7) + 1;
            tryPlaceKeyNote(beat, mapDrillLane(extra), 20, false);
          }
        }
      } else if (pat === 'double-stairs') {
        const seq = [1, 2, 3, 4, 5, 6, 7, 6, 5, 4, 3, 2];
        const div = lv <= 2 ? 16 : lv >= 11 ? 24 : 16;
        const stepB = 4 / div;
        for (let s = 0; s < div; s++) {
          const beat = measureStartBeat + s * stepB;
          const l1 = seq[(s + measureIdx * 2) % seq.length];
          const l2 = ((l1 + 2) % 7) + 1;
          tryPlaceKeyNote(beat, mapDrillLane(l1), 20, false);
          if (lv >= 4) tryPlaceKeyNote(beat, mapDrillLane(l2), 20, false);
          if (lv >= 12 && s % 2 === 0) {
            tryPlaceKeyNote(beat, mapDrillLane(((l1 + 4) % 7) + 1), 20, false);
          }
        }
      } else if (pat === 'onehand-drill') {
        const subPattern = measureIdx % 2 === 0 ? [1, 2, 3, 4, 3, 2] : [1, 3, 2, 4, 1, 2, 3, 4];
        const div = lv <= 1 ? 8 : lv >= 11 ? 24 : 16;
        const stepB = 4 / div;
        for (let s = 0; s < div; s++) {
          const beat = measureStartBeat + s * stepB;
          const lane = subPattern[s % subPattern.length];
          tryPlaceKeyNote(beat, mapDrillLane(lane), 20, false);
          if (lv >= 5 && s % 4 === 0) {
            tryPlaceKeyNote(beat, mapDrillLane(7), 20, false);
          }
          if (lv >= 12 && s % 4 === 2) {
            tryPlaceKeyNote(beat, mapDrillLane(6), 20, false);
          }
        }
      } else if (pat === 'scratch-pattern') {
        const div = lv <= 2 ? 8 : 16;
        const stepB = 4 / div;
        const chords = [[3, 5, 7], [2, 4, 6], [1, 5, 7], [2, 6]];
        for (let s = 0; s < div; s++) {
          const beat = measureStartBeat + s * stepB;
          const onScratch = lv <= 2 ? s % 2 === 0 : s % 2 === 0 || s % 8 === 7;
          if (onScratch) tryPlaceScratch(beat, 1.0, 32);
          if (s % 2 === 0) {
            const chord = chords[(s / 2 + measureIdx) % chords.length];
            const maxC = lv <= 2 ? 2 : chord.length;
            for (let c = 0; c < maxC; c++) {
              tryPlaceKeyNote(beat, mapDrillLane(chord[c]), 25, false);
            }
          } else if (lv >= 5) {
            tryPlaceKeyNote(beat, mapDrillLane(4 + (s % 4)), 25, false);
          }
        }
      } else if (pat === 'jack-pattern') {
        const jackLane = 1 + ((measureIdx * 2) % 7);
        const div = lv <= 2 ? 8 : 16;
        const stepB = 4 / div;
        for (let s = 0; s < div; s++) {
          const beat = measureStartBeat + s * stepB;
          const inJack = s % 4 < (lv >= 7 ? 3 : 2);
          if (inJack) {
            tryPlaceKeyNote(beat, mapDrillLane(jackLane), 20, false);
          }
          if (s % 2 === 0 || lv >= 10) {
            const trashLane = ((jackLane + 2 + (s % 4)) % 7) + 1;
            tryPlaceKeyNote(beat, mapDrillLane(trashLane), 20, false);
          }
          if (lv >= 13 && s % 2 === 0) {
            const trash2 = ((jackLane + 4 + (s % 3)) % 7) + 1;
            tryPlaceKeyNote(beat, mapDrillLane(trash2), 20, false);
          }
        }
      } else if (pat === 'cn-stairs') {
        const hold1 = mapDrillLane(1);
        const hold2 = mapDrillLane(7);
        tryPlaceExplicitCn(measureStartBeat, hold1, 1.75, 25);
        tryPlaceExplicitCn(measureStartBeat + 2.0, hold2, 1.75, 25);

        const div = lv <= 2 ? 8 : 16;
        const stepB = 4 / div;
        const stairsA = [2, 3, 4, 5, 6, 7, 6, 5];
        const stairsB = [6, 5, 4, 3, 2, 1, 2, 3];
        for (let s = 0; s < div; s++) {
          const beat = measureStartBeat + s * stepB;
          const inFirstHalf = s < div / 2;
          const seq = inFirstHalf ? stairsA : stairsB;
          const target = mapDrillLane(seq[s % seq.length]);
          if (_state.activeCnEndMs[target] <= beatToTimeMs(bpmTimeline, beat)) {
            tryPlaceKeyNote(beat, target, 20, false);
          }
        }
      }
    } else if (mode === 'scratch') {
      const isRensara = config.scratchStyle === 'rensara';
      const scratchBeatSet: number[] = [];

      if (isRensara) {
        const offsets = buildRensaraMeasureOffsets(config.scratchRhythm, measureIdx, rng);
        for (const off of offsets) {
          const beat = measureStartBeat + off;
          if (tryPlaceScratch(beat, 1.0, 28)) {
            scratchBeatSet.push(beat);
          }
        }
      } else {
        const subDiv =
          config.scratchRhythm === '12'
            ? 12
            : config.scratchRhythm === '24'
              ? 24
              : config.scratchRhythm === 'musical-mix' && measureIdx % 2 === 1
                ? 12
                : 16;
        const stepB = 4 / subDiv;
        let burstRemain = 0;

        for (let s = 0; s < subDiv; s++) {
          const beat = measureStartBeat + s * stepB;
          if (burstRemain > 0) {
            if (tryPlaceScratch(beat, 1.0, 30)) scratchBeatSet.push(beat);
            burstRemain--;
          } else if (s % 2 === 0) {
            const prob = s % 4 === 2 ? 0.62 : 0.4;
            if (tryPlaceScratch(beat, prob, 38)) {
              scratchBeatSet.push(beat);
              if (rng() < 0.28) burstRemain = rng() < 0.65 ? 1 : 2;
            }
          }
        }
      }

      const keyStepBeats = 0.25;
      const keyStepSec = (keyStepBeats * 60) / bpm;

      for (let s = 0; s < 16; s++) {
        const beat = measureStartBeat + s * keyStepBeats;
        const timeMs = beatToTimeMs(bpmTimeline, beat);

        let nearbyScratches = 0;
        for (const sb of scratchBeatSet) {
          if (Math.abs(sb - beat) <= 0.26) nearbyScratches++;
        }

        const rawRelief = isRensara
          ? nearbyScratches >= 2
            ? 0.28
            : nearbyScratches === 1
              ? 0.48
              : 0.78
          : nearbyScratches >= 1
            ? 0.68
            : 0.94;
        const scratchRelief = blendRelief(rawRelief);

        const expected = density * barWave * scratchRelief * keyStepSec;
        const base = Math.floor(expected);
        const maxKeys =
          config.reliefLevel === 'none'
            ? Math.min(4, randaMaxSimul)
            : isRensara && nearbyScratches >= 1
              ? config.reliefLevel === 'standard'
                ? 1
                : 2
              : Math.min(3, randaMaxSimul);

        const rawCount = Math.min(maxKeys, base + (rng() < expected - base ? 1 : 0));
        const count = applyCnRelief(rawCount, timeMs);

        const chosen = new Set<number>();
        const candidates = [
          ...orderKeys(
            keys.filter((k) => !prevLanes.has(k))),
          ...orderKeys(
            keys.filter((k) => prevLanes.has(k))),
        ];

        for (const lane of candidates) {
          if (chosen.size >= count) break;
          if (
            tryPlaceKeyNote(beat, lane, Math.min(config.sranGuardMs, keyStepSec * 1000 * 0.9))
          ) {
            chosen.add(lane);
          }
        }
        prevLanes = chosen;
      }
    } else if (mode === 'stairs') {
      const div: number =
        config.stairsDivision === 'mix'
          ? measureIdx % 2 === 0
            ? 16
            : 24
          : config.stairsDivision;
      const stepBeats = 4 / div;
      const stepSec = (stepBeats * 60) / bpm;

      for (let s = 0; s < div; s++) {
        const beat = measureStartBeat + s * stepBeats;
        const timeMs = beatToTimeMs(bpmTimeline, beat);
        const expected = density * barWave * stepSec;
        // 階段特性を保つため最大でも3重階段（高Lv）まで
        const maxStairSimul = config.level >= 12 ? 3 : config.level >= 6 ? 2 : 1;
        const rawCount = Math.max(
          1,
          Math.min(maxStairSimul, Math.floor(expected) + (rng() < expected % 1 ? 1 : 0))
        );
        const count = applyCnRelief(rawCount, timeMs);

        const offsets = [0, 3, 5];
        const lanes = new Set(
          offsets.slice(0, count).map((o) => stairsOrder[(stairsIdx + o) % keyCount])
        );
        for (const lane of lanes) {
          tryPlaceKeyNote(
            beat,
            lane,
            Math.min(config.sranGuardMs, stepSec * 1000 * 0.85)
          );
        }

        if (config.stairsTurn && keyCount > 1) {
          if (stairsIdx === keyCount - 1) stairsDir = -1;
          else if (stairsIdx === 0) stairsDir = 1;
          stairsIdx += stairsDir;
        } else {
          stairsIdx = (stairsIdx + 1) % keyCount;
        }

        if (s % Math.max(1, Math.round(div / 8)) === 0) {
          tryPlaceScratch(beat);
        }
      }
    } else if (mode === 'zure') {
      const stepBeats = 0.25;
      const stepSec = (stepBeats * 60) / bpm;
      const microBeat = 4 / config.zureDivision;

      for (let s = 0; s < 16; s++) {
        const beat = measureStartBeat + s * stepBeats;
        const timeMs = beatToTimeMs(bpmTimeline, beat);
        const expected = density * barWave * stepSec;
        const base = Math.floor(expected);
        const rawCount = Math.min(
          Math.min(4, randaMaxSimul),
          Math.max(1, base + (rng() < expected - base ? 1 : 0))
        );
        const count = applyCnRelief(rawCount, timeMs);

        if (rng() < config.zureRate && count >= 1) {
          const burstLen = Math.min(keyCount, rng() < 0.45 ? 3 : 2);
          const start = Math.floor(rng() * (keyCount + 1 - burstLen));
          const dir = rng() < 0.5 ? 1 : -1;
          for (let b = 0; b < burstLen; b++) {
            const targetBeat = beat + b * microBeat;
            if (targetBeat < measureStartBeat + 4) {
              const lane = keys[dir === 1 ? start + b : start + (burstLen - 1 - b)];
              tryPlaceKeyNote(targetBeat, lane, config.sranGuardMs, false);
            }
          }
          if (s % 2 === 0) tryPlaceScratch(beat);
          continue;
        }

        const chosen = new Set<number>();
        const candidates = [
          ...orderKeys(
            keys.filter((k) => !prevLanes.has(k))),
          ...orderKeys(
            keys.filter((k) => prevLanes.has(k))),
        ];
        for (const lane of candidates) {
          if (chosen.size >= count) break;
          const jitter = chosen.size > 0 && rng() < config.zureRate * 0.6 ? microBeat : 0;
          const targetBeat = beat + jitter;
          if (targetBeat < measureStartBeat + 4) {
            if (tryPlaceKeyNote(targetBeat, lane, config.sranGuardMs)) {
              chosen.add(lane);
            }
          }
        }
        prevLanes = chosen;
        if (s % 2 === 0) tryPlaceScratch(beat);
      }
    } else if (mode === 'axis') {
      const stepBeats = 0.25;
      const stepSec = (stepBeats * 60) / bpm;
      const useTrillBar = rng() < config.axisTrillRate;

      if (useTrillBar) {
        const whites = keys.filter((k) => k % 2 === 1);
        const blues = keys.filter((k) => k % 2 === 0);
        const isDenim = rng() < 0.45 && whites.length > 0 && blues.length > 0;
        const groupSize = Math.max(1, Math.min(2, Math.floor(keyCount / 2)));
        const groupA = isDenim ? whites : shuffleInPlace([...keys], rng).slice(0, groupSize);
        const groupB = isDenim
          ? blues
          : shuffleInPlace(keys.filter((k) => !groupA.includes(k)), rng).slice(0, 2);

        for (let s = 0; s < 16; s++) {
          const beat = measureStartBeat + s * stepBeats;
          const timeMs = beatToTimeMs(bpmTimeline, beat);
          const group = s % 2 === 0 ? groupA : groupB;
          const rawMax = Math.max(
            1,
            Math.min(group.length, Math.round(density * barWave * stepSec))
          );
          const maxN = applyCnRelief(rawMax, timeMs);
          for (let g = 0; g < Math.min(maxN, group.length); g++) {
            tryPlaceKeyNote(beat, group[g], config.sranGuardMs, false);
          }
          if (s % 4 === 0) tryPlaceScratch(beat);
        }
      } else {
        const axisStepMod = config.axisDivision === 8 ? 2 : 1;
        const freeKeys = keys.filter((k) => !currentAxisLanes.includes(k));
        for (let s = 0; s < 16; s++) {
          const beat = measureStartBeat + s * stepBeats;
          const timeMs = beatToTimeMs(bpmTimeline, beat);
          const chosen = new Set<number>();

          if (s % axisStepMod === 0) {
            for (const ax of currentAxisLanes) {
              if (tryPlaceKeyNote(beat, ax, config.sranGuardMs, false)) {
                chosen.add(ax);
              }
            }
          }

          const expected = density * barWave * stepSec;
          const rawTotal = Math.min(
            randaMaxSimul,
            Math.floor(expected) + (rng() < expected % 1 ? 1 : 0)
          );
          const targetTotal = applyCnRelief(rawTotal, timeMs);
          const candidates = orderKeys(freeKeys);
          for (const lane of candidates) {
            if (chosen.size >= targetTotal) break;
            if (tryPlaceKeyNote(beat, lane, config.sranGuardMs)) {
              chosen.add(lane);
            }
          }
          prevLanes = chosen;
          if (s % 2 === 0) tryPlaceScratch(beat);
        }
      }
    }
  }

  _state.prevLanes = Array.from(prevLanes);

  let newSlice = notes.slice(startNoteIdx);
  if (config.scratchKeys) {
    newSlice = applyScratchKeys(newSlice, config, {
      guardMs: effectiveJackGuardMs,
      laneEndMs: laneEndBefore,
      nextId: () => _state.nextId++,
    });
    _state.lastLaneEndMs = laneEndBefore;
    for (const n of newSlice) {
      _state.lastLaneEndMs[n.l] = Math.max(_state.lastLaneEndMs[n.l], n.endTimeMs ?? n.timeMs);
    }
  }
  newSlice.sort((a, b) => (a.timeMs !== b.timeMs ? a.timeMs - b.timeMs : a.l - b.l));
  notes.length = startNoteIdx + newSlice.length;
  for (let i = 0; i < newSlice.length; i++) {
    notes[startNoteIdx + i] = newSlice[i];
  }

  const newStats: MeasureStat[] = plan.map((p) => ({
    measure: p.measureIdx + 1,
    normal: 0,
    cn: 0,
    scratch: 0,
    total: 0,
    mode: p.mode,
    bpm: p.bpm,
  }));

  for (const note of newSlice) {
    const localIdx = Math.floor((note.t - leadInBeats) / 4) - startMeasureIdx;
    if (localIdx < 0 || localIdx >= newStats.length) continue;
    const stat = newStats[localIdx];
    if (note.l === 0) stat.scratch++;
    else if (note.type === 1) stat.cn++;
    else stat.normal++;
    stat.total++;
  }

  measureStats.push(...newStats);
  chart.totalMeasures = startMeasureIdx + measureCount;
  chart.totalDurationMs = beatToTimeMs(bpmTimeline, leadInBeats + chart.totalMeasures * 4 + 2);
}

export function generateChart(rawConfig: GeneratorConfig): ChartData {
  const measures = rawConfig.infinite
    ? 32
    : Math.max(4, Math.min(1024, Math.round(rawConfig.measures)));
  const bpm = Math.max(60, Math.min(360, Math.round(rawConfig.bpm)));
  const soflanMinBpm = Math.max(40, Math.min(360, Math.round(rawConfig.soflanMinBpm)));
  const soflanMaxBpm = Math.max(40, Math.min(360, Math.round(rawConfig.soflanMaxBpm)));

  const config: GeneratorConfig = {
    ...rawConfig,
    measures: rawConfig.infinite ? rawConfig.measures : measures,
    bpm,
    soflanMinBpm,
    soflanMaxBpm,
  };

  const leadInBeats = 4;
  const usesSoflan =
    config.mode === 'soflan' ||
    (config.mode === 'mix' && config.mixModes.includes('soflan'));
  const referenceBpm = usesSoflan ? Math.max(soflanMinBpm, soflanMaxBpm) : bpm;
  const initialBpm =
    config.mode === 'soflan'
      ? resolveSoflanMeasureBpm(config, 0, measures)
      : bpm;

  const chart: ChartData = {
    config,
    leadInBeats,
    referenceBpm,
    bpmTimeline: [{ beat: 0, bpm: initialBpm, timeMs: 0 }],
    notes: [],
    measureStats: [],
    totalMeasures: 0,
    totalDurationMs: 0,
    _state: {
      nextId: 1,
      chunkIndex: 0,
      lastLaneEndMs: new Array<number>(8).fill(-1e9),
      activeCnEndMs: new Array<number>(8).fill(-1e9),
      prevLanes: [],
    },
  };

  generateChunkMeasures(chart, 0, measures);
  return chart;
}

export function appendInfiniteMeasures(
  chart: ChartData,
  extraMeasures = 16,
  processor?: PlacementProcessor
): void {
  const prevNoteLen = chart.notes.length;
  const prevStatLen = chart.measureStats.length;
  generateChunkMeasures(chart, chart.totalMeasures, extraMeasures);

  if (processor) {
    const addedRaw = chart.notes.slice(prevNoteLen);
    const transformed = processor.process(addedRaw);
    chart.notes.splice(prevNoteLen, addedRaw.length, ...transformed);

    const addedStats = chart.measureStats.slice(prevStatLen);
    for (const st of addedStats) {
      st.normal = 0;
      st.cn = 0;
      st.scratch = 0;
      st.total = 0;
    }
    for (const n of transformed) {
      const idx = Math.floor((n.t - chart.leadInBeats) / 4) - prevStatLen;
      if (idx < 0 || idx >= addedStats.length) continue;
      const st = addedStats[idx];
      if (n.l === 0) st.scratch++;
      else if (n.type === 1) st.cn++;
      else st.normal++;
      st.total++;
    }
  }
}
