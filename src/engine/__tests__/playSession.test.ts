import { describe, expect, it } from 'vitest';
import { appendInfiniteMeasures, createPlacementProcessor, generateChart } from '../generator';
import { JUDGE_TIMINGS } from '../judge';
import { PlaySession } from '../playSession';
import { createRng } from '../prng';
import { buildDigest, replayRun, verifyReplay } from '../replay';
import { parseBundle, serializeBundle } from '../runArchive';
import type { InputSample, RunBundle } from '../runTypes';
import { DEFAULT_GENERATOR_CONFIG, DEFAULT_PLAY_SETTINGS } from '../share';
import type { ChartData, GaugeType, GeneratorConfig, JudgeTiming } from '../types';
import { isSameTiming } from '../weakness';

export function makeSession(rate = 1) {
  const bundles: RunBundle[] = [];
  const session = new PlaySession(
    () => ({
      settings: DEFAULT_PLAY_SETTINGS,
      rate,
      gamepadId: null,
      estimatedHz: 60,
      appVersion: 'test',
    }),
    (b) => bundles.push(b)
  );
  return { session, bundles };
}

/** 抜け・ズレ・空打ちを含む、人間らしい打鍵列を作る。 */
export function humanInputs(chart: ChartData, seed: number, fromMs = 0): InputSample[] {
  const rng = createRng(seed);
  const out: InputSample[] = [];
  const add = (lane: number, kind: 'press' | 'release', chartMs: number) =>
    out.push({ lane, kind, source: 'keyboard', chartMs, perfMs: chartMs, quantMs: 0 });
  for (const n of chart.notes) {
    if (n.timeMs < fromMs) continue;
    if (rng() < 0.12) continue;
    const t = n.timeMs + (rng() + rng() - 1) * 160;
    add(n.l, 'press', t);
    add(n.l, 'release', n.type === 1 ? n.endTimeMs! + (rng() - 0.6) * 300 : t + 20 + rng() * 60);
    if (rng() < 0.03) add(1 + Math.floor(rng() * 7), 'press', t + 40);
  }
  return out.sort((a, b) => a.chartMs - b.chartMs);
}

function play(chart: ChartData, gauge: GaugeType, hz: number, eventDelayMs = 0): RunBundle {
  const { session, bundles } = makeSession();
  session.loadChart(chart, 'regular', 1, gauge);
  session.resume(0);
  const inputs = humanInputs(chart, 99);
  let i = 0;
  for (let t = 0; t < chart.totalDurationMs; t += 1000 / hz) {
    while (i < inputs.length && inputs[i].chartMs + eventDelayMs <= t) session.input(inputs[i++], true);
    session.frame(t, t);
  }
  while (i < inputs.length) session.input(inputs[i++], true);
  session.finish('end', chart.totalDurationMs, 0);
  expect(bundles.length).toBe(1);
  return bundles[0];
}

const cfg = (p: Partial<GeneratorConfig>): GeneratorConfig => ({
  ...DEFAULT_GENERATOR_CONFIG,
  measures: 16,
  ...p,
});

