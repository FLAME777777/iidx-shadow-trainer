import { describe, expect, it } from 'vitest';
import { isTall, playFit } from '../../frameFit';
import type { PlayFit } from '../../frameFit';
import { LANE_SHAPES, laneShapeOf, migrateLane } from '../lanePresets';
import type { LaneShape } from '../lanePresets';

const laneOf = ({ canvas, lane }: PlayFit) => ({
  left: canvas.left + canvas.width * lane.outer,
  width: canvas.width * (1 - lane.outer - lane.inner),
  bottom: canvas.top + canvas.height * lane.bottom,
  height: canvas.height * lane.bottom,
});
const SHAPES = Object.keys(LANE_SHAPES) as (keyof typeof LANE_SHAPES)[];
const aspect = (s: LaneShape) => (s.width * 16) / 9 / s.bottom;

describe('VIEW-001 レーンの大きさ', () => {
  it.each(SHAPES)('%s は、どの大きさの画面でも割合が ±0.5%% 以内', (id) => {
    const shape = LANE_SHAPES[id];
    for (const [w, h] of [[1280, 720], [1920, 1080], [2560, 1440], [2560, 1080]]) {
      const frame = (h * 16) / 9;
      const lane = laneOf(playFit(w, h, shape, false));
      expect(Math.abs((lane.left - (w - frame) / 2) / frame - shape.left)).toBeLessThan(0.005);
      expect(Math.abs(lane.width / frame - shape.width)).toBeLessThan(0.005);
      expect(Math.abs(lane.bottom / h - shape.bottom)).toBeLessThan(0.005);
    }
  });
  it('自分で調整では、幅だけを変えて、ほかは元のプリセットのまま', () => {
    expect(laneShapeOf({ lanePreset: 'custom', laneBase: 'beatoraja', laneWidthPct: 40 })).toEqual({ ...LANE_SHAPES.beatoraja, width: 0.4 });
    expect(laneShapeOf({ lanePreset: 'ac', laneBase: 'beatoraja', laneWidthPct: 40 })).toBe(LANE_SHAPES.ac);
  });
  it('前の版の設定は、自動なら本家、手で変えていれば同じ幅の割合になる', () => {
    expect(migrateLane({ laneAuto: true, laneWidth: 500 }, 1920).lanePreset).toBe('ac');
    expect(migrateLane({ laneWidth: 500 }, 1920).lanePreset).toBe('ac');
    expect(migrateLane({ laneAuto: false, laneWidth: 'x' }, 1920).lanePreset).toBe('ac');
    const kept = migrateLane({ laneAuto: false, laneWidth: 628 }, 1920);
    expect(kept).toEqual({ lanePreset: 'custom', laneBase: 'ac', laneWidthPct: 30 });
  });
});

describe('VIEW-002 窓の形', () => {
  it.each(SHAPES)('%s の形は、窓の形が変わっても ±0.5%% 以内で同じ', (id) => {
    const shape = LANE_SHAPES[id];
    for (const [w, h] of [[1080, 1920], [900, 1000], [1000, 1000], [1440, 1080], [1920, 1080], [2560, 1080], [480, 960], [480, 480]]) {
      const tall = isTall(w, h, false);
      const fit = playFit(w, h, shape, tall);
      const lane = laneOf(fit);
      expect(Math.abs(lane.width / lane.height / aspect(shape) - 1)).toBeLessThan(0.005);
      expect(fit.canvas.left).toBeGreaterThanOrEqual(0);
      expect(fit.canvas.left + fit.canvas.width).toBeLessThanOrEqual(w);
      expect(fit.canvas.top + fit.canvas.height).toBeLessThan(h);
      if (!tall) continue;
      expect(lane.width).toBeLessThanOrEqual(w * 0.9 + 1);
      expect(lane.height).toBeLessThanOrEqual(h * 0.75 + 1);
      expect(Math.abs(lane.left + lane.width / 2 - w / 2)).toBeLessThan(2);
    }
  });
  it('1:1 の近くでは、前の形を保つ', () => {
    expect([isTall(990, 1000, false), isTall(970, 1000, false), isTall(1010, 1000, true), isTall(1030, 1000, true)]).toEqual([false, true, true, false]);
  });
  it('狭くなると、曲の情報、スコアグラフ、判定の内訳の順に隠れる', () => {
    const show = (w: number, h: number) => Object.values(playFit(w, h, LANE_SHAPES.ac, false).show).filter(Boolean).length;
    expect([show(1920, 1080), show(1000, 1000), show(700, 700), show(480, 480)]).toEqual([3, 2, 2, 0]);
  });
});
