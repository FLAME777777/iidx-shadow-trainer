import { describe, expect, it } from 'vitest';
import type { BmsChartData } from '../bms/bmsChart';
import { generateChart } from '../generator';
import { cleanSource } from '../runArchive';
import { analyzeSong } from '../song/analyzeSong';
import { LOCAL_FILE, makeBlueprint, profileOf } from '../song/blueprint';
import { DRILL_SECONDS, STRENGTHS, makeDrill } from '../song/drill';
import { DEFAULT_LIMITS, checkSimilarity, compareRegions, onsetF1, sharedRun } from '../song/similarity';
import { practiceChart, practiceFor } from '../song/songPractice';
import { stepsOf } from '../song/steps';
import { validateChart } from '../chartValidator';
import { DEFAULT_GENERATOR_CONFIG } from '../share';

const songOf = (seed: number): BmsChartData => {
  const chart = generateChart({ ...DEFAULT_GENERATOR_CONFIG, level: 11, bpm: 150, measures: 32, seed });
  const beats = Math.ceil(chart.notes.at(-1)!.t / 4) + 1;
  return { timeline: chart.bpmTimeline, bars: Array.from({ length: beats }, (_, i) => i * 4), notes: chart.notes };
};
const data = songOf(7);
const analysis = analyzeSong(data);
const blueprint = makeBlueprint(data, { songId: 'a', chartId: 'a'.repeat(32), title: '曲', artist: '', level: '' }, LOCAL_FILE, analysis);

describe('曲の解析', () => {
  it('難所は小節の境目にそろい、重ならず、4つまで', () => {
    expect(analysis.sections.length).toBeGreaterThan(0);
    expect(analysis.sections.length).toBeLessThanOrEqual(4);
    analysis.sections.forEach((s, i) => {
      expect([data.bars.includes(s.fromBeat), data.bars.includes(s.toBeat)]).toEqual([true, true]);
      if (i > 0) expect(s.fromBeat).toBeGreaterThanOrEqual(analysis.sections[i - 1].toBeat);
    });
  });
  it('静かな曲の中で、一部だけ重くすると、そこを難所に選ぶ', () => {
    const at = (t: number, l: number) => ({ id: 0, t, timeMs: t * 400, l, type: 0 as const });
    const notes = Array.from({ length: 256 }, (_, i) => at(i / 2, (i % 7) + 1));
    for (let i = 0; i < 64; i++) notes.push(at(64 + i / 4 + 0.125, ((i * 3) % 7) + 1));
    notes.sort((a, b) => a.t - b.t);
    const quiet: BmsChartData = { timeline: [{ beat: 0, bpm: 150, timeMs: 0 }], bars: Array.from({ length: 33 }, (_, i) => i * 4), notes: notes.map((n, id) => ({ ...n, id })) };
    const [hardest] = [...analyzeSong(quiet).sections].sort((a, b) => b.score - a.score);
    expect(hardest.fromBeat).toBeGreaterThanOrEqual(60);
    expect(hardest.toBeat).toBeLessThanOrEqual(84);
    expect(hardest.reasons[0].load).toBe('density');
  });
});

describe('Blueprint', () => {
  it('ノーツの並び・レーン・時刻を持たない', () => {
    const text = JSON.stringify(blueprint);
    for (const word of ['"notes"', '"lane', '"l"', '"t"', 'timeMs', 'fromBeat', 'fromMs', 'mask', 'keys', 'bars":[']) expect(text).not.toContain(word);
    // 1つの区間に入る数値は、ノーツの数に比べてずっと少ない
    for (const h of blueprint.hard) expect(JSON.stringify(h).match(/-?\d+(\.\d+)?/g)!.length).toBeLessThan(120);
  });
  it('鍵盤を入れ替えて時刻を少し前後させても、特徴はほぼ同じ', () => {
    const shuffled = { ...data, notes: data.notes.map((n) => (n.l === 0 ? n : { ...n, l: [3, 6, 1, 7, 2, 5, 4][n.l - 1] })) };
    const { fromBeat, toBeat } = analysis.sections[0];
    const [a, b] = [profileOf(data, fromBeat, toBeat), profileOf(shuffled, fromBeat, toBeat)];
    expect([b.sizes, b.rhythms, b.notesPerBeat, b.repeat, b.alternate]).toEqual([a.sizes, a.rhythms, a.notesPerBeat, a.repeat, a.alternate]);
  });
});

