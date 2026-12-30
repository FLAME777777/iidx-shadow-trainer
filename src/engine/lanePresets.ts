import type { LaneBase, LanePreset } from './types';

/** レーンの形。横は 16:9 の画面の幅、縦は画面の高さに対する割合（docs/references.md の実測） */
export interface LaneShape {
  /** 画面の端からレーンまで（1P側） */
  left: number;
  width: number;
  /** レーンの下端。LIFT 0 の判定ラインの高さ */
  bottom: number;
  keys: { white: number; blue: number; scratch: number };
}

/** キャンバスの中でのレーンの場所。幅と高さに対する割合なので、縮めて描いても形が変わらない */
export interface LaneGeometry {
  /** レーンの外側（画面の端の側）と内側の余白 */
  outer: number;
  inner: number;
  /** レーンの下端 */
  bottom: number;
  /** 1080p の画面での 1px。ノーツの厚さに使う */
  px: number;
  keys: LaneShape['keys'];
}

export const LANE_SHAPES: Record<LaneBase, LaneShape> = {
  /** T2-01（2P側）と T2-04（1P側）。版が変わっても同じ */
  ac: { left: 75 / 1920, width: 433 / 1920, bottom: 720 / 1080, keys: { white: 54, blue: 42, scratch: 92 } },
  /** T4-02 の ModernChic */
  beatoraja: { left: 36 / 1280, width: 342 / 1280, bottom: 569 / 720, keys: { white: 63, blue: 51, scratch: 111 } },
  /** T4-06 から仮置き。LR2 本体の値ではない */
  lr2: { left: 62 / 1642, width: 483 / 1642, bottom: 592 / 924, keys: { white: 61, blue: 47, scratch: 103 } },
};

export const LANE_PRESETS: { id: LanePreset; label: string; note: string }[] = [
  { id: 'ac', label: '本家', note: 'IIDX の画面写しと映像で測った大きさ' },
  { id: 'beatoraja', label: 'beatoraja', note: 'スキン ModernChic の大きさ' },
  { id: 'lr2', label: 'LR2系（仮）', note: 'LR2 らしい映像からの仮の大きさ。LR2 本体では確かめていません' },
  { id: 'custom', label: '自分で調整', note: 'レーンの境目を左右にドラッグして決めます' },
];

/** 自分で調整するときの幅。16:9 の画面の幅に対する % */
export const LANE_PCT = { min: 15, max: 60 } as const;

export const clampLanePct = (pct: number): number =>
  Math.round(Math.max(LANE_PCT.min, Math.min(LANE_PCT.max, pct)) * 100) / 100;

interface LaneChoice {
  lanePreset: LanePreset;
  laneBase: LaneBase;
  laneWidthPct: number;
}

export const laneShapeOf = ({ lanePreset, laneBase, laneWidthPct }: LaneChoice): LaneShape =>
  lanePreset === 'custom' ? { ...LANE_SHAPES[laneBase], width: laneWidthPct / 100 } : LANE_SHAPES[lanePreset];

/** 前の版の設定（幅は px、両側のレール 52px 込み）を、今の画面の割合に直す */
export function migrateLane(old: { laneAuto?: unknown; laneWidth?: unknown }, screenWidth: number): LaneChoice {
  const px = Number(old.laneWidth);
  const kept = old.laneAuto === false && Number.isFinite(px) && px > 0;
  return {
    lanePreset: kept ? 'custom' : 'ac',
    laneBase: 'ac',
    laneWidthPct: kept ? clampLanePct(((px - 52) / screenWidth) * 100) : LANE_SHAPES.ac.width * 100,
  };
}
