import type { WheelEvent } from 'react';
import { useRef } from 'react';

/** マウスのホイール1目盛りの大きさ（px）。タッチパッドの細かい動きは、これだけたまるまで待つ */
const STEP = 100;

/** マウスのホイールを、1目盛りで1本ずつに区切る */
export function useWheelStep(move: (by: 1 | -1) => void): (e: WheelEvent) => void {
  const left = useRef(0);
  return (e) => {
    // 行やページの単位で届く端末もある
    const amount = e.deltaMode === 0 ? e.deltaY : Math.sign(e.deltaY) * STEP;
    if (Math.sign(amount) !== Math.sign(left.current)) left.current = 0;
    left.current += amount;
    for (; Math.abs(left.current) >= STEP; left.current -= Math.sign(left.current) * STEP) move(left.current > 0 ? 1 : -1);
  };
}
