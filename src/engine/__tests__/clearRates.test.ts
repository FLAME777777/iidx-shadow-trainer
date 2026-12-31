import { describe, expect, it } from 'vitest';
import { generateChart } from '../generator';
import { PlaySession } from '../playSession';
import { parseBundle, serializeBundle } from '../runArchive';
import { replayRun } from '../replay';
import type { RunBundle } from '../runTypes';
import { DEFAULT_GENERATOR_CONFIG, DEFAULT_PLAY_SETTINGS } from '../share';
import type { MatchShift, SelectGauge } from '../types';
import { DEFAULT_RATES, STAGES, cleanRates, rateText, scoreText, stageOf, weigh } from '../versus/clearRates';

const CHART = generateChart({ ...DEFAULT_GENERATOR_CONFIG, measures: 16, seed: 3 });
const LAST = CHART.notes.length;

/** 先頭の early 個と、最後の late 個だけを逃す。段階は、記録と、保存して採点し直したものが同じになる */
function play(gauge: SelectGauge, shift: MatchShift, early: number, late: number) {
  const out: RunBundle[] = [];
  const s = new PlaySession(() => ({ settings: DEFAULT_PLAY_SETTINGS, rate: 1, gamepadId: null, estimatedHz: 60, appVersion: 't' }), (b) => out.push(b));
  s.setGaugeShift(shift);
  s.loadChart(CHART, 'regular', 1, gauge);
  s.resume(0);
  CHART.notes.forEach((n, i) => {
    if (i < early || i >= LAST - late) return;
    s.input({ lane: n.l, kind: 'press', source: 'gamepad', chartMs: n.timeMs, perfMs: n.timeMs, quantMs: 1 }, true);
  });
  s.finish('end', CHART.totalDurationMs, 0);
  const again = replayRun(parseBundle(JSON.parse(serializeBundle(out[0])))).getSnapshot();
  expect(stageOf(again, true)).toBe(out[0].record.stage);
  return { stage: out[0].record.stage, lamp: out[0].record.entry.clearLamp };
}

describe('達成した段階（MATCH-002）', () => {
  it.each(['under', 'freeze'] as const)('選んだゲージでクリアすると、そのゲージの段階になる（%s）', (shift) => {
    expect(play('normal', shift, 1, 0).stage).toBe('normal');
    expect(play('hard', shift, 1, 0).stage).toBe('hard');
    expect(play('ex-hard', shift, 1, 0).stage).toBe('ex-hard');
    expect(play('normal', shift, 0, 0).stage).toBe('full-combo');
  });

  it('失敗すると、下の HARD や NORMAL でクリアしていても EASY の段階になる', () => {
    expect(play('ex-hard', 'under', 8, 0)).toEqual({ stage: 'easy', lamp: 'HARD CLEAR' });
    expect(play('ex-hard', 'under', 30, 0)).toEqual({ stage: 'easy', lamp: 'CLEAR' });
  });

  it('EASY と ASSIST EASY の条件で、×1・×0.975・×0.95 に分かれる', () => {
    expect([4, 9, 14].map((n) => play('normal', 'under', 0, n).stage)).toEqual(['easy', 'assist-easy', 'failed']);
    expect((['easy', 'assist-easy', 'failed'] as const).map((s) => DEFAULT_RATES[s])).toEqual([1000, 975, 950]);
  });

  it('反応しなくなって終わったときは、その後の見逃しも数える', () => {
    // 曲の最後で HARD がなくなれば、EASY の条件はまだ満たしていることがある
    expect(play('ex-hard', 'freeze', 0, 6)).toEqual({ stage: 'assist-easy', lamp: 'FAILED' });
    expect(play('ex-hard', 'freeze', 8, 0)).toEqual({ stage: 'failed', lamp: 'FAILED' });
  });
});

describe('段階の倍率', () => {
  it('上の段階ほど高く、小数3桁まで表せる', () => {
    const list = STAGES.map((s) => DEFAULT_RATES[s]);
    expect(list).toEqual([...list].sort((a, b) => a - b));
    expect(new Set(list).size).toBe(7);
    expect(rateText(975)).toBe('×0.975');
    expect(scoreText(weigh(1234, 'assist-easy', DEFAULT_RATES))).toBe('1203.15');
    expect(scoreText(weigh(1234, 'failed', null))).toBe('1234');
  });

  it('範囲の外と、足りない値を断る', () => {
    expect(cleanRates({ ...DEFAULT_RATES, extra: 1 })).toEqual(DEFAULT_RATES);
    for (const bad of [null, {}, { ...DEFAULT_RATES, hard: 2001 }, { ...DEFAULT_RATES, hard: '1' }]) expect(() => cleanRates(bad)).toThrow('倍率');
  });
});
