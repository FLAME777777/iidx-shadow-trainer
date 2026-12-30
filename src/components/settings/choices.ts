import type { ChartMode, MixableMode, PlacementOption } from '../../engine/types';

/** 設定のカテゴリ */
export type ControlTab = 'basic' | 'generator' | 'display' | 'sound' | 'share';

/** 同時に狙える傾向の数。増やすほど1つあたりが薄まり、狙いが外れやすくなる。 */
export const MAX_TARGET_TAGS = 3;

export const MODE_LABELS: { id: ChartMode; label: string }[] = [
  { id: 'randa', label: '16分乱打' },
  { id: 'stairs', label: '階段' },
  { id: 'gachi', label: 'ガチ押し' },
  { id: 'chord', label: '同時押し' },
  { id: 'scratch', label: '皿曲' },
  { id: 'cn', label: 'CN特化' },
  { id: 'sran', label: 'S乱・縦連' },
  { id: 'zure', label: 'ズレ・認識難' },
  { id: 'soflan', label: 'ソフラン' },
  { id: 'axis', label: '軸・トリル' },
  { id: 'drill', label: 'パターン練習' },
  { id: 'mix', label: '総合Mix' },
];

export const ALL_MIX_MODES: MixableMode[] = [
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
];

/** 選ぶたびに配置の Seed を引き直すもの */
export const RANDOM_PLACEMENTS: PlacementOption[] = [
  'random',
  'r-random',
  's-random',
  'h-random',
  's-random-pure',
];

export const RATE_PRESETS = [0.7, 0.8, 0.9, 1.0, 1.1, 1.25, 1.5, 2.0];
/** これより長い譜面は、生成の前に「生成中」を画面に出す（小節） */
export const LONG_CHART_MEASURES = 128;
export const MEASURE_PRESETS = [16, 32, 64, 128, 256, 512, 1024];