describe('難所ドリル', () => {
  it.each(STRENGTHS)('%s: 形が正しく、30〜60秒ほどで、同じSeedなら同じ譜面になる', (strength) => {
    const drill = makeDrill(blueprint, strength, 5);
    expect(makeDrill(blueprint, strength, 5)).toEqual(drill);
    expect(makeDrill(blueprint, strength, 6)).not.toEqual(drill);
    const seconds = (drill.data.notes.at(-1)!.timeMs - drill.data.notes[0].timeMs) / 1000;
    expect(seconds).toBeGreaterThan(DRILL_SECONDS.min * 0.7);
    expect(seconds).toBeLessThan(DRILL_SECONDS.max + 5);
    const chart = practiceChart(blueprint, practiceFor(blueprint, strength, 5, { data, analysis }), 'x');
    expect(validateChart(chart).filter((i) => i.severity === 'error')).toEqual([]);
  });
  it('作ったものは似すぎの検査を通り、特徴を保つ', () => {
    const made = practiceFor(blueprint, 'same', 11, { data, analysis });
    expect(made.reports.length).toBeGreaterThan(0);
    expect(made.reports.every((r) => r.check!.passed)).toBe(true);
    expect(made.kept).toBeGreaterThan(0.75);
  });
  it('難しさは3段階の順に並ぶ', () => {
    const [gentle, same, hard] = STRENGTHS.map((s) => practiceFor(blueprint, s, 3, { data, analysis }).difficulty);
    expect(gentle).toBeLessThan(same);
    expect(same).toBeLessThan(hard);
  });
  it('もとの譜面とは別の鍵が付き、記録からも合成したものだと分かる', () => {
    const { source } = practiceChart(blueprint, practiceFor(blueprint, 'same', 3), 'x');
    expect(source!.md5).toMatch(/^[0-9a-f]{32}$/);
    expect(source!.md5).not.toBe(blueprint.chart.chartId);
    expect(cleanSource(source)?.practiceOf).toBe(blueprint.chart.chartId);
  });
});

describe('似すぎの検査', () => {
  const s = analysis.sections[0];
  const region = { data, fromBeat: s.fromBeat, toBeat: s.toBeat };
  it('元の譜面そのものは落とす', () => {
    const same = compareRegions(region, region);
    expect(same.onsetF1).toBe(1);
    expect(checkSimilarity(same).passed).toBe(false);
  });
  it('RANDOM で鍵盤を入れ替え、速さを変えただけの写しも落とす', () => {
    const slow = 1 / 0.92;
    const disguised: BmsChartData = {
      timeline: data.timeline.map((x) => ({ ...x, bpm: x.bpm / slow, timeMs: x.timeMs * slow })), bars: data.bars,
      notes: data.notes.map((n) => ({ ...n, timeMs: n.timeMs * slow, l: n.l === 0 ? 0 : [3, 6, 1, 7, 2, 5, 4][n.l - 1] })),
    };
    const found = compareRegions({ ...region, data: disguised }, region);
    expect(found.sharedRun).toBeGreaterThan(DEFAULT_LIMITS.sharedRun);
    expect(checkSimilarity(found).passed).toBe(false);
  });
  it('時刻の一致は 20ms まで。並びの続きは、鍵盤の入れ替えを見抜く', () => {
    expect(onsetF1([0, 100, 200], [15, 130, 200])).toBeCloseTo(2 / 3);
    expect(sharedRun([1, 2, 4, 1], [8, 1, 64, 8])).toBe(4);
    expect(sharedRun([1, 2, 4, 1], [8, 1, 64, 1])).toBe(3);
  });
  it('ほぼ同時のノーツは1つのまとまりにする', () => {
    const n = (t: number, l: number) => ({ id: 0, t, timeMs: t * 400, l, type: 0 as const });
    expect(stepsOf([n(0, 1), n(0.05, 3), n(0.25, 5), n(0.25, 0)]).map((x) => [x.mask, x.spreadMs])).toEqual([[5, 20], [16, 0]]);
  });
});
