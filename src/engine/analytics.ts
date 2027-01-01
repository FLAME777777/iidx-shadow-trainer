import { isGaugeType } from './gaugeShift';
import { isJudgeTiming } from './judge';
import { MIXABLE_MODE_LABELS, applyLevelScaling } from './generator';
import { storageKey } from './identity';
import { RATE_MAX, RATE_MIN } from './limits';
import { DEFAULT_GENERATOR_CONFIG } from './share';
import type {
  AnalyticsProfile,
  ChartMode,
  ClearLamp,
  CountermeasureLaunchSpec,
  DifficultyLevel,
  GaugeType,
  GeneratorConfig,
  ModeAnalyticsRow,
  PlacementOption,
  PlayHistoryEntry,
  WeaknessMenuItem,
} from './types';
import { storage } from '../platform/storage';

const PLAY_HISTORY_KEY = storageKey('play-history-v1');
const MAX_HISTORY_ENTRIES = 300;

export const ALL_CHART_MODES: ChartMode[] = [
  'randa',
  'stairs',
  'gachi',
  'chord',
  'scratch',
  'cn',
  'sran',
  'zure',
  'soflan',
  'axis',
  'drill',
  'mix',
];

const VALID_LAMPS: ClearLamp[] = [
  'FULL COMBO',
  'EX-HARD CLEAR',
  'HARD CLEAR',
  'CLEAR',
  'EASY CLEAR',
  'ASSIST CLEAR',
  'FAILED',
  'PRACTICE',
];

const VALID_DJ_LEVELS: PlayHistoryEntry['djLevel'][] = [
  'AAA',
  'AA',
  'A',
  'B',
  'C',
  'D',
  'E',
  'F',
];

export function getChartModeLabel(mode: ChartMode): string {
  return mode === 'mix' ? '総合Mix' : MIXABLE_MODE_LABELS[mode];
}

// 操作説明書 第8章「悩み・弱点別 おすすめ練習メニュー7選」のワンクリック起動定義
export const WEAKNESS_MENUS: WeaknessMenuItem[] = [
  {
    id: 'wm-randa-basic',
    title: '1. ☆12 地力入門（重乱打）',
    subtitle: '基礎物量・脱力処理',
    recommendedText: '重乱打 × Lv.9 × 0.90x',
    guide: '左右バランス均等で脱力して叩ける速度から開始し、安定したら 1.00x・Lv.10〜11 へ段階アップします。',
    presetId: 'heavy-randa',
    level: 9,
    playbackRate: 0.9,
    placement: 'regular',
    configPatch: { handBalance: 0, measures: 32 },
  },
  {
    id: 'wm-cn-basic',
    title: '2. CN（長押し）の苦手克服',
    subtitle: '左右独立・拘束処理',
    recommendedText: 'CN拘束＋鍵盤処理 × Lv.1 × 1.00x',
    guide: 'Lv.1〜3 は1本・左右の手分離＆余白ありで基礎固め。慣れたら Lv.4 や複雑入れ替えへ進みます。',
    presetId: 'cn-hold-tap',
    level: 1,
    playbackRate: 1.0,
    placement: 'regular',
    configPatch: { measures: 32 },
  },
  {
    id: 'wm-rensara-rhythm',
    title: '3. 連皿リズム感覚の強化',
    subtitle: '規則的な16分と短い休み',
    recommendedText: '連皿（体力型） × Lv.4',
    guide: '皿音をはっきり聴きながら、同じ速さを保ちます。慣れたらレベルを上げるか、ほかの型へ進みます。',
    presetId: 'scratch-rensara-mix',
    level: 4,
    playbackRate: 1.0,
    placement: 'regular',
    configPatch: { reliefLevel: 'standard', measures: 32 },
  },
  {
    id: 'wm-gachi-gap',
    title: '4. ガチ押しの持久力',
    subtitle: '1打2鍵前後が続く腕押し',
    recommendedText: 'ガチ押し(16分) × Lv.8 × 0.95x',
    guide: 'まずは 0.95x で押し切れることを確かめ、安定したら 1.00x、次のレベルへ進みます。',
    presetId: 'gachi-16th-st',
    level: 8,
    playbackRate: 0.95,
    placement: 'regular',
    configPatch: { measures: 32 },
  },
  {
    id: 'wm-onehand-weak',
    title: '5. 弱い側・皿側の片手強化',
    subtitle: '片手階段・片手トリル独立',
    recommendedText: '片手独立ドリル × Lv.5 × 自動反転ON',
    guide: '2小節ごとに自動左右反転する設定で、左右をバランスよく鍛えます。',
    presetId: 'drill-technique',
    level: 5,
    playbackRate: 1.0,
    placement: 'regular',
    configPatch: {
      drillPattern: 'onehand-drill',
      drillMirrorAlternate: true,
      handBalance: -0.5,
      measures: 32,
    },
  },
  {
    id: 'wm-soflan-gearchange',
    title: '6. ソフラン・ギアチェン実戦',
    subtitle: '低速耐性・FHS皿チョン反射',
    recommendedText: '段階加速ソフラン × Lv.5 × 1.00x',
    guide: 'FHS ON のまま低速地帯で「START＋皿チョン」または「START 2回押し（SUD+付け外し）」を反射化します。',
    presetId: 'soflan-step',
    level: 5,
    playbackRate: 1.0,
    placement: 'regular',
    configPatch: { measures: 32 },
  },
  {
    id: 'wm-trill-adjacent',
    title: '7. 二重トリル・隣接の強化',
    subtitle: '交互認識・毎回違う配置',
    recommendedText: '二重トリルドリル × Lv.5 × H-RAN',
    guide: '定番の二重トリルに H-RAN を掛け、毎回違う配置で認識と交互処理を養います。',
    presetId: 'drill-technique',
    level: 5,
    playbackRate: 1.0,
    placement: 'h-random',
    configPatch: {
      drillPattern: 'double-trill',
      drillMirrorAlternate: true,
      measures: 32,
    },
  },
];

