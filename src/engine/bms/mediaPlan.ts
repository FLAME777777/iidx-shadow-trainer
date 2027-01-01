import type { BmsMediaMap } from './parseBms';

type MediaEvent = BmsMediaMap['events'][number];

/** その時刻に出ているもの。over は、上に重ねるほう。まだ何も出ていなければ null */
export function shownAt(events: readonly MediaEvent[], ms: number, over: boolean): MediaEvent | null {
  return events.findLast((e) => e.over === over && e.timeMs <= ms) ?? null;
}

/** 今と、これから aheadMs の間に出す番号。早く使うものから並べる */
export function neededIds(events: readonly MediaEvent[], ms: number, aheadMs: number, most: number): string[] {
  const now = [shownAt(events, ms, false), shownAt(events, ms, true)].flatMap((e) => e?.id ?? []);
  const next = events.filter((e) => e.timeMs > ms && e.timeMs <= ms + aheadMs).map((e) => e.id);
  return [...new Set([...now, ...next])].slice(0, most);
}

/** 重ねるほうの絵は、真っ黒の所を透かす（BMS の決まり） */
export function clearBlack(pixels: Uint8ClampedArray): void {
  for (let i = 0; i < pixels.length; i += 4) if (pixels[i] === 0 && pixels[i + 1] === 0 && pixels[i + 2] === 0) pixels[i + 3] = 0;
}
