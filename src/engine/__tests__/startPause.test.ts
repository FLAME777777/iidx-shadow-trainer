import { describe, expect, it } from 'vitest';
import { START_PAUSE_MS, StartPause } from '../startPause';

/** 終わったコマの時刻 */
const run = (heldAt: (t: number) => boolean, stepMs = 16): number | null => {
  const pause = new StartPause();
  pause.begin();
  for (let t = 0; t < 60_000; t += stepMs) if (pause.tick(t, heldAt(t))) return t;
  return null;
};

describe('プレイ前の空白時間', () => {
  it('3秒で終わる', () => {
    expect(Math.abs(run(() => false)! - START_PAUSE_MS)).toBeLessThan(17);
  });
  it('設定を開いている間は進まない。閉じると、残りから進む', () => {
    expect(run(() => true)).toBeNull();
    expect(Math.abs(run((t) => t >= 1000 && t < 11_000)! - (START_PAUSE_MS + 10_000))).toBeLessThan(33);
  });
  it('コマが飛んでも、その間の時間では終わらない。取りやめたら始まらない', () => {
    const pause = new StartPause();
    pause.begin();
    pause.tick(0, false);
    expect(pause.tick(9000, false)).toBe(false);
    pause.cancel();
    expect(pause.active).toBe(false);
    expect(pause.tick(20_000, false)).toBe(false);
  });
});
