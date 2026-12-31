import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GAUGE_SHIFTS, pickGauge } from '../gaugeShift';
import { gaugeOutcomes } from '../gaugeOutcomes';
import { generateChart } from '../generator';
import { PlaySession } from '../playSession';
import { stageFailedMs } from '../quickRetry';
import type { Retry } from '../quickRetry';
import { replayRun, verifyReplay } from '../replay';
import { RESULT_RETRY_MS, ResultRetry } from '../resultRetry';
import { determineClearLamp } from '../resultStats';
import { parseBundle, serializeBundle } from '../runArchive';
import type { RunBundle } from '../runTypes';
import { DEFAULT_GENERATOR_CONFIG, DEFAULT_PLAY_SETTINGS } from '../share';
import type { GaugeShift, GaugeType } from '../types';

const CHART = generateChart({ ...DEFAULT_GENERATOR_CONFIG, measures: 32, seed: 3 });

/** 最初の miss 個を逃し、残りを全部 PGREAT で叩く */
function play(shift: GaugeShift, gauge: GaugeType, miss: number) {
  const bundles: RunBundle[] = [];
  const s = new PlaySession(() => ({ settings: DEFAULT_PLAY_SETTINGS, rate: 1, gamepadId: null, estimatedHz: 60, appVersion: 't' }), (b) => bundles.push(b));
  s.setGaugeShift(shift);
  s.loadChart(CHART, 'regular', 1, gauge);
  s.resume(0);
  const seen: GaugeType[] = [s.judge.getSnapshot().gaugeType];
  let failedAt: number | null = null;
  CHART.notes.forEach((n, i) => {
    if (i >= miss) s.input({ lane: n.l, kind: 'press', source: 'gamepad', chartMs: n.timeMs, perfMs: n.timeMs, quantMs: 1 }, true);
    s.frame(n.timeMs, n.timeMs);
    const { gaugeType } = s.judge.getSnapshot();
    if (seen.at(-1) !== gaugeType) seen.push(gaugeType);
    if (s.isFailed) failedAt ??= i;
  });
  s.finish('end', CHART.totalDurationMs, 0);
  const snapshot = s.judge.getSnapshot();
  return { seen, failedAt, snapshot, lamp: determineClearLamp(snapshot, true), bundle: bundles[0], history: s.judge.getGaugeHistory() };
}

describe('ゲージが0になったときの扱い（beatoraja の Gauge Auto Shift）', () => {
  it('選び方: under は選んだものから下、best は選んだものに関係なく、groove はすぐ NORMAL', () => {
    const v = (normal: number, hard: number, ex: number) => ({ normal, hard, 'ex-hard': ex });
    expect(pickGauge('under', 'ex-hard', v(90, 50, 10))).toBe('ex-hard');
    expect(pickGauge('under', 'ex-hard', v(90, 50, 0))).toBe('hard');
    expect(pickGauge('under', 'hard', v(90, 50, 10))).toBe('hard');
    expect(pickGauge('under', 'ex-hard', v(10, 0, 0))).toBe('normal');
    expect(pickGauge('best', 'normal', v(22, 100, 100))).toBe('ex-hard');
    expect(pickGauge('groove', 'ex-hard', v(22, 50, 0))).toBe('normal');
    expect(pickGauge('groove', 'ex-hard', v(22, 50, 1))).toBe('ex-hard');
  });

  it('EX-HARD は6回、HARD は14回以内の見逃しで0になる譜面で、設定ごとの進み方が変わる', () => {
    // 8個逃すと EX-HARD だけが、30個逃すと HARD も0になる
    expect(play('under', 'ex-hard', 8)).toMatchObject({ seen: ['ex-hard', 'hard'], lamp: 'HARD CLEAR', failedAt: null });
    expect(play('under', 'ex-hard', 30)).toMatchObject({ seen: ['ex-hard', 'hard', 'normal'], failedAt: null });
    expect(play('groove', 'ex-hard', 8).seen).toEqual(['ex-hard', 'normal']);
    expect(play('best', 'normal', 8)).toMatchObject({ seen: ['ex-hard', 'hard'], lamp: 'HARD CLEAR' });
    expect(play('under', 'normal', 8).seen).toEqual(['normal']);
    expect(play('continue', 'ex-hard', 8)).toMatchObject({ seen: ['ex-hard'], lamp: 'FAILED', failedAt: null });
    const end = play('end', 'ex-hard', 8);
    expect(end.failedAt).toBeGreaterThanOrEqual(5);
    expect(end.failedAt).toBeLessThan(12);
    expect(play('end', 'normal', 30).failedAt).toBeNull();
  });

  it('移った後のゲージは、最初からそのゲージだったときと同じ値と推移になる', () => {
    const shifted = play('under', 'ex-hard', 8);
    const plain = play('continue', 'hard', 8);
    expect(shifted.snapshot.gauge).toBe(plain.snapshot.gauge);
    expect(shifted.history).toEqual(plain.history);
  });

  it('記録から採点し直しても同じになる。設定を残すのは、ゲージを移すものだけ', () => {
    for (const shift of GAUGE_SHIFTS) {
      const { bundle, seen } = play(shift, 'ex-hard', 8);
      const back = parseBundle(JSON.parse(serializeBundle(bundle)));
      expect(verifyReplay(back).matches).toBe(true);
      expect(replayRun(back).getSnapshot().gaugeType).toBe(seen.at(-1));
      expect(back.record.gaugeShift).toBe(shift === 'end' || shift === 'continue' ? undefined : shift);
    }
    const raw = JSON.parse(serializeBundle(play('under', 'hard', 8).bundle));
    raw.record.gaugeShift = 'x';
    expect(() => parseBundle(raw)).toThrow('ゲージ');
    expect(gaugeOutcomes(play('best', 'normal', 8).bundle).map((o) => o.lamp)).toEqual(['CLEAR', 'HARD CLEAR', 'FAILED']);
  });
});

describe('STAGE FAILED の長さ', () => {
  it('beatoraja の形は 3.0秒、ほかは 1.5秒。自分で調整したときは、元にした形で決まる', () => {
    const at = (lanePreset: 'ac' | 'beatoraja' | 'lr2' | 'custom', laneBase: 'ac' | 'beatoraja' = 'ac') => stageFailedMs({ lanePreset, laneBase });
    expect([at('ac'), at('beatoraja'), at('lr2'), at('custom'), at('custom', 'beatoraja')]).toEqual([1500, 3000, 1500, 1500, 3000]);
  });
});

describe('リザルトの5鍵と7鍵', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const make = () => {
    const log: Retry[] = [];
    const r = new ResultRetry();
    return { log, r, press: (lane: number) => r.press(lane, (k) => log.push(k)) };
  };
  it('押し続けると、5鍵は違う配置、7鍵は同じ配置。両方なら5鍵', () => {
    for (const [lanes, kind] of [[[5], 'shuffled'], [[7], 'same'], [[7, 5], 'shuffled']] as const) {
      const { log, press } = make();
      lanes.forEach(press);
      vi.advanceTimersByTime(RESULT_RETRY_MS - 1);
      expect(log).toEqual([]);
      vi.advanceTimersByTime(5000);
      expect(log).toEqual([kind]);
    }
  });
  it('早く離せばやり直さない。取りやめた後も起きない', () => {
    const { log, r, press } = make();
    press(5);
    expect([r.release(1), r.release(5), r.release(5)]).toEqual([false, true, false]);
    press(7);
    r.cancel();
    vi.advanceTimersByTime(5000);
    expect(log).toEqual([]);
  });
});