const MODE_DEFAULT_PRESET: Record<ChartMode, string> = {
  randa: 'heavy-randa',
  stairs: 'stairs-24',
  gachi: 'gachi-physical',
  chord: 'chord-recognition',
  scratch: 'scratch-complex',
  cn: 'cn-hold-tap',
  sran: 'sran-tateren',
  zure: 'zure-48',
  soflan: 'soflan-step',
  axis: 'axis-trill',
  drill: 'drill-technique',
  mix: 'all-mix',
};

export function buildWeaknessMenuLaunch(menu: WeaknessMenuItem): CountermeasureLaunchSpec {
  const scaled = applyLevelScaling(
    { ...DEFAULT_GENERATOR_CONFIG, measures: 32 },
    menu.level,
    menu.presetId
  );
  const config: GeneratorConfig = {
    ...scaled,
    ...(menu.configPatch ?? {}),
    level: menu.level,
  };
  return {
    title: menu.title,
    reason: menu.guide,
    presetId: menu.presetId,
    config,
    placement: menu.placement,
    playbackRate: menu.playbackRate,
  };
}

export function buildCountermeasureLaunch(
  mode: ChartMode,
  avgLevel: number | null,
  fallbackLevel: DifficultyLevel = 4,
  isWeakness = false,
  cnRange?: 'bms'
): CountermeasureLaunchSpec {
  const targetLv = Math.max(
    1,
    Math.min(16, Math.round(avgLevel ?? fallbackLevel))
  ) as DifficultyLevel;
  const presetId =
    MODE_DEFAULT_PRESET[mode];
  const scaled = applyLevelScaling(
    { ...DEFAULT_GENERATOR_CONFIG, measures: 32, ...(cnRange ? { cnRange } : {}) },
    targetLv,
    presetId
  );
  const playbackRate = isWeakness ? 0.95 : 1.0;
  const placement: PlacementOption =
    mode === 'randa' || mode === 'chord' ? 'random' : 'regular';

  return {
    title: `${getChartModeLabel(mode)} 集中対策（${cnRange ? 'BMS ' : ''}Lv.${targetLv}）`,
    reason: isWeakness
      ? `${getChartModeLabel(mode)} の平均スコア率が全系統平均より低めのため、Lv.${targetLv}・${playbackRate.toFixed(2)}x から重点補強します。`
      : `${getChartModeLabel(mode)} の標準対策譜面（Lv.${targetLv}）を生成します。`,
    presetId,
    config: { ...scaled, mode, level: targetLv, measures: 32 },
    placement,
    playbackRate,
  };
}

const VALID_MODES = new Set<string>(ALL_CHART_MODES);

