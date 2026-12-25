import { describe, expect, it } from 'vitest';
import { validateChart } from '../chartValidator';
import {
  TRAINING_PRESETS,
  appendInfiniteMeasures,
  applyLevelScaling,
  createPlacementProcessor,
  generateChart,
  getGachiIntervalInfo,
  rebuildMeasureStats,
  rescaleLevelKeepingEdits,
  resolveGachiDivision,
} from '../generator';
import { DEFAULT_GENERATOR_CONFIG } from '../share';
import type { ChartMode, DifficultyLevel, PlacementOption } from '../types';

const ALL_MODES: ChartMode[] = [
  'randa',
  'stairs',
  'gachi',
  'chord',
  'scratch',
  'cn',
  'sran',
  'zure',
  'soflan',
  'axis',
  'drill',
  'mix',
];

const ALL_PLACEMENTS: PlacementOption[] = [
  'regular',
  'mirror',
  'random',
  'r-random',
  's-random',
  'h-random',
  's-random-pure',
  'all-scratch',
  'no-scratch',
  'alt-mirror',
];

describe('generator.ts & chartValidator.ts', () => {
  it('同じ設定＋同じSeedで100%同一の譜面が再現される', () => {
    const c1 = generateChart({ ...DEFAULT_GENERATOR_CONFIG, mode: 'mix', seed: 987654 });
    const c2 = generateChart({ ...DEFAULT_GENERATOR_CONFIG, mode: 'mix', seed: 987654 });
    expect(c1.notes).toEqual(c2.notes);
    expect(c1.measureStats).toEqual(c2.measureStats);
  });

  it('全12モードで validateChart のエラーが 0 件になる', () => {
    for (const mode of ALL_MODES) {
      const cfg = { ...DEFAULT_GENERATOR_CONFIG, mode, measures: 16, seed: 424242 };
      const chart = generateChart(cfg);
      const errors = validateChart(chart).filter((i) => i.severity === 'error');
      expect(errors, `mode=${mode}`).toEqual([]);
      expect(chart.notes.length).toBeGreaterThan(0);
    }
  });

  it('全17プリセット × 代表レベル(1, 5, 10, 15)で整合性エラーが 0 件になる', () => {
    const testLevels: DifficultyLevel[] = [1, 5, 10, 15];
    for (const preset of TRAINING_PRESETS) {
      for (const lv of testLevels) {
        const cfg = applyLevelScaling({ ...DEFAULT_GENERATOR_CONFIG, measures: 16, seed: 1000 + lv }, lv, preset.id);
        const chart = generateChart(cfg);
        const errors = validateChart(chart).filter((i) => i.severity === 'error');
        expect(errors, `preset=${preset.id} lv=${lv}`).toEqual([]);
      }
    }
  });

  it('REV-01: 超高密度ガチ押し Lv.14〜16 で7個全押しが発生し、かつ2連続しない', () => {
    const levels: DifficultyLevel[] = [14, 15, 16];
    for (const lv of levels) {
      let totalSevens = 0;
      let consecutiveSevens = 0;

      for (let seed = 1; seed <= 10; seed++) {
        const cfg = applyLevelScaling(
          { ...DEFAULT_GENERATOR_CONFIG, measures: 32, seed },
          lv,
          'gachi-16th-st'
        );
        const chart = generateChart(cfg);
        const groups = new Map<number, number>();
        for (const n of chart.notes) {
          if (n.l === 0) continue;
          const key = Math.round(n.timeMs);
          groups.set(key, (groups.get(key) ?? 0) + 1);
        }
        const sortedCounts = Array.from(groups.entries())
          .sort((a, b) => a[0] - b[0])
          .map((e) => e[1]);

        let prev7 = false;
        for (const cnt of sortedCounts) {
          if (cnt === 7) {
            totalSevens++;
            if (prev7) consecutiveSevens++;
            prev7 = true;
          } else {
            prev7 = false;
          }
        }
      }
      expect(totalSevens, `Lv.${lv} should contain 7-key chords`).toBeGreaterThan(0);
      expect(consecutiveSevens, `Lv.${lv} must not have consecutive 7-key chords`).toBe(0);
    }
  });

  it('REV-02: ガチ押し自動間隔は Lv.1 × 高BPM(220〜340) でも安全下限 145ms を守る', () => {
    for (const bpm of [220, 260, 300, 340]) {
      const div = resolveGachiDivision(bpm, 'auto', 1);
      expect(div).toBe(4);
      const info = getGachiIntervalInfo(bpm, 'auto', 1);
      expect(info.intervalMs).toBeGreaterThanOrEqual(info.minAllowedMs);
      expect(info.belowMinWarning).toBe(false);
    }
    // 手動16分指定で安全下限を下回った場合は警告フラグが立つ
    const manualWarn = getGachiIntervalInfo(240, 16, 1);
    expect(manualWarn.belowMinWarning).toBe(true);
  });

  it('全10種の配置オプション適用後も CN 衝突・集計不一致が発生しない', () => {
    const base = generateChart({
      ...DEFAULT_GENERATOR_CONFIG,
      mode: 'cn',
      level: 8,
      measures: 16,
      seed: 55555,
    });

    for (const pl of ALL_PLACEMENTS) {
      const proc = createPlacementProcessor(pl, 7777, base.config.sranGuardMs, base.leadInBeats);
      const notes = proc.process(base.notes);
      const stats =
        pl === 'all-scratch' || pl === 'no-scratch'
          ? rebuildMeasureStats(base.measureStats, notes, base.leadInBeats)
          : base.measureStats;
      const errors = validateChart({ ...base, notes, measureStats: stats }).filter(
        (i) => i.severity === 'error'
      );
      expect(errors, `placement=${pl}`).toEqual([]);
    }
  });

  it('無限モードのチャンク追記後も時間順・集計整合性が保たれる', () => {
    const chart = generateChart({ ...DEFAULT_GENERATOR_CONFIG, infinite: true, mode: 'mix', seed: 1234 });
    const proc = createPlacementProcessor('h-random', 9999, chart.config.sranGuardMs, chart.leadInBeats);
    chart.notes = proc.process(chart.notes);
    appendInfiniteMeasures(chart, 16, proc);
    expect(chart.totalMeasures).toBe(48);
    const errors = validateChart(chart).filter((i) => i.severity === 'error');
    expect(errors).toEqual([]);
  });

  it('プリセット選択中にレベルを変えても、利用者が選んだ MIX 要素が残る', () => {
    const preset = applyLevelScaling(DEFAULT_GENERATOR_CONFIG, 5, 'all-mix');
    const edited = { ...preset, mixModes: ['cn' as const, 'scratch' as const] };
    const next = rescaleLevelKeepingEdits(edited, 9, 'all-mix');
    expect(next.mixModes).toEqual(['cn', 'scratch']);
    expect(next.level).toBe(9);
    // 触っていない設定は従来と同じ結果になる
    expect(rescaleLevelKeepingEdits(preset, 9, 'all-mix')).toEqual(
      applyLevelScaling(preset, 9, 'all-mix')
    );
    // 低レベルで自動的に粗くなった階段は、レベルを戻せば元の細かさに戻る
    const stairs = applyLevelScaling(DEFAULT_GENERATOR_CONFIG, 8, 'stairs-24');
    const low = rescaleLevelKeepingEdits(stairs, 2, 'stairs-24');
    expect(low.stairsDivision).toBe(16);
    expect(rescaleLevelKeepingEdits(low, 8, 'stairs-24').stairsDivision).toBe(24);
  });
});
