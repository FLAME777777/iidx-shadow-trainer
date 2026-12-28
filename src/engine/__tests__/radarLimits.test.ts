import { describe, expect, it } from 'vitest';
import { RADAR_AXES, TRAIT_TAGS, radarAmount, radarValue } from '../chartTraits';
import type { TraitTag } from '../chartTraits';
import { generateChart } from '../generator';
import { notesFloor, radarExcess, radarLimits, traitsOfConfig } from '../radarLimits';
import { DEFAULT_GENERATOR_CONFIG, decodeShareCode, encodeShareCode } from '../share';
import { analyzeGenerated, configForTraits, reseedForTraits } from '../traitGenerator';
import type { DifficultyLevel } from '../types';

const base = { ...DEFAULT_GENERATOR_CONFIG, measures: 64 };
const LEVELS = Array.from({ length: 16 }, (_, i) => (i + 1) as DifficultyLevel);

describe('レーダーの想定範囲', () => {
  it('上限はレベルとともに下がらず、下限より必ず高い', () => {
    for (const tag of TRAIT_TAGS) {
      for (const level of LEVELS.slice(1)) {
        const [before, now] = [radarLimits([tag], (level - 1) as DifficultyLevel), radarLimits([tag], level)];
        for (const axis of RADAR_AXES) expect(now[axis]).toBeGreaterThanOrEqual(before[axis]);
        expect(now.NOTES).toBeGreaterThan(notesFloor([tag], level));
      }
    }
  });

  it('値と実測量は行き来できる', () => {
    for (const axis of RADAR_AXES) {
      for (const v of [30, 100, 150, 210]) expect(radarValue(axis, radarAmount(axis, v))).toBe(v);
    }
  });

  it('傾向を1つ選んだ譜面は、想定内に収まる', () => {
    for (const tag of TRAIT_TAGS) {
      for (const level of [1, 6, 11, 16] as DifficultyLevel[]) {
        const { config, excess } = configForTraits({ ...base, seed: 31 }, level, [tag]);
        const { radar } = analyzeGenerated(generateChart(config));
        expect(excess, `${tag} Lv.${level}`).toEqual([]);
        expect(radarExcess(radar, [tag], level)).toEqual([]);
        expect(radar.NOTES, `${tag} Lv.${level}`).toBeGreaterThanOrEqual(notesFloor([tag], level));
      }
    }
  });

  it('ソフランは、組み合わせても速さの変化が多くなりすぎない', () => {
    for (const other of ['randa', 'scratch', 'gachi'] as TraitTag[]) {
      const { config } = configForTraits({ ...base, seed: 31 }, 12, [other, 'sofran']);
      const { bpmTimeline, totalDurationMs } = generateChart(config);
      expect((bpmTimeline.length - 1) / (totalDurationMs / 60_000)).toBeLessThan(10);
    }
  });

  it('傾向から決めた設定は、共有しても変わらない', () => {
    for (const tags of [['randa', 'cn'], ['scratch', 'cn'], ['randa', 'delay'], ['rensara'], ['scratch']] as TraitTag[][]) {
      for (const level of [1, 5, 11, 15] as DifficultyLevel[]) {
        const { config } = configForTraits({ ...base, seed: 31 }, level, tags);
        expect(decodeShareCode(encodeShareCode(config, 't', '')).config, `${tags} Lv.${level}`).toEqual(config);
      }
    }
  });

  it('自分で濃くした設定は、Seed を変えても直さない', () => {
    const { config } = configForTraits({ ...base, seed: 31 }, 3, ['randa']);
    const dense = { ...config, density: 24 };
    const next = reseedForTraits(dense, ['randa'], 32);
    expect(next.config.density).toBe(24);
    expect(next.excess.length).toBeGreaterThan(0);
  });

  it('傾向を選ばないときは、系統から狙いを決める', () => {
    expect(traitsOfConfig({ mode: 'randa', mixModes: [], cnEnabled: true })).toEqual(['randa', 'cn']);
    expect(traitsOfConfig({ mode: 'mix', mixModes: ['zure', 'soflan'], cnEnabled: false })).toEqual(['delay', 'sofran']);
  });
});
