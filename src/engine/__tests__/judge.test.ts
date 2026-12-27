import { describe, expect, it } from 'vitest';
import { generateChart, resolveEffectiveJackGuardMs } from '../generator';
import { JUDGE_TIMINGS, JudgeEngine, classifyDelta, computeDjLevel } from '../judge';
import { DEFAULT_GENERATOR_CONFIG } from '../share';
import type { ChartNote } from '../types';

function makeTapNote(id: number, timeMs: number, lane: number): ChartNote {
  return { id, t: timeMs / 500, timeMs, l: lane, type: 0 };
}

function makeCnNote(id: number, timeMs: number, endTimeMs: number, lane: number): ChartNote {
  return { id, t: timeMs / 500, timeMs, l: lane, type: 1, end: endTimeMs / 500, endTimeMs };
}

describe('judge.ts (PGREAT〜POOR / CN / FAST-SLOW / Virtual Gauge) & jackMode', () => {
  it('通常ノーツの判定窓・EXスコア・コンボ・FAST/SLOW を正確に分類する', () => {
    expect(classifyDelta(0, JUDGE_TIMINGS.normal.tap)).toBe('PGREAT');
    expect(classifyDelta(-16.5, JUDGE_TIMINGS.normal.tap)).toBe('PGREAT');
    expect(classifyDelta(-25, JUDGE_TIMINGS.normal.tap)).toBe('GREAT');
    expect(classifyDelta(70, JUDGE_TIMINGS.normal.tap)).toBe('GOOD');
    expect(classifyDelta(140, JUDGE_TIMINGS.normal.tap)).toBe('BAD');
    expect(classifyDelta(160, JUDGE_TIMINGS.normal.tap)).toBeNull();

    const engine = new JudgeEngine();
    const notes = [
      makeTapNote(1, 1000, 1),
      makeTapNote(2, 1500, 2),
      makeTapNote(3, 2000, 3),
      makeTapNote(4, 2500, 4),
    ];
    engine.reset(notes, 'normal');

    engine.handleInput(1, 'press', 1005, 100);  // PGREAT (+5ms)
    engine.handleInput(2, 'press', 1475, 200);  // GREAT (-25ms FAST)
    engine.handleInput(3, 'press', 2060, 300);  // GOOD (+60ms SLOW)
    engine.handleInput(4, 'press', 2630, 400);  // BAD (+130ms SLOW, コンボ切断)

    const snap = engine.getSnapshot();
    expect(snap.counts.PGREAT).toBe(1);
    expect(snap.counts.GREAT).toBe(1);
    expect(snap.counts.GOOD).toBe(1);
    expect(snap.counts.BAD).toBe(1);
    expect(snap.exScore).toBe(3);
    expect(snap.combo).toBe(0);
    expect(snap.maxCombo).toBe(3);
    expect(snap.fastCount).toBe(1);
    expect(snap.slowCount).toBe(2);
    expect(snap.consumedNoteIds.size).toBe(4);
  });

  it('空POORはコンボを切らず、見逃しPOORはコンボを切る', () => {
    const engine = new JudgeEngine();
    engine.reset([makeTapNote(1, 1000, 1), makeTapNote(2, 2000, 2)], 'normal');

    engine.handleInput(1, 'press', 1000, 100); // PGREAT -> combo 1
    engine.handleInput(1, 'press', 1100, 150); // 空POOR -> combo 維持
    expect(engine.getSnapshot().combo).toBe(1);
    expect(engine.getSnapshot().counts.emptyPoor).toBe(1);

    engine.update(2200, 300); // 2000ms のノーツ見逃し -> combo 0
    expect(engine.getSnapshot().combo).toBe(0);
    expect(engine.getSnapshot().counts.POOR).toBe(2);
  });

  it('空POORになるのは、同じレーンのノーツの500ms前から150ms後までだけ', () => {
    const countAt = (lane: number, timeMs: number, options?: { emptyPoorAnywhere: boolean }) => {
      const engine = new JudgeEngine(options);
      engine.reset([makeTapNote(1, 2000, 1), makeTapNote(2, 5000, 3)], 'normal');
      if (timeMs > 2000) engine.handleInput(1, 'press', 2000, 0);
      engine.update(timeMs, 0); // 見逃しによるゲージの減りを先に済ませる
      const before = engine.getSnapshot().gauge;
      const rec = engine.handleInput(lane, 'press', timeMs, 0);
      const { counts, gauge } = engine.getSnapshot();
      expect(rec === null).toBe(counts.emptyPoor === 0);
      expect(gauge < before).toBe(counts.emptyPoor === 1);
      return counts.emptyPoor;
    };
    expect(countAt(1, 1499)).toBe(0);
    expect(countAt(1, 1500)).toBe(1);
    expect(countAt(1, 1800)).toBe(1);
    expect(countAt(1, 2150)).toBe(1);
    expect(countAt(1, 2151)).toBe(0);
    expect(countAt(2, 1900)).toBe(0);
    expect(countAt(3, 9000)).toBe(0);
    expect(countAt(3, 9000, { emptyPoorAnywhere: true })).toBe(1);
  });

  it('CN の始点ホールド〜終点離し（completedCnIds）、途中離し・超過（failedCnIds）を正確に分離する', () => {
    const engine = new JudgeEngine();
    const notes = [
      makeCnNote(1, 1000, 2000, 1), // 正常始点 + 正常終点 -> completedCnIds
      makeCnNote(2, 3000, 4000, 2), // 途中離し -> failedCnIds（暗色残存）
      makeCnNote(3, 5000, 6000, 3), // 終点離し忘れ -> failedCnIds
    ];
    engine.reset(notes, 'normal');

    // CN #1: 正常完走
    engine.handleInput(1, 'press', 1000, 100);
    expect(engine.getSnapshot().holdingNoteIds.has(1)).toBe(true);
    engine.handleInput(1, 'release', 2010, 200);
    expect(engine.getSnapshot().holdingNoteIds.has(1)).toBe(false);
    expect(engine.getSnapshot().completedCnIds.has(1)).toBe(true);
    expect(engine.getSnapshot().failedCnIds.has(1)).toBe(false);
    expect(engine.getSnapshot().counts.PGREAT).toBe(2);

    // CN #2: 途中離し（-500ms）
    engine.handleInput(2, 'press', 3000, 300);
    engine.handleInput(2, 'release', 3500, 350);
    expect(engine.getSnapshot().failedCnIds.has(2)).toBe(true);
    expect(engine.getSnapshot().completedCnIds.has(2)).toBe(false);
    expect(engine.getSnapshot().counts.POOR).toBe(1);
    expect(engine.getSnapshot().combo).toBe(0);

    // CN #3: 押しっぱなし超過（6200ms）
    engine.handleInput(3, 'press', 5000, 500);
    engine.update(6200, 600);
    expect(engine.getSnapshot().holdingNoteIds.has(3)).toBe(false);
    expect(engine.getSnapshot().failedCnIds.has(3)).toBe(true);
    expect(engine.getSnapshot().counts.POOR).toBe(2);
  });

  it('EX-HARD 仮想ゲージは0%で DEAD を記録しつつ完走保証でプレイを継続できる', () => {
    const engine = new JudgeEngine();
    const notes = Array.from({ length: 10 }, (_, i) => makeTapNote(i + 1, 1000 + i * 500, 1));
    engine.reset(notes, 'ex-hard');

    // 6ノーツ見逃しで 100 - 18*6 <= 0 -> DEAD 記録
    engine.update(4000, 1000);
    const mid = engine.getSnapshot();
    expect(mid.gauge).toBe(0);
    expect(mid.gaugeDead).toBe(true);
    expect(mid.gaugeDeadAtMs).not.toBeNull();

    // 完走保証：残りのノーツは引き続き判定可能
    engine.handleInput(1, 'press', 5500, 1500);
    expect(engine.getSnapshot().counts.PGREAT).toBe(1);
    expect(computeDjLevel(0.9)).toBe('AAA');
  });

  it('resetFromTime で A-B ループ折り返し時の再判定が正常に機能する', () => {
    const engine = new JudgeEngine();
    const notes = [
      makeTapNote(1, 1000, 1),
      makeTapNote(2, 2000, 2),
      makeTapNote(3, 3000, 3),
    ];
    engine.reset(notes, 'normal');
    engine.resetFromTime(2000);

    expect(engine.getSnapshot().consumedNoteIds.has(1)).toBe(true);
    expect(engine.getSnapshot().consumedNoteIds.has(2)).toBe(false);
    engine.handleInput(2, 'press', 2000, 100);
    expect(engine.getSnapshot().counts.PGREAT).toBe(1);
  });

  it('REV-15: jackMode=strict は同一レーン最短間隔 75ms 以上を保証する', () => {
    expect(resolveEffectiveJackGuardMs(22, 'strict')).toBe(75);
    expect(resolveEffectiveJackGuardMs(60, 'wild')).toBe(20);

    const chart = generateChart({
      ...DEFAULT_GENERATOR_CONFIG,
      mode: 'sran',
      level: 16,
      bpm: 180,
      measures: 16,
      sranGuardMs: 22,
      jackMode: 'strict',
      seed: 202612,
    });
    const lastMs = new Array<number>(8).fill(-1e9);
    for (const n of chart.notes) {
      if (n.l >= 1) {
        expect(n.timeMs - lastMs[n.l]).toBeGreaterThanOrEqual(74.9);
        lastMs[n.l] = n.endTimeMs ?? n.timeMs;
      }
    }
  });
});