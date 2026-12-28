import { describe, expect, it } from 'vitest';
import { whenSteady } from '../steadyFrames';

/** 指定した時刻に画面を更新し、始まった時刻を返す */
function run(times: readonly number[], isReady: (now: number) => boolean = () => true, cancelAt = Infinity) {
  let pending: ((t: number) => void) | null = null;
  let now = 0;
  let startedAt: number | null = null;
  const cancel = whenSteady(
    () => isReady(now),
    () => { startedAt = now; },
    (cb) => { pending = cb; return 1; },
    () => { pending = null; }
  );
  for (const t of times) {
    now = t;
    if (t >= cancelAt) cancel();
    const cb = pending as ((t: number) => void) | null;
    pending = null;
    cb?.(t);
  }
  return startedAt;
}
const frames = (count: number, step: number, from = 0) => Array.from({ length: count }, (_, i) => from + i * step);

describe('再生を始める前の待ち', () => {
  it('更新が安定していれば、すぐに始める', () => {
    expect(run(frames(60, 16))).toBe(80);
    expect(run(frames(60, 4))).toBe(20);
  });

  it('更新が飛んだら、落ち着くまで待つ', () => {
    expect(run([0, 16, 32, 180, ...frames(20, 16, 196)])).toBe(260);
  });

  it('譜面が用意できるまでは始めない', () => {
    expect(run(frames(100, 16), (now) => now >= 480)).toBe(560);
  });

  it('安定しない環境でも、上限の時間で始める', () => {
    const jittery = Array.from({ length: 100 }, (_, i) => i * 30 + (i % 2) * 25);
    const at = run(jittery)!;
    expect(at).toBeGreaterThanOrEqual(800);
    expect(at).toBeLessThan(900);
  });

  it('取りやめたら始まらない', () => {
    expect(run(frames(60, 16), () => true, 48)).toBeNull();
  });
});