export function sanitizeHistoryEntry(item: Record<string, unknown>): PlayHistoryEntry | null {
  if (typeof item.mode !== 'string' || !VALID_MODES.has(item.mode)) return null;
  const lv =
    typeof item.level === 'number' && Number.isFinite(item.level)
      ? (Math.max(1, Math.min(16, Math.round(item.level))) as DifficultyLevel)
      : (5 as DifficultyLevel);
  const rate =
    typeof item.playbackRate === 'number' && Number.isFinite(item.playbackRate)
      ? Number(Math.max(RATE_MIN, Math.min(RATE_MAX, item.playbackRate)).toFixed(2))
      : 1.0;
  const scoreRate =
    typeof item.scoreRate === 'number' && Number.isFinite(item.scoreRate)
      ? Math.max(0, Math.min(1, item.scoreRate))
      : 0;
  const missRate =
    typeof item.missRate === 'number' && Number.isFinite(item.missRate)
      ? Math.max(0, Math.min(1, item.missRate))
      : 0;
  const djLevel = VALID_DJ_LEVELS.includes(item.djLevel as PlayHistoryEntry['djLevel'])
    ? (item.djLevel as PlayHistoryEntry['djLevel'])
    : 'F';
  const clearLamp = VALID_LAMPS.includes(item.clearLamp as ClearLamp)
    ? (item.clearLamp as ClearLamp)
    : 'PRACTICE';
  const gaugeType: GaugeType =
    isGaugeType(item.gaugeType)
      ? item.gaugeType
      : 'normal';

  return {
    id: typeof item.id === 'string' ? item.id.slice(0, 40) : String(Date.now()),
    playedAt: typeof item.playedAt === 'string' ? item.playedAt : new Date().toISOString(),
    mode: item.mode as ChartMode,
    level: lv,
    bpm:
      typeof item.bpm === 'number' && Number.isFinite(item.bpm)
        ? Math.max(60, Math.min(360, Math.round(item.bpm)))
        : 180,
    playbackRate: rate,
      ...(typeof item.finalPlaybackRate === 'number' && Number.isFinite(item.finalPlaybackRate)
        ? { finalPlaybackRate: Math.max(RATE_MIN, Math.min(RATE_MAX, item.finalPlaybackRate)) }
        : {}),
    placement:
      typeof item.placement === 'string' ? (item.placement as PlacementOption) : 'regular',
    seed:
      typeof item.seed === 'number' && Number.isFinite(item.seed)
        ? Math.round(item.seed)
        : 0,
    scoreRate,
    exScore:
      typeof item.exScore === 'number' && Number.isFinite(item.exScore)
        ? Math.max(0, Math.round(item.exScore))
        : 0,
    maxPossibleEx:
      typeof item.maxPossibleEx === 'number' && Number.isFinite(item.maxPossibleEx)
        ? Math.max(2, Math.round(item.maxPossibleEx))
        : 2,
    djLevel,
    clearLamp,
    gaugeType,
    missRate,
    meanMs:
      typeof item.meanMs === 'number' && Number.isFinite(item.meanMs)
        ? Number(item.meanMs.toFixed(1))
        : null,
    sdMs:
      typeof item.sdMs === 'number' && Number.isFinite(item.sdMs)
        ? Number(item.sdMs.toFixed(1))
        : null,
    weakestLane:
      typeof item.weakestLane === 'number' &&
      Number.isInteger(item.weakestLane) &&
      item.weakestLane >= 0 &&
      item.weakestLane <= 7
        ? item.weakestLane
        : null,
    ...(isJudgeTiming(item.judgeTiming) ? { judgeTiming: item.judgeTiming } : {}),
    ...(item.cnRange === 'bms' && item.mode === 'cn' ? { cnRange: 'bms' as const } : {}),
  };
}

export function loadPlayHistory(): PlayHistoryEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = storage.getItem(PLAY_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null)
      .slice(0, MAX_HISTORY_ENTRIES)
      .map(sanitizeHistoryEntry)
      .filter((x): x is PlayHistoryEntry => x !== null);
  } catch {
    return [];
  }
}

export function savePlayHistory(entries: readonly PlayHistoryEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    storage.setItem(
      PLAY_HISTORY_KEY,
      JSON.stringify(entries.slice(0, MAX_HISTORY_ENTRIES))
    );
  } catch {
    // 無視
  }
}

export function clearPlayHistory(): void {
  if (typeof window === 'undefined') return;
  try {
    storage.removeItem(PLAY_HISTORY_KEY);
  } catch {
    // 無視
  }
}

