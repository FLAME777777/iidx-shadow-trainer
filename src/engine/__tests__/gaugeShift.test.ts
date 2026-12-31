import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GAUGE_SHIFTS, pickGauge } from '../gaugeShift';
import { gaugeOutcomes } from '../gaugeOutcomes';
import { generateChart } from '../generator';
import { PlaySession } from '../playSession';
import { stageFailedMs } from '../quickRetry';
import type { Retry } from '../quickRetry';
import { replayRun, verifyReplay } from '../replay';
import { RESULT_RETRY_MS, ResultRetry } from '../resultRetry';
import { JudgeEngine } from '../judge';
import { computeResultSummary, determineClearLamp } from '../resultStats';
import { parseBundle, serializeBundle } from '../runArchive';
import { toPlayHistory } from '../runStore';
import type { RunBundle } from '../runTypes';
import { DEFAULT_GENERATOR_CONFIG, DEFAULT_PLAY_SETTINGS } from '../share';
import type { ChartNote, GaugeShift, GaugeType } from '../types';

const CHART = generateChart({ ...DEFAULT_GENERATOR_CONFIG, measures: 32, seed: 3 });

/** 最初の miss 個（と、late 番目から lateMiss 個）を逃し、残りを全部 PGREAT で叩く */
function play(shift: GaugeShift, gauge: GaugeType, miss: number, late = 0, lateMiss = 0) {
  const bundles: RunBundle[] = [];
  const s = new PlaySession(() => ({ settings: DEFAULT_PLAY_SETTINGS, rate: 1, gamepadId: null, estimatedHz: 60, appVersion: 't' }), (b) => bundles.push(b));
  s.setGaugeShift(shift);
  s.loadChart(CHART, 'regular', 1, gauge);
  s.resume(0);
  const seen: GaugeType[] = [s.judge.getSnapshot().gaugeType];
  let failedAt: number | null = null;
  CHART.notes.forEach((n, i) => {
    if (i >= miss && !(i >= late && i < late + lateMiss)) s.input({ lane: n.l, kind: 'press', source: 'gamepad', chartMs: n.timeMs, perfMs: n.timeMs, quantMs: 1 }, true);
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
    const v = (normal: number, hard: number, ex: number, easy = 0, assist = 0) => ({ 'assist-easy': assist, easy, normal, hard, 'ex-hard': ex });
    expect(pickGauge('under', 'ex-hard', v(90, 50, 10))).toBe('ex-hard');
    expect(pickGauge('under', 'ex-hard', v(90, 50, 0))).toBe('hard');
    expect(pickGauge('under', 'hard', v(90, 50, 10))).toBe('hard');
    // HARD の下も、NORMAL → EASY → ASSIST EASY の順に下がり、値が戻れば上がる（AID-011）
    expect(pickGauge('under', 'ex-hard', v(80, 0, 0, 90, 95))).toBe('normal');
    expect(pickGauge('under', 'ex-hard', v(79.9, 0, 0, 80, 95))).toBe('easy');
    expect(pickGauge('under', 'ex-hard', v(70, 0, 0, 79.9, 95))).toBe('assist-easy');
    expect(pickGauge('under', 'ex-hard', v(2, 0, 0, 2, 2))).toBe('assist-easy');
    expect(pickGauge('best', 'normal', v(2, 0, 0, 85, 90))).toBe('easy');
    // NORMAL より下がなかったころの記録
    expect(pickGauge('under', 'ex-hard', v(10, 0, 0, 90, 95), 'normal')).toBe('normal');
    expect(pickGauge('best', 'normal', v(22, 100, 100))).toBe('ex-hard');
    expect(pickGauge('groove', 'ex-hard', v(22, 50, 0))).toBe('normal');
    expect(pickGauge('groove', 'ex-hard', v(22, 50, 1))).toBe('ex-hard');
  });

  it('EX-HARD は6回、HARD は14回以内の見逃しで0になる譜面で、設定ごとの進み方が変わる', () => {
    // 8個逃すと EX-HARD だけが、30個逃すと HARD も0になる
    expect(play('under', 'ex-hard', 8)).toMatchObject({ seen: ['ex-hard', 'hard'], lamp: 'HARD CLEAR', failedAt: null });
    expect(play('under', 'ex-hard', 30)).toMatchObject({ seen: ['ex-hard', 'hard', 'assist-easy', 'normal'], lamp: 'CLEAR', failedAt: null });
    expect(play('groove', 'ex-hard', 8).seen).toEqual(['ex-hard', 'normal']);
    expect(play('best', 'normal', 8)).toMatchObject({ seen: ['ex-hard', 'hard'], lamp: 'HARD CLEAR' });
    // NORMAL も、80% に届くまでは下のゲージになる
    expect(play('under', 'normal', 8).seen).toEqual(['assist-easy', 'normal']);
    // HARD がなくなり、満タンの NORMAL になった後、最後の何個かを逃すと、EASY → ASSIST EASY の順に下がる
    const last = (n: number) => play('under', 'ex-hard', 30, CHART.notes.length - n, n).lamp;
    expect([last(3), last(4), last(9), last(14)]).toEqual(['CLEAR', 'EASY CLEAR', 'ASSIST CLEAR', 'FAILED']);
    expect(play('continue', 'ex-hard', 8)).toMatchObject({ seen: ['ex-hard'], lamp: 'FAILED', failedAt: null });
    const end = play('end', 'ex-hard', 8);
    expect(end.failedAt).toBeGreaterThanOrEqual(5);
    expect(end.failedAt).toBeLessThan(12);
    expect(play('end', 'normal', 30).failedAt).toBeNull();
  });

  it('曲の終わりの％で、EASY CLEAR と ASSIST CLEAR が付く。減り方は ASSIST EASY < EASY < NORMAL', () => {
    const { snapshot } = play('continue', 'normal', 0);
    const lamp = (gaugeType: GaugeType, gauge: number) => determineClearLamp({ ...snapshot, gaugeType, gauge, counts: { ...snapshot.counts, BAD: 1 } }, true);
    expect([lamp('easy', 80), lamp('easy', 79.9), lamp('assist-easy', 60), lamp('assist-easy', 59.9), lamp('normal', 80)]).toEqual(['EASY CLEAR', 'FAILED', 'ASSIST CLEAR', 'FAILED', 'CLEAR']);
    const after = (gauge: GaugeType) => {
      const judge = new JudgeEngine();
      judge.reset(CHART.notes, gauge);
      judge.update(CHART.notes[2].timeMs + 1000, 0);
      const n = judge.getSnapshot().counts.POOR;
      return [judge.getSnapshot().gauge, n];
    };
    const n = after('normal')[1];
    expect(n).toBeGreaterThan(1);
    expect([after('assist-easy')[0], after('easy')[0], after('normal')[0]]).toEqual([22 - 3 * n, 22 - 4.5 * n, 22 - 6 * n].map((v) => Math.max(2, v)));
  });

  it('NORMAL より下がなかったころの記録は、そのころのまま採点し直せる', () => {
    const { bundle } = play('under', 'ex-hard', 30);
    expect(bundle.record.gaugeFloor).toBe('assist-easy');
    const { gaugeFloor: _, ...old } = bundle.record;
    const seen = replayRun({ ...bundle, record: { ...old, finalWatermarkMs: null } }).getSnapshot().gaugeType;
    expect(['normal']).toContain(seen);
    const judge = new JudgeEngine();
    judge.reset(CHART.notes, 'ex-hard', undefined, 'under', 'normal');
    judge.update(CHART.notes[40].timeMs, 0);
    expect(judge.getSnapshot().gaugeType).toBe('normal');
    judge.reset(CHART.notes, 'ex-hard', undefined, 'under');
    judge.update(CHART.notes[40].timeMs, 0);
    expect(judge.getSnapshot().gaugeType).toBe('assist-easy');
    expect(play('continue', 'ex-hard', 2).bundle.record.gaugeFloor).toBeUndefined();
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
    expect(gaugeOutcomes(play('best', 'normal', 8).bundle).map((o) => o.lamp)).toEqual(['ASSIST CLEAR', 'EASY CLEAR', 'CLEAR', 'HARD CLEAR', 'FAILED']);
  });
});

