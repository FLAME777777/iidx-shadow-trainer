import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PLAY_SETTINGS } from '../share';
import { createWarmUpSteps } from '../warmUp';
import { playFit } from '../../frameFit';
import { LANE_SHAPES } from '../lanePresets';

describe('描画の下準備', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('どの場面も GPU で描かせ、CPU 描画に切り替わる読み戻しをしない', async () => {
    const calls: string[] = [];
    const gradient = { addColorStop: () => {} };
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (target, key: string) =>
        target[key] ??
        ((...args: unknown[]) => {
          calls.push(key);
          if (key === 'measureText') return { width: String(args[0]).length * 60 };
          return key.startsWith('create') ? gradient : undefined;
        }),
      set: (target, key: string, value) => {
        target[key] = value;
        return true;
      },
    });
    const flush = vi.fn(async () => ({ close: () => {} }));
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
    vi.stubGlobal('createImageBitmap', flush);

    const steps = createWarmUpSteps(360, 900, playFit(1920, 1080, LANE_SHAPES.ac, false).lane, 1, DEFAULT_PLAY_SETTINGS, {});
    for (const step of steps) await step();
    expect(flush).toHaveBeenCalledTimes(steps.length);
    expect(calls).toContain('createRadialGradient');
    expect(calls).toContain('strokeText');
    expect(calls).not.toContain('getImageData');
  });
});