describe('PlaySession と再生', () => {
  it('60/144/240Hz でも、イベント到着が遅れても、同じ打鍵なら成績・判定列・ゲージ推移が一致する', () => {
    for (const mode of ['mix', 'cn', 'soflan'] as const) {
      const chart = generateChart(cfg({ mode, level: 9, cnEnabled: true }));
      for (const gauge of ['normal', 'hard', 'ex-hard'] as const) {
        const a = play(chart, gauge, 60).record.digest;
        expect(a.counts.POOR).toBeGreaterThan(5);
        expect(play(chart, gauge, 144).record.digest).toEqual(a);
        expect(play(chart, gauge, 240).record.digest).toEqual(a);
        expect(play(chart, gauge, 60, 20).record.digest).toEqual(a);
      }
    }
  });

  it('2倍速でイベントが20ms遅れて届いても、窓の内側の打鍵を見逃しにしない', () => {
    const chart = generateChart(cfg({}));
    const n = chart.notes[0];
    const { session } = makeSession(2);
    session.loadChart(chart, 'regular', 1, 'normal');
    session.resume(0);
    session.frame(n.timeMs + 149 + 20 * 2, 0);
    session.input(
      { lane: n.l, kind: 'press', source: 'keyboard', chartMs: n.timeMs + 149, perfMs: 0, quantMs: 0 },
      true
    );
    expect(session.judge.getRecords().find((r) => r.noteId === n.id)?.judge).toBe('BAD');
  });

  it('フレームが大きく乱れて到着順が前後しても、記録からの再生は一致する', () => {
    const chart = generateChart(cfg({ mode: 'mix', level: 9 }));
    expect(verifyReplay(play(chart, 'hard', 7, 120)).matches).toBe(true);
  });

  it('空打ちの扱いが変わる前の記録は、当時の扱いで再生する', () => {
    let now = 0;
    let before = 0;
    // 1譜面では差が出ないこともあるので、何通りかの合計で比べる
    for (const seed of [1, 2, 3, 4, 5]) {
      const { record, chart: stored, inputs } = play(generateChart(cfg({ seed })), 'normal', 60);
      const old = { ...record, versions: { ...record.versions, judge: '1.1.0' } };
      const emptyPoors = (r: typeof record) =>
        buildDigest(replayRun({ record: r, chart: stored, inputs })).counts.emptyPoor;
      expect(emptyPoors(record)).toBe(record.digest.counts.emptyPoor);
      expect(emptyPoors(old)).toBeGreaterThanOrEqual(emptyPoors(record));
      now += emptyPoors(record);
      before += emptyPoors(old);
    }
    expect(before).toBeGreaterThan(now);
  });

  it('一時停止・倍率変更・ゲージ変更・判定OFF・無限モードの追記を挟んでも再生が一致する', () => {
    const chart = generateChart(cfg({ mode: 'mix', infinite: true, level: 8 }));
    const proc = createPlacementProcessor('h-random', 7, chart.config.sranGuardMs, chart.leadInBeats);
    chart.notes = proc.process(chart.notes);
    const { session, bundles } = makeSession();
    session.loadChart(chart, 'h-random', 7, 'normal');
    session.resume(0);
    const run = (from: number, to: number, judged = true) => {
      for (const s of humanInputs(chart, 5).filter((x) => x.chartMs >= from && x.chartMs < to)) {
        session.input(s, judged);
        if (judged) session.frame(s.chartMs + 8, 0);
      }
    };
    run(0, 9000);
    session.pause(9000);
    session.resume(9000);
    session.setRate(1.2, 9000);
    run(9000, 15000);
    session.setGaugeType('hard', 15000);
    run(15000, 20000);
    run(20000, 22000, false);
    appendInfiniteMeasures(chart, 16, proc);
    session.extendChart(22000);
    run(22000, 50000);
    session.pause(50000);

    const last = bundles.at(-1)!;
    expect(new Set(bundles.map((b) => b.record.id)).size).toBe(1);
    expect(last.record.outcome).toBe('interrupted');
    expect(last.record.controls.map((c) => c.type)).toEqual([
      'pause', 'resume', 'rate', 'gauge', 'extend', 'pause',
    ]);
    expect(last.record.entry.playbackRate).toBe(1);
    expect(last.record.entry.finalPlaybackRate).toBe(1.2);
    for (const b of bundles) expect(verifyReplay(b).matches).toBe(true);
  });

  it('終盤から始めて最後まで叩いても完走扱い・フルコンボにならない', () => {
    const chart = generateChart(cfg({}));
    const from = chart.notes[chart.notes.length - 20].timeMs;
    const { session, bundles } = makeSession();
    session.loadChart(chart, 'regular', 1, 'normal');
    session.restart('seek', from);
    session.resume(from);
    for (const n of chart.notes.filter((x) => x.timeMs >= from - 100)) {
      session.input(
        { lane: n.l, kind: 'press', source: 'keyboard', chartMs: n.timeMs, perfMs: 0, quantMs: 0 },
        true
      );
    }
    expect(session.finish('end', chart.totalDurationMs, 0)).toBe('partial');
    expect(bundles[0].record.entry.clearLamp).toBe('PRACTICE');
    expect(verifyReplay(bundles[0]).matches).toBe(true);
  });

  it('ループは1周ごとに別の記録になり、打鍵のない再生は残さない', () => {
    const chart = generateChart(cfg({}));
    const { session, bundles } = makeSession();
    session.loadChart(chart, 'regular', 1, 'normal');
    for (let pass = 0; pass < 3; pass++) {
      session.restart('loop', 3000);
      session.resume(3000);
      if (pass < 2) {
        for (const s of humanInputs(chart, pass, 3000).filter((x) => x.chartMs < 7000)) {
          session.input(s, true);
        }
      }
      session.finish('loop', 7000, 0);
    }
    expect(bundles.map((b) => b.record.outcome)).toEqual(['loop', 'loop']);
    expect(bundles[0].record.id).not.toBe(bundles[1].record.id);
    expect(bundles[0].record.chartHash).toBe(bundles[1].record.chartHash);
    for (const b of bundles) expect(verifyReplay(b).matches).toBe(true);
  });

  it('2万件を超える入力も欠けずに残る', () => {
    const { session, bundles } = makeSession();
    session.loadChart(generateChart(cfg({})), 'regular', 1, 'normal');
    session.resume(0);
    for (let i = 0; i < 25_000; i++) {
      session.input(
        { lane: 1, kind: i % 2 ? 'release' : 'press', source: 'gamepad', chartMs: i, perfMs: i, quantMs: 4 },
        true
      );
    }
    session.pause(25_000);
    expect(bundles[0].inputs.count).toBe(25_000);
    expect(bundles[0].inputs.chartMs[0]).toBe(0);
  });
});

