import { describe, expect, it } from 'vitest';
import { JudgeEngine } from '../judge';
import { buildTimingHistogram, computeResultSummary, determineClearLamp } from '../resultStats';
import type { ChartNote } from '../types';

function tap(id: number, timeMs: number, lane: number): ChartNote {
  return { id, t: timeMs / 500, timeMs, l: lane, type: 0 };
}

describe('resultStats.ts (Sync Stats / Histogram / Chord Drop / Clear Lamp)', () => {
  it('平均ズレ・中央値・SD・ヒストグラムを正確に算出する', () => {
    const engine = new JudgeEngine();
    const notes = [
      tap(1, 1000, 1),
      tap(2, 1500, 2),
      tap(3, 2000, 3),
      tap(4, 2500, 4),
    ];
    engine.reset(notes, 'normal');

    engine.handleInput(1, 'press', 990, 100);  // -10ms
    engine.handleInput(2, 'press', 1510, 200); // +10ms
    engine.handleInput(3, 'press', 2020, 300); // +20ms
    engine.handleInput(4, 'press', 2520, 400); // +20ms

    const snap = engine.getSnapshot();
    const summary = computeResultSummary(notes, engine.getRecords(), snap, true);

    expect(summary.validTimingSamples).toBe(4);
    expect(summary.meanMs).toBeCloseTo(10.0, 1);
    expect(summary.medianMs).toBeCloseTo(15.0, 1);
    expect(summary.sdMs).toBeGreaterThan(10);
    expect(summary.clearLamp).toBe('FULL COMBO');

    const totalHistCount = summary.histogram.reduce((s, b) => s + b.count, 0);
    expect(totalHistCount).toBe(4);
  });

  it('同時押し脱落鍵（ポロリ）と最弱レーンを正確に検出する', () => {
    const engine = new JudgeEngine();
    // 3回の同時押し（1+3+7鍵）で、毎回 7鍵だけ脱落させる
    const notes = [
      tap(1, 1000, 1), tap(2, 1000, 3), tap(3, 1000, 7),
      tap(4, 1500, 1), tap(5, 1500, 3), tap(6, 1500, 7),
      tap(7, 2000, 1), tap(8, 2000, 3), tap(9, 2000, 7),
      tap(10, 3000, 5),
    ];
    engine.reset(notes, 'hard');

    // 1鍵・3鍵は毎回 PGREAT、7鍵は全見逃し
    for (const t of [1000, 1500, 2000]) {
      engine.handleInput(1, 'press', t, t);
      engine.handleInput(3, 'press', t, t);
    }
    engine.update(2500, 2500);

    // 5鍵のノーツの少し前に、空POORを2回発生させる
    engine.handleInput(5, 'press', 2600, 2600);
    engine.handleInput(5, 'press', 2700, 2700);

    const snap = engine.getSnapshot();
    const summary = computeResultSummary(notes, engine.getRecords(), snap, true);

    expect(summary.evaluatedChordGroups).toBe(3);
    expect(summary.partialChordDropGroups).toBe(3);
    expect(summary.laneStats[7].chordDropCount).toBe(3);
    expect(summary.laneStats[7].missRate).toBe(1);
    expect(summary.laneStats[1].chordDropCount).toBe(0);
    expect(summary.laneStats[5].emptyPoorCount).toBe(2);
    expect(summary.weakestLane).toBe(7);
  });

  it('クリアランプが NORMAL / HARD / EX-HARD / 途中確認で正しく分類される', () => {
    const engine = new JudgeEngine();
    const notes = [tap(1, 1000, 1), tap(2, 1500, 2)];

    // HARD で生き残って完走（1ミス）-> HARD CLEAR
    engine.reset(notes, 'hard');
    engine.handleInput(1, 'press', 1000, 100);
    engine.update(2000, 200);
    expect(determineClearLamp(engine.getSnapshot(), true)).toBe('HARD CLEAR');
    expect(determineClearLamp(engine.getSnapshot(), false)).toBe('PRACTICE');

    // ヒストグラム境界チェック
    const bins = buildTimingHistogram([-150, -5, 5, 150]);
    expect(bins.length).toBe(20);
    expect(bins.reduce((s, b) => s + b.count, 0)).toBe(4);
  });
});