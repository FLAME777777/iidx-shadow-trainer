import { useSyncExternalStore } from 'react';

/**
 * beatoraja のプレイ画面（1280×720）で測った、レーンの置き場所。画面に対する割合。
 * 画面は 16:9 とは限らないので、窓に収まる 16:9 の枠を考えて、その幅で決める
 */
export const REFERENCE = { left: 35 / 1280, width: 344 / 1280, laneBottom: 570 / 720 } as const;
/** キャンバスの中で、レーンの左右にあるレールや小節番号の幅 */
export const GUTTERS = { outer: 40, inner: 12 } as const;

export interface FrameFit { laneWidth: number; edge: number }

export function fitFrame(width: number, height: number): FrameFit {
  const frame = Math.min(width, (height * 16) / 9);
  return {
    laneWidth: Math.round(Math.max(260, frame * REFERENCE.width + GUTTERS.outer + GUTTERS.inner)),
    edge: Math.round(Math.max(0, frame * REFERENCE.left - GUTTERS.outer - 1)),
  };
}

/** 台座の高さ。レーンの下端が、画面の決まった高さに来るようにする */
export const baseHeightAt = (canvasBottom: number, canvasHeight: number, windowHeight: number): number =>
  Math.round(Math.min(canvasHeight * 0.3, Math.max(48, canvasBottom - windowHeight * REFERENCE.laneBottom)));

const subscribe = (changed: () => void) => {
  window.addEventListener('resize', changed);
  return () => window.removeEventListener('resize', changed);
};
const size = () => `${window.innerWidth}x${window.innerHeight}`;
export function useFrameFit(): FrameFit {
  const [w, h] = useSyncExternalStore(subscribe, size).split('x').map(Number);
  return fitFrame(w, h);
}

/**
 * プレイ画面のキャンバスの描き先。ふつうの合成を通すと、打鍵してから画面が変わるまでが数コマ延びる
 * （docs/desktop-latency.md）。同じキャンバスには、必ずこれで取る
 */
export const playContext = (canvas: HTMLCanvasElement): CanvasRenderingContext2D | null =>
  canvas.getContext('2d', { desynchronized: true, alpha: false });
