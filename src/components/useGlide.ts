import { useEffect, useRef, useState } from 'react';

/** 目標へ追いつく速さ（ms）。続けて動かしても、止まらずに流れて見える */
const CATCH_UP_MS = 60;
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 目標へ、少しずつ近づける。返した関数を呼ぶと、その場で止まる */
export function glide(from: number, to: number, apply: (value: number) => void, near = 0.004): () => void {
  if (still() || Math.abs(to - from) < near) {
    apply(to);
    return () => {};
  }
  let value = from;
  let last = performance.now();
  let frame = requestAnimationFrame(function step(now) {
    value += (to - value) * (1 - Math.exp(-Math.min(50, Math.max(0, now - last)) / CATCH_UP_MS));
    last = now;
    if (Math.abs(to - value) < near) return apply(to);
    apply(value);
    frame = requestAnimationFrame(step);
  });
  return () => cancelAnimationFrame(frame);
}

const wrap = (v: number, count: number) => ((v % count) + count) % count;
/** 輪になった列での、いちばん近い向きの差 */
export const nearest = (from: number, to: number, count: number): number => {
  const d = wrap(to - from, count);
  return d > count / 2 ? d - count : d;
};

/**
 * 輪になった列の、今見えている位置（小数）。at が変わると滑って追いつく。
 * list が変わったら（別のフォルダを開いた）、滑らずにその場所を出す。reach より遠くへは、近くまで飛んでから滑る
 */
export function useWheelPosition(at: number, count: number, list: string, reach: number): number {
  const [shown, setShown] = useState({ list, value: at });
  const value = useRef(at);
  const known = useRef(list);
  useEffect(() => {
    if (known.current !== list || count === 0) value.current = at;
    known.current = list;
    const gap = count === 0 ? 0 : nearest(wrap(value.current, count), at, count);
    const target = value.current + gap;
    const from = target - Math.sign(gap) * Math.min(Math.abs(gap), reach);
    return glide(from, target, (v) => {
      value.current = v;
      setShown({ list, value: v });
    });
  }, [at, count, list, reach]);
  return shown.list === list ? shown.value : at;
}
