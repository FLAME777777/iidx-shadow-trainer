import { useSyncExternalStore } from 'react';
import { laneShapeOf } from './engine/lanePresets';
import type { LaneGeometry, LaneShape } from './engine/lanePresets';
import type { PlaySettings } from './engine/types';

export interface PlayFit {
  /** 縦長の窓。レーンを中央に置き、情報は上下に出す */
  tall: boolean;
  /** 横長の窓で、16:9 の画面の両側に余る幅 */
  side: number;
  /** キャンバスの場所。left は、1P なら窓の左端、2P なら右端から */
  canvas: { left: number; top: number; width: number; height: number };
  /** レーンの内側に残る幅 */
  rest: number;
  lane: LaneGeometry;
  /** 狭いときは、曲の情報、スコアグラフ、判定の内訳の順に隠す */
  show: { info: boolean; graph: boolean; counts: boolean };
}

/** 1:1 の近くで窓を動かしても、行き来してちらつかないようにする */
export const isTall = (width: number, height: number, was: boolean): boolean =>
  width / height < (was ? 1.02 : 0.98);

/** レーンの下に置く、鍵盤と皿の台の高さ（レーンの高さに対する割合） */
const BASE = 0.2;
/** 台の下に、ゲージのために残す高さ */
const GAUGE = { min: 64, rate: 0.08 };
/** 縦長の窓で、上の曲名と下のゲージに残す高さ */
const TALL_TOP = { min: 52, rate: 0.045 };
const TALL_BOTTOM = { min: 150, rate: 0.075 };
/** スコアグラフと、曲の情報に要る幅 */
const HUD_W = 140;
const GRAPH_W = 130;
const INFO_W = 510;

export function playFit(width: number, height: number, shape: LaneShape, tall: boolean): PlayFit {
  // レーンの幅÷高さ。16:9 の画面での形を、どの窓でも保つ
  const aspect = (shape.width * 16) / 9 / shape.bottom;
  const round = Math.round;
  if (tall) {
    const top = round(Math.max(TALL_TOP.min, height * TALL_TOP.rate));
    const free = height - top - Math.max(TALL_BOTTOM.min, height * TALL_BOTTOM.rate);
    const laneH = Math.min(height * 0.75, free / (1 + BASE), (width * 0.9) / aspect);
    const laneW = laneH * aspect;
    const margin = (width - laneW) / 2;
    const outer = Math.min(laneW * 0.09, margin);
    const inner = Math.min(laneW * 0.028, margin);
    const canvas = { left: round(margin - outer), top, width: round(laneW + outer + inner), height: round(laneH * (1 + BASE)) };
    return {
      tall, side: 0, canvas, rest: 0,
      lane: { outer: outer / canvas.width, inner: inner / canvas.width, bottom: laneH / canvas.height, px: laneH / (1080 * shape.bottom) / canvas.height, keys: shape.keys },
      show: { info: false, graph: false, counts: height >= 900 },
    };
  }
  const unit = (height * 16) / 9;
  const frame = Math.min(width, unit);
  const laneH = height * shape.bottom;
  const outer = unit * shape.left;
  const inner = unit * 0.006;
  const laneW = Math.min(unit * shape.width, frame * 0.9 - outer - inner);
  const canvas = {
    left: round((width - frame) / 2),
    top: 0,
    width: round(outer + laneW + inner),
    height: round(Math.min(laneH * (1 + BASE), height - Math.max(GAUGE.min, height * GAUGE.rate))),
  };
  const rest = frame - canvas.width;
  return {
    tall, side: canvas.left, canvas, rest,
    lane: { outer: outer / canvas.width, inner: inner / canvas.width, bottom: laneH / canvas.height, px: height / 1080 / canvas.height, keys: shape.keys },
    show: { info: rest >= HUD_W + INFO_W, graph: rest >= HUD_W + GRAPH_W, counts: height >= 600 },
  };
}

type LaneSettings = Pick<PlaySettings, 'lanePreset' | 'laneBase' | 'laneWidthPct'>;
let tall = false;
let cached: { key: string; fit: PlayFit } | null = null;

/** 今の窓での置き場所。毎コマ呼ばれるので、変わったときだけ計算する */
export function currentFit(settings: LaneSettings): PlayFit {
  const [w, h] = [window.innerWidth, window.innerHeight];
  const key = [w, h, settings.lanePreset, settings.laneBase, settings.laneWidthPct].join('|');
  if (cached?.key !== key) {
    tall = isTall(w, h, tall);
    cached = { key, fit: playFit(w, h, laneShapeOf(settings), tall) };
  }
  return cached.fit;
}

const subscribe = (changed: () => void) => {
  window.addEventListener('resize', changed);
  return () => window.removeEventListener('resize', changed);
};
export const usePlayFit = (settings: LaneSettings): PlayFit =>
  useSyncExternalStore(subscribe, () => currentFit(settings));

/**
 * プレイ画面のキャンバスの描き先。ふつうの合成を通すと、打鍵してから画面が変わるまでが数コマ延びる
 * （docs/desktop-latency.md）。同じキャンバスには、必ずこれで取る
 */
export const playContext = (canvas: HTMLCanvasElement): CanvasRenderingContext2D | null =>
  canvas.getContext('2d', { desynchronized: true, alpha: false });
