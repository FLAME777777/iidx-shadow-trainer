import { describe, expect, it } from 'vitest';
import { validateChart } from '../chartValidator';
import { appendInfiniteMeasures, applyLevelScaling, generateChart } from '../generator';
import {
  PHRASE_MEASURES,
  RENSARA_STYLES,
  buildRensaraMeasure,
  rensaraDivision,
  runBeats,
  scratchMinGapMs,
} from '../rensaraPhrase';
import { DEFAULT_GENERATOR_CONFIG, sanitizeGeneratorConfig } from '../share';
import { configForTraits } from '../traitGenerator';
import type { ChartData, DifficultyLevel, GeneratorConfig, RensaraStyle } from '../types';

const LEVELS: DifficultyLevel[] = [1, 4, 8, 11, 16];
const rensara = (level: DifficultyLevel, patch: Partial<GeneratorConfig> = {}): GeneratorConfig => ({
  ...applyLevelScaling({ ...DEFAULT_GENERATOR_CONFIG, measures: 32 }, level, 'scratch-rensara-mix'),
  ...patch,
});

/** 小節ごとの皿の位置（小節頭からの拍） */
function bars(chart: ChartData): number[][] {
  const out = Array.from({ length: chart.totalMeasures }, (): number[] => []);
  for (const n of chart.notes) {
    if (n.l !== 0) continue;
    const at = n.t - chart.leadInBeats;
    const m = Math.floor(at / 4 + 1e-6);
    out[m].push(Number((at - m * 4).toFixed(3)));
  }
  return out;
}