/**
 * BPIM2風の 12系統別得意・不得意プロフィールを算出する。
 * 全プレイの総合平均スコア率を基準（0.0%）とし、各系統の平均スコア率との差（ポイント）を算出。
 * CN の BMS 範囲はレベルの物差しが違うので、別の行にし、総合平均にも入れない。
 */
export function computeAnalyticsProfile(
  history: readonly PlayHistoryEntry[]
): AnalyticsProfile {
  const totalPlays = history.length;
  const comparable = history.filter((e) => e.cnRange !== 'bms');
  const bms = history.filter((e) => e.cnRange === 'bms');
  const overallAvgScoreRate =
    comparable.length > 0
      ? comparable.reduce((sum, e) => sum + e.scoreRate, 0) / comparable.length
      : null;

  const grouped = new Map<ChartMode, PlayHistoryEntry[]>();
  for (const mode of ALL_CHART_MODES) {
    grouped.set(mode, []);
  }
  for (const entry of comparable) {
    grouped.get(entry.mode)?.push(entry);
  }

  const summarize = (mode: ChartMode, items: readonly PlayHistoryEntry[]): ModeAnalyticsRow => {
    const playCount = items.length;
    if (playCount === 0) {
      return {
        mode,
        label: getChartModeLabel(mode),
        playCount: 0,
        avgScoreRate: null,
        bestScoreRate: null,
        avgLevel: null,
        avgMissRate: null,
        avgSdMs: null,
        diffFromOverallPct: null,
        status: 'unplayed',
        confidence: 'low',
      };
    }

    const avgScoreRate = items.reduce((s, x) => s + x.scoreRate, 0) / playCount;
    const bestScoreRate = Math.max(...items.map((x) => x.scoreRate));
    const avgLevel = Number(
      (items.reduce((s, x) => s + x.level, 0) / playCount).toFixed(1)
    );
    const avgMissRate = Number(
      (items.reduce((s, x) => s + x.missRate, 0) / playCount).toFixed(4)
    );
    const sdVals = items
      .map((x) => x.sdMs)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const avgSdMs =
      sdVals.length > 0
        ? Number((sdVals.reduce((s, v) => s + v, 0) / sdVals.length).toFixed(1))
        : null;

    const diffFromOverallPct =
      overallAvgScoreRate !== null
        ? Number(((avgScoreRate - overallAvgScoreRate) * 100).toFixed(1))
        : 0;

    const status: ModeAnalyticsRow['status'] =
      diffFromOverallPct >= 2.5
        ? 'strong'
        : diffFromOverallPct <= -2.5
          ? 'weak'
          : 'neutral';

    const confidence: ModeAnalyticsRow['confidence'] =
      playCount >= 8 ? 'high' : playCount >= 3 ? 'medium' : 'low';

    return {
      mode,
      label: getChartModeLabel(mode),
      playCount,
      avgScoreRate: Number(avgScoreRate.toFixed(4)),
      bestScoreRate: Number(bestScoreRate.toFixed(4)),
      avgLevel,
      avgMissRate,
      avgSdMs,
      diffFromOverallPct,
      status,
      confidence,
    };
  };
  const rows = ALL_CHART_MODES.map((mode) => summarize(mode, grouped.get(mode) ?? []));
  const playedModeCount = rows.filter((r) => r.playCount > 0).length;
  if (bms.length > 0) {
    rows.splice(ALL_CHART_MODES.indexOf('cn') + 1, 0, {
      ...summarize('cn', bms),
      label: `${getChartModeLabel('cn')}（BMS 範囲）`,
      cnRange: 'bms',
      diffFromOverallPct: null,
      status: 'neutral',
    });
  }

  const playedRows = rows.filter((r) => r.playCount > 0 && r.diffFromOverallPct !== null);
  const topStrengths = [...playedRows]
    .filter((r) => (r.diffFromOverallPct ?? 0) > 0)
    .sort((a, b) => (b.diffFromOverallPct ?? 0) - (a.diffFromOverallPct ?? 0))
    .slice(0, 3);

  const topWeaknesses = [...playedRows]
    .filter((r) => (r.diffFromOverallPct ?? 0) < 0)
    .sort((a, b) => (a.diffFromOverallPct ?? 0) - (b.diffFromOverallPct ?? 0))
    .slice(0, 3);

  return {
    totalPlays,
    playedModeCount,
    overallAvgScoreRate:
      overallAvgScoreRate !== null ? Number(overallAvgScoreRate.toFixed(4)) : null,
    rows,
    topStrengths,
    topWeaknesses,
  };
}
