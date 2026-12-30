import { describe, expect, it } from 'vitest';
import { GUTTERS, REFERENCE, baseHeightAt, fitFrame } from '../../frameFit';

describe('レーンの置き場所', () => {
  it('16:9 の画面では、参考にした画面と同じ割合の幅になる', () => {
    for (const [w, h] of [[1280, 720], [1366, 768], [1920, 1080], [2560, 1440], [3840, 2160]]) {
      expect((fitFrame(w, h).laneWidth - GUTTERS.outer - GUTTERS.inner) / w).toBeCloseTo(REFERENCE.width, 2);
    }
    expect((fitFrame(1920, 1080).edge + GUTTERS.outer + 1) / 1920).toBeCloseTo(REFERENCE.left, 2);
  });
  it('横に長い窓では、収まる 16:9 の枠で決める', () => {
    expect(fitFrame(2560, 1080)).toEqual(fitFrame(1920, 1080));
  });
  it('レーンの下端は、画面の79%の高さに来る。台座がつぶれるときは、最低限の高さを残す', () => {
    expect(1012 - baseHeightAt(1012, 937, 1073)).toBeCloseTo(1073 * REFERENCE.laneBottom, -1);
    expect(baseHeightAt(500, 450, 720)).toBe(48);
  });
});