describe('連皿のまとまり', () => {
  it('どの型・レベル・BPM・分割でも、続く枚数に応じた最小間隔を守る', () => {
    for (const style of RENSARA_STYLES)
      for (const level of LEVELS)
        for (const bpm of [90, 140, 180, 196, 230])
          for (const scratchRhythm of ['12', '16', '24', 'musical-mix'] as const) {
            const config = rensara(level, { bpm, scratchRhythm, rensaraStyles: [style] });
            const chart = generateChart(config);
            const times = chart.notes.filter((n) => n.l === 0).map((n) => n.timeMs);
            for (const count of [3, 5, 9, 17]) {
              // count 枚が続く所では、その中の最も広い間隔が下限以上
              for (let i = 0; i + count <= times.length; i++) {
                let widest = 0;
                for (let k = 1; k < count; k++) widest = Math.max(widest, times[i + k] - times[i + k - 1]);
                expect(widest).toBeGreaterThanOrEqual(scratchMinGapMs(config, count) - 1);
              }
            }
            expect(validateChart(chart).filter((i) => i.severity === 'error')).toEqual([]);
          }
  });

  it('低いレベル・長い連皿ほど間隔を広く取り、指定した値を優先する', () => {
    const at = (level: DifficultyLevel, count: number) => scratchMinGapMs({ level }, count);
    for (const count of [3, 5, 9, 17]) {
      const gaps = Array.from({ length: 16 }, (_, i) => at((i + 1) as DifficultyLevel, count));
      expect(gaps).toEqual([...gaps].sort((a, b) => b - a));
    }
    expect([3, 5, 9, 17].map((count) => at(16, count))).toEqual([51, 60, 67, 71]);
    const config = rensara(1, { bpm: 150, scratchRhythm: '24' });
    expect(rensaraDivision(config)).toBeLessThan(24);
    expect(rensaraDivision({ ...config, scratchMinGapMs: 60 })).toBe(24);
  });

  it('最上位レベルでは、4枚までの束に51msを使える', () => {
    const config = rensara(16, { bpm: 196, measures: 64, rensaraStyles: ['burst'] });
    const times = generateChart(config).notes.filter((n) => n.l === 0).map((n) => n.timeMs);
    const gaps = times.slice(1).map((t, i) => t - times[i]);
    expect(Math.min(...gaps)).toBeCloseTo(51, 0);
    let run = 1;
    for (const gap of gaps) {
      run = gap < 59 ? run + 1 : 1;
      expect(run).toBeLessThanOrEqual(4);
    }
  });

  it('1・2小節目は同じ形、3小節目は変化し、4小節目は拍で終わって4拍目を空ける', () => {
    for (const style of RENSARA_STYLES)
      for (const level of LEVELS)
        for (let seed = 1; seed <= 20; seed++) {
          const config = rensara(level, { seed, rensaraStyles: [style] });
          for (const phrase of [0, 1, 3, 4, 5, 7]) {
            const [first, second, third, last] = Array.from({ length: PHRASE_MEASURES }, (_, place) =>
              buildRensaraMeasure(config, config.bpm, phrase, place, false).flatMap(runBeats)
            );
            expect(first.length).toBeGreaterThanOrEqual(3);
            if (second.length === 0) {
              // 皿が少ないまとまりは1小節おき
              expect(third.length).toBeGreaterThanOrEqual(3);
              expect(last).toEqual([]);
              continue;
            }
            expect(second).toEqual(first);
            // 小節をまたいで続く長い連皿は、変化を付けない
            if (first.at(-1) !== 3.75) expect(third).not.toEqual(first);
            expect(last.at(-1)! % 1).toBeCloseTo(0);
            expect(last.at(-1)).toBeLessThanOrEqual(3);
          }
        }
  });

  it('16小節の中に、休みの区間と濃い区間がある', () => {
    for (const level of LEVELS) {
      const totals = [0, 0, 0];
      for (let seed = 1; seed <= 20; seed++) {
        const counts = bars(generateChart(rensara(level, { seed, measures: 16, bss: 'off', mss: 'off' }))).map((b) => b.length);
        expect(counts.slice(8, 10)).toEqual([0, 0]);
        totals.forEach((_, i) => {
          totals[i] += counts.slice(i * 4, i * 4 + 4).reduce((a, b) => a + b, 0);
        });
      }
      expect(totals[2]).toBeLessThan(totals[0]);
      expect(totals[1]).toBeGreaterThan(totals[0]);
    }
  });

  it('連皿の間の鍵盤は、皿と同時に来る', () => {
    for (const style of RENSARA_STYLES)
      for (const level of LEVELS) {
        const chart = generateChart(rensara(level, { rensaraStyles: [style] }));
        const scratch = chart.notes.filter((n) => n.l === 0).map((n) => n.timeMs);
        const near = chart.notes.filter(
          (n) =>
            n.l !== 0 &&
            scratch.some((t) => Math.abs(t - n.timeMs) > 1 && Math.abs(t - n.timeMs) < 45)
        );
        expect(near).toEqual([]);
      }
  });

  it('型ごとに、上のレベルで伸びるものが違う', () => {
    const measure = (style: RensaraStyle) => {
      const lengths: number[] = [];
      let fast = 0;
      let keysIn = 0;
      let inSec = 0;
      let keysOut = 0;
      let outSec = 0;
      for (let seed = 1; seed <= 10; seed++) {
        const config = rensara(13, { seed, measures: 32, rensaraStyles: [style] });
        const chart = generateChart(config);
        const s = chart.notes.filter((n) => n.l === 0);
        const beat = 60000 / config.bpm;
        let run = [s[0].timeMs];
        const spans: [number, number][] = [];
        for (let i = 1; i <= s.length; i++) {
          const gap = i < s.length ? s[i].timeMs - s[i - 1].timeMs : Infinity;
          if (gap < beat * 0.2) fast++;
          if (gap < beat * 0.3) run.push(s[i].timeMs);
          else {
            if (run.length >= 3) {
              lengths.push(run.length);
              spans.push([run[0] - 20, run.at(-1)! + 20]);
            }
            if (i < s.length) run = [s[i].timeMs];
          }
        }
        const keys = chart.notes.filter((n) => n.l !== 0);
        const inside = keys.filter((n) => spans.some(([a, b]) => n.timeMs >= a && n.timeMs <= b)).length;
        const sec = spans.reduce((sum, [a, b]) => sum + b - a, 0) / 1000;
        keysIn += inside;
        inSec += sec;
        keysOut += keys.length - inside;
        outSec += chart.totalDurationMs / 1000 - sec;
      }
      return {
        longest: Math.max(...lengths),
        even: lengths.filter((l) => l % 2 === 0).length / lengths.length,
        fast,
        keys: keysIn / inSec / (keysOut / outSec),
      };
    };
    const [stamina, tricky, burst, combat] = RENSARA_STYLES.map(measure);
    expect(stamina.longest).toBeGreaterThan(Math.max(tricky.longest, burst.longest, combat.longest));
    expect(tricky.even).toBeGreaterThan(stamina.even * 2);
    expect(burst.fast).toBeGreaterThan(tricky.fast);
    expect(stamina.fast + combat.fast).toBe(0);
    expect(combat.keys).toBeGreaterThan(Math.max(stamina.keys, tricky.keys, burst.keys));
  });

  it('2つの型を選ぶと、まとまりごとに切り替わる', () => {
    const config = rensara(16, { rensaraStyles: ['stamina', 'burst'] });
    const hasFast = (phrase: number) =>
      [0, 1, 2, 3].some((p) =>
        buildRensaraMeasure(config, 150, phrase, p, false).some((r) => r.perBeat === 6)
      );
    // 休み（3つめごと）を除いて数え、体力型の番には24分が出ない
    for (const phrase of [0, 3, 5, 8]) expect(hasFast(phrase)).toBe(false);
    expect([1, 4, 7, 9].some(hasFast)).toBe(true);
  });

  it('無限モードで継ぎ足しても、最初から長く作ったときと皿の並びが同じ', () => {
    const chart = generateChart(rensara(8, { infinite: true }));
    while (chart.totalMeasures < 96) appendInfiniteMeasures(chart, 16);
    const long = generateChart(rensara(8, { measures: 96 }));
    expect(bars(chart).slice(0, 96)).toEqual(bars(long));
  });

  it('ほかの傾向と混ぜても連皿が残る', () => {
    for (const level of LEVELS)
      for (const other of ['randa', 'scratch'] as const) {
        const { missing } = configForTraits(DEFAULT_GENERATOR_CONFIG, level, ['rensara', other]);
        expect(missing, `Lv${level} ${other}`).not.toContain('rensara');
      }
  });

  it('最小間隔は範囲に収め、指定しなければ項目を持たない', () => {
    const { min, max } = { min: 40, max: 200 };
    expect(sanitizeGeneratorConfig({ ...rensara(5), scratchMinGapMs: 5 }).scratchMinGapMs).toBe(min);
    expect(sanitizeGeneratorConfig({ ...rensara(5), scratchMinGapMs: 999 }).scratchMinGapMs).toBe(max);
    expect('scratchMinGapMs' in sanitizeGeneratorConfig(rensara(5))).toBe(false);
    expect(
      sanitizeGeneratorConfig({ ...rensara(5), rensaraStyles: ['burst', 'x', 'stamina'] }).rensaraStyles
    ).toEqual(['stamina', 'burst']);
    expect('rensaraStyles' in sanitizeGeneratorConfig(rensara(5))).toBe(false);
  });
});
