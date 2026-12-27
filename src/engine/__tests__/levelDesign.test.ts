import { describe, expect, it } from 'vitest';
import { validateChart } from '../chartValidator';
import { keyLimitPerSecond } from '../densityGuard';
import { TRAINING_PRESETS, applyLevelScaling, generateChart } from '../generator';
import { levelBandIndex, levelBandLabel } from '../levels';
import { DEFAULT_GENERATOR_CONFIG, decodeShareCode, encodeShareCode } from '../share';
import { analyzeGenerated, configForTraits } from '../traitGenerator';
import type { ChartData, DifficultyLevel } from '../types';

const LEVELS: DifficultyLevel[] = [1, 4, 8, 12, 16];
const ROW = [0, 0, 1, 1, 1, 2, 2, 3, 3, 4];

function peak(times: number[], windowMs: number): number {
  let most = 0;
  let from = 0;
  times.forEach((t, i) => {
    while (t - times[from] >= windowMs) from++;
    most = Math.max(most, i - from + 1);
  });
  return (most / windowMs) * 1000;
}

const keyTimes = (chart: ChartData) => chart.notes.filter((n) => n.l !== 0).map((n) => n.timeMs);

describe('レベルの範囲', () => {
  it('どのプリセット・レベルでも、実譜面に見られる密度に収まる', () => {
    for (const preset of TRAINING_PRESETS)
      for (const level of LEVELS) {
        const chart = generateChart(
          applyLevelScaling({ ...DEFAULT_GENERATOR_CONFIG, measures: 64, seed: 99 }, level, preset.id)
        );
        const times = keyTimes(chart);
        const average = (times.length / (times.at(-1)! - times[0])) * 1000;
        const name = `${preset.id} Lv${level}`;
        expect(average, name).toBeLessThanOrEqual(22);
        expect(peak(times, 4000), name).toBeLessThanOrEqual(31.5);
        expect(peak(times, 1000), name).toBeLessThanOrEqual(46);
      }
  });

  it('Lv.12 までは平均密度が上がり、その上は平均をほぼ保って山が高くなる', () => {
    for (const preset of TRAINING_PRESETS) {
      const stats = LEVELS.map((level) => {
        const times = keyTimes(
          generateChart(
            applyLevelScaling({ ...DEFAULT_GENERATOR_CONFIG, measures: 64, seed: 5 }, level, preset.id)
          )
        );
        return { average: (times.length / (times.at(-1)! - times[0])) * 1000, peak: peak(times, 4000) };
      });
      const lower = stats.slice(0, 4).map((s) => s.average);
      expect(lower, preset.id).toEqual([...lower].sort((a, b) => a - b));
      expect(stats[4].average, preset.id).toBeGreaterThan(stats[3].average * 0.97);
      expect(stats[4].peak, preset.id).toBeGreaterThan(stats[3].peak);
    }
  });

  it('Lv.16 は、濃い所と休める所の差がはっきりしている', () => {
    for (const id of ['heavy-randa', 'stairs-24', 'sran-tateren', 'zure-48', 'chord-recognition', 'cn-hold-tap']) {
      const contrast = ([12, 16] as const).map((level) => {
        const times = keyTimes(
          generateChart(applyLevelScaling({ ...DEFAULT_GENERATOR_CONFIG, measures: 64, seed: 11 }, level, id))
        );
        return peak(times, 4000) / ((times.length / (times.at(-1)! - times[0])) * 1000);
      });
      expect(contrast[1], id).toBeGreaterThan(contrast[0] + 0.2);
      expect(contrast[1], id).toBeGreaterThan(1.5);
    }
  });

  it('ディレイは、直前に使った鍵盤へほとんど戻らず、ズレの割合も上限に収まる', () => {
    for (const level of LEVELS)
      for (const seed of [1, 2, 3]) {
        const { config, missing } = configForTraits(
          { ...DEFAULT_GENERATOR_CONFIG, measures: 64, seed },
          level,
          ['delay']
        );
        const chart = generateChart(config);
        const last = new Map<number, number>();
        let returns = 0;
        for (const n of chart.notes) {
          if (n.l === 0) continue;
          const gap = n.timeMs - (last.get(n.l) ?? -Infinity);
          expect(gap).toBeGreaterThan(100);
          if (gap <= 170) returns++;
          last.set(n.l, n.timeMs);
        }
        const name = `Lv${level} seed${seed}`;
        expect(missing, name).toEqual([]);
        expect(returns / chart.notes.length, name).toBeLessThan(0.07);
        expect(analyzeGenerated(chart).shares.delay, name).toBeLessThan(0.22);
      }
  });

  it('傾向ごとに、参考にした帯が違う', () => {
    expect([levelBandLabel('randa', 1), levelBandLabel('randa', 16)]).toEqual(['☆9', '☆12 S+']);
    expect([levelBandLabel('gachi', 1), levelBandLabel('gachi', 16)]).toEqual(['☆10', '☆12 A+〜S']);
  });

  it('皿が多い所の鍵盤は、密度を上げても上限を超えない', () => {
    for (const level of LEVELS)
      for (const rensaraStyles of [undefined, ['combat' as const]]) {
        const config = applyLevelScaling(
          { ...DEFAULT_GENERATOR_CONFIG, measures: 48, rensaraStyles },
          level,
          'scratch-rensara-mix'
        );
        const chart = generateChart({ ...config, density: 30 });
        expect(validateChart(chart).filter((i) => i.severity === 'error')).toEqual([]);
        const row = ROW[levelBandIndex('scratch', level)];
        for (let at = chart.notes[0].timeMs; at < chart.notes.at(-1)!.timeMs; at += 250) {
          const within = chart.notes.filter((n) => n.timeMs >= at && n.timeMs < at + 2000);
          const scratches = within.filter((n) => n.l === 0).length;
          expect(within.length - scratches).toBeLessThanOrEqual(keyLimitPerSecond(row, scratches / 2) * 2);
        }
      }
  });
});

