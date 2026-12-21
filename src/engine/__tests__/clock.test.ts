import { describe, expect, it } from 'vitest';
import {
  ClockMap,
  FrameRateMonitor,
  InputRecorder,
  computeCalibrationStats,
  normalizeEventTimestamp,
} from '../clock';
import type { AudioContextLike } from '../clock';

describe('clock.ts (ClockMap / FrameRateMonitor / InputRecorder / Calibration)', () => {
  it('ClockMap が getOutputTimestamp の移動中央値から出力遅延を正確に補正し外れ値に耐える', () => {
    let ctxTime = 10.04;
    let outCtxTime = 10.0;
    let outPerfMs = 5000;

    const mockCtx: AudioContextLike = {
      get currentTime() {
        return ctxTime;
      },
      outputLatency: 0.04,
      getOutputTimestamp: () => ({ contextTime: outCtxTime, performanceTime: outPerfMs }),
    };

    const cm = new ClockMap(mockCtx, 5);

    // 正常サンプル（offset = 5.000s, latency = 40ms）
    for (let i = 0; i < 4; i++) {
      cm.sample(outPerfMs);
      ctxTime += 0.2;
      outCtxTime += 0.2;
      outPerfMs += 200;
    }

    // 1回だけ突発的な外れ値（+120ms 飛ぶ）を混入
    outCtxTime += 0.12;
    cm.sample(outPerfMs);

    expect(cm.isReady()).toBe(true);
    expect(cm.getMode()).toBe('outputTimestamp');
    expect(cm.getEstimatedOutputLatencyMs()).toBeCloseTo(40.0, 1);

    // 外れ値が混じっても中央値により perfMs=6000 -> audibleCtxSec=11.000s を正確に再現
    expect(cm.perfToAudibleCtxSec(6000)).toBeCloseTo(11.0, 3);
  });

  it('getOutputTimestamp が 0 を返す環境では outputLatency フォールバックへ安全に切り替わる', () => {
    const mockCtx: AudioContextLike = {
      currentTime: 2.05,
      outputLatency: 0.05,
      getOutputTimestamp: () => ({ contextTime: 0, performanceTime: 0 }),
    };

    const cm = new ClockMap(mockCtx);
    expect(cm.sample(1000)).toBe(true);
    expect(cm.getMode()).toBe('latencyFallback');
    expect(cm.getEstimatedOutputLatencyMs()).toBeCloseTo(50.0, 1);
    expect(cm.perfToAudibleCtxSec(1000)).toBeCloseTo(2.0, 3);
  });

  it('normalizeEventTimestamp は同一原点なら採用し、Unix Epoch 等は fallback へ切り替える', () => {
    expect(normalizeEventTimestamp(12345.6, 12350.0)).toBe(12345.6);
    expect(normalizeEventTimestamp(1766310000000, 12350.0)).toBe(12350.0);
    expect(normalizeEventTimestamp(Number.NaN, 500)).toBe(500);
  });

  it('FrameRateMonitor が 60Hz で低リフレッシュ警告を出し、144Hz では警告を出さない', () => {
    const m60 = new FrameRateMonitor(15);
    let t = 0;
    for (let i = 0; i < 15; i++) {
      m60.tick(t);
      t += 16.67;
    }
    const s60 = m60.getStats();
    expect(s60.estimatedHz).toBe(60);
    expect(s60.isLowRefreshWarning).toBe(true);

    const m144 = new FrameRateMonitor(15);
    t = 0;
    for (let i = 0; i < 15; i++) {
      m144.tick(t);
      t += 6.94;
    }
    const s144 = m144.getStats();
    expect(s144.estimatedHz).toBeGreaterThanOrEqual(140);
    expect(s144.isLowRefreshWarning).toBe(false);
  });

  it('computeCalibrationStats が既知 +50ms のズレを外れ値混入下でも正確に復元する', () => {
    const samples = [51, 49, 50, 52, 48, 50, 49, 51, -180, 195, 50, 49];
    const stats = computeCalibrationStats(samples);
    expect(stats).not.toBeNull();
    expect(stats!.recommendedJudgeOffsetMs).toBe(50);
    expect(stats!.sdMs).toBeLessThan(3);
    expect(computeCalibrationStats([10, 20])).toBeNull();
  });

  it('InputRecorder が judgeOffsetMs を適用した時刻を記録し、clear() で初期化できる', () => {
    const rec = new InputRecorder();
    const ev = rec.record(1, 'press', 'keyboard', 5025, 2025, 25, 0);
    expect(ev.chartTimeMs).toBe(2000);
    expect(rec.getPressCount()).toBe(1);
    rec.record(1, 'release', 'keyboard', 5100, 2100, 25, 0);
    expect(rec.getPressCount()).toBe(1);
    expect(rec.getEvents().length).toBe(2);
    rec.clear();
    expect(rec.getPressCount()).toBe(0);
    expect(rec.getEvents().length).toBe(0);
  });
});