describe('ノーツが反応しなくなる（大会とアリーナ）', () => {
  it('なくなった後は点数もコンボも増えず、曲は最後まで流れて FAILED になる', () => {
    const frozen = play('freeze', 'ex-hard', 8);
    const open = play('continue', 'ex-hard', 8);
    const { snapshot: s } = frozen;
    expect(s).toMatchObject({ frozen: true, gauge: 0, gaugeDead: true, exScore: 0, maxCombo: 0, judgedCount: s.totalJudgements });
    expect(open.snapshot.exScore).toBeGreaterThan(0);
    expect(s.gaugeDeadAtMs).toBe(open.snapshot.gaugeDeadAtMs);
    expect([s.counts.POOR, s.counts.emptyPoor]).toEqual([CHART.notes.length, 0]);
    expect([frozen.lamp, frozen.failedAt, frozen.bundle.record.outcome]).toEqual(['FAILED', null, 'full']);
    expect(frozen.history.at(-1)!.gauge).toBe(0);
  });

  it('なくならなければ、ふだんと同じ。NORMAL は変わらない', () => {
    expect(play('freeze', 'ex-hard', 2).snapshot).toEqual(play('continue', 'ex-hard', 2).snapshot);
    expect(play('freeze', 'normal', 30).snapshot).toEqual(play('continue', 'normal', 30).snapshot);
  });

  it('記録に残り、採点し直しても同じになる。鍵盤ごとの弱点と、腕前の分析には入らない', () => {
    const { bundle, snapshot } = play('freeze', 'hard', 30);
    const back = parseBundle(JSON.parse(serializeBundle(bundle)));
    expect(back.record.gaugeShift).toBe('freeze');
    expect(verifyReplay(back).matches).toBe(true);
    const judge = replayRun(back);
    const { laneStats } = computeResultSummary(CHART.notes, judge.getRecords(), judge.getSnapshot(), true);
    expect(laneStats.reduce((n, l) => n + l.totalNotes, 0)).toBeLessThan(30);
    expect(snapshot.judgedCount).toBeGreaterThan(100);
    const run = (b: RunBundle) => b.record;
    expect(toPlayHistory([run(bundle), run(play('freeze', 'hard', 2).bundle)])).toHaveLength(1);
  });

  it('押さえている CN と MSS も、なくなったところで切れる。HCN の増減も止まる', () => {
    const cn = { id: 100, l: 1, type: 1 as const, t: 1, end: 9, timeMs: 1000, endTimeMs: 9000, hell: true };
    const taps = Array.from({ length: 8 }, (_, i) => ({ id: i, l: 2, type: 0 as const, t: 2, timeMs: 2000 + i * 300 }));
    const judge = new JudgeEngine();
    judge.reset([cn, ...taps] as ChartNote[], 'ex-hard', undefined, 'freeze');
    judge.handleInput(1, 'press', 1000, 1000);
    judge.update(2500, 2500);
    expect(judge.getSnapshot().holdingNoteIds.has(100)).toBe(true);
    judge.update(5000, 5000);
    const dead = judge.getSnapshot();
    expect([dead.frozen, dead.holdingNoteIds.has(100), dead.failedCnIds.has(100)]).toEqual([true, false, true]);
    expect(judge.handleInput(1, 'release', 9000, 9000)).toBeNull();
    judge.update(20_000, 20_000);
    expect(judge.getSnapshot()).toMatchObject({ gauge: 0, exScore: 2, judgedCount: 10, totalJudgements: 10, counts: { emptyPoor: 0 } });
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
