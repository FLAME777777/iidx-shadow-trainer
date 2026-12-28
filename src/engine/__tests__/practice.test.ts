import { describe, expect, it } from 'vitest';
import type { Profile } from '../ability/candidates';
import { PRACTICE_GOALS, makePractice, weakPoints } from '../ability/practice';
import { checkPractices, entryOf } from '../ability/practiceLog';
import { GENERATOR_VERSION } from '../limits';
import type { RunRecord } from '../runTypes';
import { fitAbility } from '../ability/model';
import { BMS_RADAR_AXES } from '../bms/bmsRadar';
import { analyzeGenerated } from '../traitGenerator';
import { generateChart } from '../generator';

/** 地力と、縦連の不得意だけを決めた人 */
function person(overall: number, jack = -0.6): Profile {
  const ability = fitAbility([], { now: 0 });
  for (const a of [ability.common, ...Object.values(ability.lamps)]) {
    a.overall = { value: overall, sd: 0.2 };
    a.traits.jack = { value: jack, sd: 0.05 };
  }
  return { domain: 'bms', now: 0, ability, overallOnly: ability, observations: [], candidates: [], rivals: [], scales: [] };
}

describe('苦手を埋める練習譜面', () => {
  it('狙った傾向が出ていて、本人の見込みが目標に近い譜面を作る', () => {
    const p = makePractice(person(13), 'jack', 'main', 5);
    expect(p.missed).toBe(false);
    expect(Math.abs(p.chance - PRACTICE_GOALS.main)).toBeLessThan(0.15);
    expect(p.spec.targetTags).toEqual(['jack']);
    expect(analyzeGenerated(generateChart(p.spec.config)).tags).toContain('jack');
    expect(p.spec.reason).toContain('縦連');
  });

  it('地力が高いほど難しく、慣らしは本番より易しい', () => {
    const level = (overall: number, stage: 'warmup' | 'main') => makePractice(person(overall), 'jack', stage, 5).level;
    expect(level(15, 'main')).toBeGreaterThan(level(12, 'main'));
    expect(level(13, 'warmup')).toBeLessThan(level(13, 'main'));
  });

  it('同じ Seed なら同じ譜面になる', () => {
    const [a, b] = [1, 2].map(() => makePractice(person(13), 'delay', 'main', 9).spec.config);
    expect(a).toEqual(b);
  });

  it('どの軸でも、狙いどおりの譜面を作れる', () => {
    for (const axis of BMS_RADAR_AXES) expect([axis, makePractice(person(13), axis, 'main', 3).missed]).toEqual([axis, false]);
  });

  it('出した見込みを、最初に通したプレイの結果と比べる', () => {
    const p = makePractice(person(13), 'jack', 'main', 5);
    expect(p.lamp).not.toBe('EASY');
    const entry = entryOf(p, 'jack', 'bms', Date.UTC(2026, 0, 1));
    const run = (startedAt: string, clearLamp: string, config = p.spec.config) =>
      ({ outcome: 'full', initialRate: 1, controls: [], startedAt, config, versions: { generator: GENERATOR_VERSION }, entry: { clearLamp, gaugeType: 'hard' } }) as unknown as RunRecord;
    const checks = checkPractices([entry], [run('2026-01-03', 'HARD CLEAR'), run('2026-01-02', 'FAILED'), run('2026-01-02', 'HARD CLEAR', { ...p.spec.config, seed: 99 })]);
    expect(checks[1]).toEqual({ stage: 'main', attempts: 1, cleared: 0, expected: p.chances.hard });
    expect(checks[0].attempts).toBe(0);
  });

  it('苦手と言い切れる傾向だけを出す。推定中と、誤差の範囲のものは出さない', () => {
    const profile = person(13);
    expect(weakPoints(profile).map((w) => w.axis)).toEqual(['jack']);
    profile.ability.common.traits.jack.sd = 0.4;
    expect(weakPoints(profile)).toEqual([]);
  });
});
