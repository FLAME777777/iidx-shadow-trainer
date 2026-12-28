import { describe, expect, it } from 'vitest';
import { validateChart } from '../chartValidator';
import { keyLimitPerSecond } from '../densityGuard';
import { TRAINING_PRESETS, applyLevelScaling, generateChart } from '../generator';
import { levelBandIndex, levelBandLabel } from '../levels';
import { DEFAULT_GENERATOR_CONFIG, decodeShareCode, encodeShareCode } from '../share';
import { analyzeGenerated, configForTraits } from '../traitGenerator';
import type { TraitTag } from '../chartTraits';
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

/** 等間隔の流れで、2つ前の打鍵と同じ鍵盤が占める割合。何ミリ秒以内かで数えると BPM に左右されるので使わない */
function returnShare(chart: ChartData): number {
  const steps: { t: number; lanes: number[] }[] = [];
  for (const n of chart.notes) {
    if (n.l === 0) continue;
    const last = steps.at(-1);
    if (last && n.timeMs - last.t <= 2) last.lanes.push(n.l);
    else steps.push({ t: n.timeMs, lanes: [n.l] });
  }
  let total = 0;
  let returns = 0;
  for (let i = 2; i < steps.length; i++) {
    const gap = steps[i].t - steps[i - 1].t;
    if (gap > 130 || Math.abs(gap - (steps[i - 1].t - steps[i - 2].t)) > gap * 0.1) continue;
    for (const lane of steps[i].lanes) {
      total++;
      if (!steps[i - 1].lanes.includes(lane) && steps[i - 2].lanes.includes(lane)) returns++;
    }
  }
  return returns / total;
}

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

  it('Lv.12 までは平均密度が上がり、その上は平均を下げずに山が高くなる', () => {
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
    for (const id of ['stairs-24', 'sran-tateren', 'chord-recognition', 'cn-hold-tap']) {
      const contrast = ([12, 16] as const).map((level) => {
        const times = keyTimes(
          generateChart(applyLevelScaling({ ...DEFAULT_GENERATOR_CONFIG, measures: 64, seed: 11 }, level, id))
        );
        return peak(times, 4000) / ((times.length / (times.at(-1)! - times[0])) * 1000);
      });
      // CN は、どのレベルも CN のかたまりと CN のない所で濃淡を付けている。
      // 階段の実譜面は、Lv.12 と Lv.16 にあたる帯で濃淡がほとんど変わらない（1.66倍と1.62倍）
      if (id !== 'cn-hold-tap' && id !== 'stairs-24') expect(contrast[1], id).toBeGreaterThan(contrast[0]);
      expect(contrast[1], id).toBeGreaterThan(1.45);
    }
  });

  it('低いレベルから、濃い所と休める所がある', () => {
    for (const tag of ['randa', 'trill', 'axis', 'jack', 'chord', 'gachi', 'delay', 'sofran', 'scratch', 'cn'] as TraitTag[])
      for (const level of [1, 5, 9] as const) {
        const { config } = configForTraits({ ...DEFAULT_GENERATOR_CONFIG, measures: 64, seed: 11 }, level, [tag]);
        const times = keyTimes(generateChart(config));
        const average = (times.length / (times.at(-1)! - times[0])) * 1000;
        // 実譜面は ☆9〜☆11 で1.4〜1.6倍。変える前は1.1〜1.2倍だった
        expect(peak(times, 4000) / average, `${tag} Lv${level}`).toBeGreaterThan(1.25);
      }
  });

  it('ガチ押しは、同じ鍵盤を16分で続けない', () => {
    for (const level of [1, 8, 16] as const) {
      const { config } = configForTraits({ ...DEFAULT_GENERATOR_CONFIG, measures: 64, seed: 3 }, level, ['gachi']);
      const last = new Array<number>(8).fill(-1e9);
      let repeats = 0;
      const keys = generateChart(config).notes.filter((n) => n.l > 0);
      for (const n of keys) {
        if (n.timeMs - last[n.l] <= 16_500 / config.bpm) repeats++;
        last[n.l] = n.timeMs;
      }
      expect(repeats / keys.length, `Lv${level}`).toBeLessThan(0.03);
    }
  });

  it('ソフランは、速さが変わる所と基本の速さで流れる所の両方を持つ', () => {
    const { config } = configForTraits({ ...DEFAULT_GENERATOR_CONFIG, measures: 32 }, 8, ['sofran']);
    const bars = generateChart(config).measureStats.map((m) => m.bpm);
    const main = bars.filter((b) => b === config.bpm).length;
    expect(main / bars.length).toBeCloseTo(0.625, 1);
    expect(new Set(bars).size).toBe(4);
  });

  it('Lv.16 の乱打とディレイは、濃い所が20秒以上続くまとまりを2回持ち、谷でも途切れない', () => {
    for (const tags of [['randa'], ['delay'], ['randa', 'delay']] as TraitTag[][])
      for (const seed of [1, 2, 3]) {
        const base = { ...DEFAULT_GENERATOR_CONFIG, measures: 64, seed };
        const { config, missing } = configForTraits(base, 16, tags);
        const name = `${tags.join('+')} seed${seed}`;
        // ディレイだけの譜面は、☆12 S+ 帯の密度（平均 15.3〜19.4）に合わせて薄い
        const thin = tags.length === 1 && tags[0] === 'delay' ? 3 : 0;
        expect(missing, name).toEqual([]);
        const chart = generateChart(config);
        const times = keyTimes(chart);
        // 8秒の平均を1秒ずつずらして見る
        const means: number[] = [];
        for (let at = times[0]; at + 8000 <= times.at(-1)!; at += 1000)
          means.push(times.filter((t) => t >= at && t < at + 8000).length / 8);
        expect(Math.min(...means), name).toBeGreaterThan(11 - thin);
        const runs = means.map((m) => (m >= 21 - thin ? '1' : '0')).join('').split(/0+/).filter((r) => r.length + 7 >= 20);
        expect(runs.length, name).toBe(2);
        const average = (times.length / (times.at(-1)! - times[0])) * 1000;
        expect(average, name).toBeGreaterThan(19 - thin);
        expect(average, name).toBeLessThan(22.5 - thin);
      }
  });

  it('乱打の縦連は実譜面並みに少なく、Lv.16 は3つ以上の和音も混ざる', () => {
    for (const level of LEVELS)
      for (const seed of [1, 2, 3]) {
        const { config } = configForTraits({ ...DEFAULT_GENERATOR_CONFIG, measures: 64, seed }, level, ['randa']);
        const keys = generateChart(config).notes.filter((n) => n.l !== 0);
        const last = new Map<number, number>();
        let repeats = 0;
        for (const n of keys) {
          if (n.timeMs - (last.get(n.l) ?? -Infinity) <= (15_000 / config.bpm) * 1.1) repeats++;
          last.set(n.l, n.timeMs);
        }
        expect(repeats / keys.length, `Lv${level} seed${seed}`).toBeLessThan(0.02);
        if (level < 16) continue;
        const counts = new Map<number, number>();
        for (const n of keys) counts.set(Math.round(n.timeMs), (counts.get(Math.round(n.timeMs)) ?? 0) + 1);
        const sizes = [...counts.values()];
        const share = sizes.filter((s) => s >= 3).length / sizes.length;
        expect(share).toBeGreaterThan(0.15);
        expect(share).toBeLessThan(0.35);
      }
  });

  it('ディレイは、同じ鍵盤を詰めて続けず、折り返しとズレの割合が範囲に収まる', () => {
    for (const level of LEVELS)
      for (const seed of [1, 2, 3]) {
        const { config, missing } = configForTraits(
          { ...DEFAULT_GENERATOR_CONFIG, measures: 64, seed },
          level,
          ['delay']
        );
        const chart = generateChart(config);
        const last = new Map<number, number>();
        for (const n of chart.notes) {
          if (n.l === 0) continue;
          const gap = n.timeMs - (last.get(n.l) ?? -Infinity);
          expect(gap).toBeGreaterThan(100);
          last.set(n.l, n.timeMs);
        }
        const name = `Lv${level} seed${seed}`;
        expect(missing, name).toEqual([]);
        expect(returnShare(chart), name).toBeGreaterThan(0.08);
        expect(returnShare(chart), name).toBeLessThan(0.18);
        expect(analyzeGenerated(chart).shares.delay, name).toBeLessThan(0.25);
      }
  });

  it('乱打の折り返しは、残しつつ実譜面より多くならない', () => {
    for (const level of LEVELS)
      for (const seed of [1, 2, 3]) {
        const { config, missing } = configForTraits(
          { ...DEFAULT_GENERATOR_CONFIG, measures: 64, seed },
          level,
          ['randa']
        );
        const share = returnShare(generateChart(config));
        expect(missing).toEqual([]);
        expect(share, `Lv${level} seed${seed}`).toBeGreaterThan(0.05);
        expect(share, `Lv${level} seed${seed}`).toBeLessThan(0.25);
      }
  });

  it('傾向ごとに、参考にした帯が違う', () => {
    expect([levelBandLabel('randa', 1), levelBandLabel('randa', 16)]).toEqual(['☆9', '☆12 S+']);
    expect([1, 6, 11, 16].map((lv) => levelBandLabel('cn', lv as DifficultyLevel))).toEqual(['☆5', '☆9', '☆11上', '☆12 S+']);
    expect([levelBandLabel('gachi', 1), levelBandLabel('gachi', 16)]).toEqual(['☆10', '☆12 S+']);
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