describe('傾向の組み合わせ', () => {
  it('連皿は鍵盤の傾向に重ねる', () => {
    for (const level of LEVELS) {
      const { config, missing } = configForTraits(DEFAULT_GENERATOR_CONFIG, level, ['randa', 'rensara']);
      expect(missing).toEqual([]);
      expect(config.rensaraOverlay).toBe('all');
      expect(config.mixModes).not.toContain('scratch');
      const chart = generateChart(config);
      expect(validateChart(chart).filter((i) => i.severity === 'error')).toEqual([]);
      expect(analyzeGenerated(chart).tags).toEqual(expect.arrayContaining(['randa', 'rensara']));
      expect(decodeShareCode(encodeShareCode(config, 't', '')).config).toEqual(config);
    }
  });

  it('鍵盤の傾向どうしは2小節ずつ分け合い、密度を足さない', () => {
    const density = (tags: Parameters<typeof configForTraits>[2]) => {
      const times = keyTimes(generateChart(configForTraits(DEFAULT_GENERATOR_CONFIG, 12, tags).config));
      return (times.length / (times.at(-1)! - times[0])) * 1000;
    };
    const { config } = configForTraits(DEFAULT_GENERATOR_CONFIG, 12, ['randa', 'stairs']);
    expect(config.mixBlockMeasures).toBe(2);
    expect(density(['randa', 'stairs'])).toBeLessThan(density(['randa']) * 1.25);
  });

  it('連皿を外すと、連皿の設定も残らない', () => {
    const both = configForTraits(
      { ...DEFAULT_GENERATOR_CONFIG, rensaraStyles: ['burst'] },
      8,
      ['randa', 'rensara']
    ).config;
    const only = configForTraits(both, 8, ['randa']).config;
    expect(only).not.toHaveProperty('rensaraStyles');
    expect(only).not.toHaveProperty('rensaraOverlay');
  });
});
