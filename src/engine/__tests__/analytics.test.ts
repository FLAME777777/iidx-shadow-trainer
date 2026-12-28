import { describe, expect, it } from 'vitest';
import {
  ALL_CHART_MODES,
  WEAKNESS_MENUS,
  buildCountermeasureLaunch,
  buildWeaknessMenuLaunch,
  computeAnalyticsProfile,
  sanitizeHistoryEntry,
} from '../analytics';
import { validateChart } from '../chartValidator';
import { generateChart } from '../generator';
import type { ChartMode, DifficultyLevel, PlayHistoryEntry } from '../types';

function makeEntry(
  id: string,
  mode: ChartMode,
  scoreRate: number,
  level: DifficultyLevel = 5,
  sdMs: number | null = 15
): PlayHistoryEntry {
  return {
    id,
    playedAt: '2026-12-25T00:00:00.000Z',
    mode,
    level,
    bpm: 180,
    playbackRate: 1.0,
    placement: 'regular',
    seed: 12345,
    scoreRate,
    exScore: Math.round(scoreRate * 1000),
    maxPossibleEx: 1000,
    djLevel: scoreRate >= 0.889 ? 'AAA' : 'AA',
    clearLamp: 'CLEAR',
    gaugeType: 'normal',
    missRate: 0.02,
    meanMs: 2.0,
    sdMs,
    weakestLane: null,
  };
}

describe('analytics.ts (BPIM2-Style Mode Profile & One-Click Countermeasures)', () => {
  it('12系統の得意・不得意平均差と信頼度・ランキングを正確に算出する', () => {
    const history: PlayHistoryEntry[] = [
      // randa: avg 0.90 (3回 -> medium)
      makeEntry('1', 'randa', 0.9, 6, 12),
      makeEntry('2', 'randa', 0.92, 6, 10),
      makeEntry('3', 'randa', 0.88, 6, 14),
      // scratch: avg 0.70 (2回 -> low)
      makeEntry('4', 'scratch', 0.68, 5, 24),
      makeEntry('5', 'scratch', 0.72, 5, 22),
      // stairs: avg 0.82 (1回 -> low)
      makeEntry('6', 'stairs', 0.82, 5, 16),
    ];

    // 総合平均 = (0.90*3 + 0.70*2 + 0.82) / 6 = 4.92 / 6 = 0.82
    const profile = computeAnalyticsProfile(history);
    expect(profile.totalPlays).toBe(6);
    expect(profile.playedModeCount).toBe(3);
    expect(profile.overallAvgScoreRate).toBeCloseTo(0.82, 4);

    const randaRow = profile.rows.find((r) => r.mode === 'randa')!;
    const scratchRow = profile.rows.find((r) => r.mode === 'scratch')!;
    const stairsRow = profile.rows.find((r) => r.mode === 'stairs')!;
    const cnRow = profile.rows.find((r) => r.mode === 'cn')!;

    expect(randaRow.diffFromOverallPct).toBeCloseTo(8.0, 1);
    expect(randaRow.status).toBe('strong');
    expect(randaRow.confidence).toBe('medium');

    expect(scratchRow.diffFromOverallPct).toBeCloseTo(-12.0, 1);
    expect(scratchRow.status).toBe('weak');
    expect(scratchRow.confidence).toBe('low');

    expect(stairsRow.diffFromOverallPct).toBeCloseTo(0.0, 1);
    expect(stairsRow.status).toBe('neutral');

    expect(cnRow.status).toBe('unplayed');
    expect(profile.topStrengths[0].mode).toBe('randa');
    expect(profile.topWeaknesses[0].mode).toBe('scratch');
  });

  it('履歴が0件でも安全に12系統の unplayed プロフィールを返す', () => {
    const profile = computeAnalyticsProfile([]);
    expect(profile.totalPlays).toBe(0);
    expect(profile.overallAvgScoreRate).toBeNull();
    expect(profile.rows.length).toBe(12);
    expect(profile.topWeaknesses).toEqual([]);
  });

  it('弱点別おすすめメニュー7選と全12系統のワンクリック対策設定がすべて有効な譜面を生成する', () => {
    expect(WEAKNESS_MENUS.length).toBe(7);
    for (const menu of WEAKNESS_MENUS) {
      const spec = buildWeaknessMenuLaunch(menu);
      const chart = generateChart({ ...spec.config, measures: 8, seed: 777 });
      const errors = validateChart(chart).filter((i) => i.severity === 'error');
      expect(errors, `menu=${menu.id}`).toEqual([]);
    }

    for (const mode of ALL_CHART_MODES) {
      const spec = buildCountermeasureLaunch(mode, 6, 4, true);
      expect(spec.playbackRate).toBe(0.95);
      const chart = generateChart({ ...spec.config, measures: 8, seed: 888 });
      const errors = validateChart(chart).filter((i) => i.severity === 'error');
      expect(errors, `mode=${mode}`).toEqual([]);
    }
  });
});

describe('CN の BMS 範囲の集計', () => {
  const entry = (id: string, scoreRate: number, extra: object = {}) =>
    sanitizeHistoryEntry({ id, playedAt: '2026-12-01T00:00:00.000Z', mode: 'cn', level: 10, scoreRate, ...extra })!;

  it('IIDX の範囲とは別の行にし、総合平均にも混ぜない', () => {
    const history = [entry('a', 0.9), entry('b', 0.8, { level: 12 }), entry('c', 0.4, { level: 4, cnRange: 'bms' })];
    const profile = computeAnalyticsProfile(history);
    const rows = profile.rows.filter((r) => r.mode === 'cn');
    expect(rows.map((r) => [r.cnRange, r.playCount, r.avgLevel])).toEqual([[undefined, 2, 11], ['bms', 1, 4]]);
    expect(rows[1].diffFromOverallPct).toBeNull();
    expect(profile.overallAvgScoreRate).toBeCloseTo(0.85);
    expect(profile.totalPlays).toBe(3);
    expect(profile.topWeaknesses).toEqual([]);
  });

  it('BMS の記録がなければ、行は増えない', () => {
    expect(computeAnalyticsProfile([entry('a', 0.9)]).rows).toHaveLength(12);
  });

  it('対策練習は、同じ範囲の譜面を開く', () => {
    expect(buildCountermeasureLaunch('cn', 4, 4, false, 'bms').config).toMatchObject({ cnRange: 'bms', level: 4 });
    expect(buildCountermeasureLaunch('cn', 4).config.cnRange).toBeUndefined();
  });
});
