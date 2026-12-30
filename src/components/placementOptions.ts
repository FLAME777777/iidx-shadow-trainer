import type { PlacementOption } from '../engine/types';

export interface PlacementChoice {
  id: PlacementOption;
  label: string;
  desc: string;
}

export const PLACEMENT_OPTIONS: PlacementChoice[] = [
  { id: 'regular', label: '正規', desc: '生成された配置そのまま' },
  { id: 'mirror', label: 'MIRROR', desc: '1〜7鍵を左右反転' },
  { id: 'random', label: 'RANDOM', desc: '1〜7鍵を固定シャッフル' },
  { id: 'r-random', label: 'R-RAN', desc: '1〜7鍵を回転シフト（＋反転）' },
  { id: 's-random', label: 'S-RAN', desc: 'ノーツ群ごとにランダム（S乱ガード付き）' },
  { id: 'h-random', label: 'H-RAN', desc: 'ノーツ群ごとにランダム（縦連を強力抑制）' },
  { id: 's-random-pure', label: 'ガチS乱', desc: '縦連ガードなしの完全ランダム' },
  { id: 'all-scratch', label: 'ALL-SCR', desc: '毎拍1ノーツを皿へ集約する超皿変換' },
  { id: 'no-scratch', label: '皿抜き', desc: 'スクラッチを除去して鍵盤集中' },
  { id: 'alt-mirror', label: '交互MIR', desc: '2小節ごとに自動で左右反転' },
];

export const PLACEMENT_LABELS = Object.fromEntries(PLACEMENT_OPTIONS.map((p) => [p.id, p.label])) as Record<PlacementOption, string>;
