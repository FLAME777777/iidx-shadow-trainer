import { describe, expect, it } from 'vitest';
import { chartFromNotes } from '../chartFromNotes';
import { bmsToChart, packBms, readBmsChart, unpackBms } from '../bms/bmsChart';
import { computeChartHash } from '../chartHash';
import { timeMsToBeatAndBpm } from '../generator';
import { buildPlayChart } from '../playChart';
import { analyzePlay } from '../playAnalysis';
import { PlaySession } from '../playSession';
import { replayRun } from '../replay';
import { parseBundle, serializeBundle } from '../runArchive';
import { bmsRuns, completeRuns, toPlayHistory } from '../runStore';
import type { RunBundle } from '../runTypes';
import { DEFAULT_PLAY_SETTINGS } from '../share';
import type { ChartSource } from '../types';
import { verifyRun } from '../versus/verifyRun';

/** 速さの変化・停止・短い小節・LN を含む、作り物の譜面 */
const TEXT = `
#TITLE テスト
#BPM 120
#STOP01 96
#BPM02 240
#00111:01010101
#00116:00010000
#00202:0.75
#00212:010101
#00309:0001
#00313:01000001
#00408:02
#00451:01000100
#00418:01010101
#00519:0101010101010101
`;
const SOURCE: ChartSource = { kind: 'bms', md5: 'a'.repeat(32), title: 'テスト', artist: '', level: '12' };
const { data } = readBmsChart(new TextEncoder().encode(TEXT));
const chart = bmsToChart(data, SOURCE);

describe('BMS を遊べる譜面にする', () => {
  it('停止の間は拍が進まず、時刻はノーツと合う', () => {
    const stop = chart.bpmTimeline.find((s) => s.stop)!;
    expect(stop).toMatchObject({ beat: 13, bpm: 120 }); // 小節1〜2は4+3拍、小節0も4拍
    const next = chart.bpmTimeline[chart.bpmTimeline.indexOf(stop) + 1];
    expect(next.timeMs - stop.timeMs).toBeCloseTo(1000); // 96/192 小節 = 2拍 = 1000ms
    expect(timeMsToBeatAndBpm(chart.bpmTimeline, stop.timeMs + 400)).toEqual({ beat: 13, bpm: 120 });
    for (const n of chart.notes) expect(timeMsToBeatAndBpm(chart.bpmTimeline, n.timeMs + 0.001).beat).toBeCloseTo(n.t, 3);
    expect(chart.barLines).toEqual([0, 4, 8, 11, 15, 19, 23]);
    expect(chart.config.infinite).toBe(false);
    expect(chart.totalDurationMs).toBeGreaterThan(chart.notes.at(-1)!.timeMs);
  });

  it('送って戻しても、まったく同じ譜面になる', () => {
    const back = unpackBms(JSON.parse(JSON.stringify(packBms(data))));
    expect(back).toEqual(data);
    expect(computeChartHash(bmsToChart(back, SOURCE))).toBe(computeChartHash(chart));
  });

  it.each([
    ['中身がない', {}],
    ['レーンが範囲外', { t: [[0, 120, 0]], b: [], n: [[0, 0, 9]] }],
    ['時刻が戻る', { t: [[0, 120, 0]], b: [], n: [[1, 500, 1], [0, 0, 1]] }],
    ['数でない値', { t: [[0, 120, 0]], b: [], n: [[0, 'x', 1]] }],
    ['終点が始点より前', { t: [[0, 120, 0]], b: [], n: [[2, 1000, 1, 1, 500]] }],
    ['ノーツが多すぎる', { t: [[0, 120, 0]], b: [], n: Array.from({ length: 30_001 }, () => [0, 0, 1]) }],
  ])('壊れた譜面は受け取らない（%s）', (_, raw) => {
    expect(() => unpackBms(raw)).toThrow('届いた譜面を読めません');
  });

  it('配置を変えても、同じ Seed なら同じ並びになる', () => {
    const a = buildPlayChart(chart, 's-random', 7).chart;
    expect(computeChartHash(a)).toBe(computeChartHash(buildPlayChart(chart, 's-random', 7).chart));
    expect(computeChartHash(a)).not.toBe(computeChartHash(chart));
    expect(a.source).toEqual(SOURCE);
  });
});

describe('BMS のプレイ記録', () => {
  let saved: RunBundle | null = null;
  const session = new PlaySession(
    () => ({ settings: DEFAULT_PLAY_SETTINGS, rate: 1, gamepadId: null, estimatedHz: 120, appVersion: 't' }),
    (b) => { saved = b; }
  );
  session.loadChart(chart, 'regular', 1, 'normal');
  session.resume(0);
  for (const n of chart.notes) {
    session.input({ lane: n.l, kind: 'press', source: 'keyboard', chartMs: n.timeMs + 4, perfMs: n.timeMs, quantMs: 0 }, true);
    session.input({ lane: n.l, kind: 'release', source: 'keyboard', chartMs: (n.endTimeMs ?? n.timeMs) + 8, perfMs: n.timeMs, quantMs: 0 }, true);
  }
  session.finish('end', chart.totalDurationMs, 0);
  const bundle = saved!;

  it('生成した譜面の分析には混ざらない', () => {
    expect(completeRuns([bundle.record])).toEqual([]);
    expect(toPlayHistory([bundle.record])).toEqual([]);
    expect(bmsRuns([bundle.record])).toHaveLength(1);
  });

  it('書き出して読み戻せ、リプレイと分析ができる', () => {
    const back = parseBundle(JSON.parse(serializeBundle(bundle)));
    expect(back.record.source).toEqual(SOURCE);
    const rebuilt = chartFromNotes({ config: back.record.config, source: back.record.source, ...back.chart });
    expect(rebuilt.barLines).toEqual(chart.barLines);
    expect(rebuilt.totalDurationMs).toBe(chart.totalDurationMs);
    const a = analyzePlay(rebuilt, replayRun(back).getRecords());
    expect(a.total).toBe(bundle.record.digest.judgedCount + bundle.record.digest.counts.emptyPoor);
    // 設定から作り直せないことを、不正とはみなさない
    expect(verifyRun(back).problems.join()).not.toContain('同じ譜面を作れません');
  });
});