describe('判定幅の設定', () => {
  const playWith = (timing: JudgeTiming, change?: JudgeTiming) => {
    const chart = generateChart(cfg({ seed: 5, cnEnabled: true }));
    const { session, bundles } = makeSession();
    session.setJudgeTiming(timing);
    session.loadChart(chart, 'regular', 1, 'normal');
    session.resume(0);
    if (change) session.setJudgeTiming(change);
    for (const input of humanInputs(chart, 99)) session.input(input, true);
    session.finish('end', chart.totalDurationMs, 0);
    return bundles[0];
  };

  it('使った設定と数値を記録し、同じ判定で再生できる', () => {
    const scores = (['hard', 'normal', 'easy'] as const).map((timing) => {
      const bundle = playWith(timing);
      expect(bundle.record.judgeTiming).toEqual({ id: timing, windows: JUDGE_TIMINGS[timing] });
      expect(bundle.record.entry.judgeTiming).toBe(timing);
      expect(verifyReplay(bundle).matches).toBe(true);
      expect(verifyReplay(parseBundle(JSON.parse(serializeBundle(bundle)))).matches).toBe(true);
      return bundle.record.digest.exScore;
    });
    expect(scores[0]).toBeLessThan(scores[1]);
    expect(scores[1]).toBeLessThan(scores[2]);
  });

  it('始めたプレイの途中で変えても、その記録には混ざらない', () => {
    expect(playWith('normal', 'easy').record).toMatchObject({
      judgeTiming: { id: 'normal' },
      digest: playWith('normal').record.digest,
    });
  });

  it('選べるようになる前の記録は normal として再生し、分析でも normal にだけ入れる', () => {
    const bundle = playWith('normal');
    delete bundle.record.judgeTiming;
    expect(verifyReplay(bundle).matches).toBe(true);
    expect(isSameTiming(bundle.record, 'normal')).toBe(true);
    expect(isSameTiming(bundle.record, 'easy')).toBe(false);
    expect(isSameTiming(playWith('easy').record, 'normal')).toBe(false);
  });

  it('取り込んだ記録の判定幅がおかしければ読まない', () => {
    const raw = JSON.parse(serializeBundle(playWith('easy')));
    raw.record.judgeTiming.windows.tap.GOOD = 5;
    expect(() => parseBundle(raw)).toThrow('判定幅');
  });
});

describe('曲を途中で終わらせる', () => {
  it('中断の記録が1つ残り、続きからは始まらない。判定の結果は、次に始めるまで残る', () => {
    const { session, bundles } = makeSession();
    const chart = generateChart(DEFAULT_GENERATOR_CONFIG);
    session.loadChart(chart, 'regular', 1, 'normal');
    session.resume(0);
    for (const i of humanInputs(chart, 5).filter((x) => x.chartMs < 12_000)) session.input(i, true);
    session.stop(12_000);
    expect(bundles.map((b) => b.record.outcome)).toEqual(['interrupted']);
    expect(session.judge.getSnapshot().judgedCount).toBeGreaterThan(0);
    session.resume(12_000);
    session.pause(13_000);
    expect(bundles.length).toBe(1);
    session.pause(13_000);
    expect(bundles.length).toBe(1);
    expect(verifyReplay(bundles[0]).matches).toBe(true);
  });
  it('全部のノーツを判定した後なら、最後まで通したことになる。1つでも残っていれば中断', () => {
    const chart = generateChart(DEFAULT_GENERATOR_CONFIG);
    const last = Math.max(...chart.notes.map((n) => n.endTimeMs ?? n.timeMs));
    const over = (at: number, kind: 'start' | 'loop' = 'start') => {
      const { session, bundles } = makeSession();
      session.loadChart(chart, 'regular', 1, 'normal');
      session.restart(kind, 0);
      session.resume(0);
      for (const i of humanInputs(chart, 5).filter((x) => x.chartMs < at)) session.input(i, true);
      session.frame(at, at);
      return { session, bundles, isOver: session.isOver };
    };
    expect([over(last - 5000).isOver, over(last + 2000).isOver, over(last + 2000, 'loop').isOver]).toEqual([false, true, false]);
    const { session, bundles } = over(last + 2000);
    session.finish('end', chart.totalDurationMs, last + 2000);
    expect(bundles.map((b) => b.record.outcome)).toEqual(['full']);
    expect(verifyReplay(bundles[0]).matches).toBe(true);
  });
});
