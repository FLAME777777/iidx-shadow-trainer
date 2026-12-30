import { describe, expect, it } from 'vitest';
import { computeGreenFromHiSpeed, computeHiSpeed, greenRange, startHiSpeed } from '../renderer';
import type { ChartData } from '../types';

const chartOf = (...bpms: number[]): Pick<ChartData, 'bpmTimeline'> => ({ bpmTimeline: bpms.map((bpm, i) => ({ beat: i * 4, timeMs: i * 1000, bpm })) });

describe('緑数字', () => {
  it('本家の画面と同じ値になる（BPM 85・170・255、白609、緑781 で 1561-521）', () => {
    const hiSpeed = (174.75 * (1000 - 609)) / (170 * 780.4);
    expect(Math.floor(hiSpeed * 100) / 100).toBe(0.51);
    expect(computeGreenFromHiSpeed(170, hiSpeed, 609)).toBe(781);
    expect(greenRange(chartOf(170, 85, 170, 255), 1, hiSpeed, 609)).toEqual({ slow: 1561, fast: 521 });
  });
  it('決めた緑数字から求めたハイスピードを戻しても、1つも増えない', () => {
    for (const bpm of [85, 133, 170, 200, 256]) for (let green = 100; green <= 800; green += 7) for (const white of [0, 250, 609]) {
      expect(computeGreenFromHiSpeed(bpm, computeHiSpeed(bpm, green, white), white)).toBe(green);
    }
  });
  it('始まりの緑数字は、主な BPM ではなく、始まりの BPM で決めた値になる', () => {
    const hs = startHiSpeed({ ...chartOf(170, 85, 255), referenceBpm: 255 }, 1, 280, 350);
    expect(computeGreenFromHiSpeed(170, hs, 350)).toBe(280);
    expect(computeGreenFromHiSpeed(85, hs, 350)).toBe(560);
  });
  it('速さの変わらない譜面では、併記しない。停止は、速さの変化に数えない', () => {
    expect(greenRange(chartOf(150), 1, 2, 0)).toBeNull();
    const line = chartOf(150, 150);
    line.bpmTimeline.push({ beat: 9, timeMs: 3000, bpm: 1, stop: true } as ChartData['bpmTimeline'][number]);
    expect(greenRange(line, 1, 2, 0)).toBeNull();
  });
});
