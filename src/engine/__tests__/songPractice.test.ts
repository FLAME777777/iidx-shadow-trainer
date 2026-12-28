import { describe, expect, it } from 'vitest';
import type { BmsChartData } from '../bms/bmsChart';
import { generateChart } from '../generator';
import { cleanSource } from '../runArchive';
import { analyzeSong } from '../song/analyzeSong';
import { LOCAL_FILE, makeBlueprint, profileOf } from '../song/blueprint';
import { DRILL_SECONDS, makeDrill } from '../song/drill';
import { STRENGTHS, focusProfile, scaleProfile } from '../song/scale';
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
  it('難所は小節の境目にそろい、重ならず、5つまで', () => {
    expect(analysis.sections.length).toBeGreaterThan(0);
    expect(analysis.sections.length).toBeLessThanOrEqual(5);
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
    const [gentle, same, hard] = STRENGTHS.map((s) => practiceFor(blueprint, s, 3, { data, analysis }).difficulty!);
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

describe('休憩の切り分け', () => {
  /** 小節ごとの打鍵の間隔（拍）と BPM から、1曲を組み立てる */
  const build = (plan: { bars: number; step: number; bpm?: number }[]): BmsChartData => {
    const timeline: BmsChartData['timeline'] = [];
    const notes: BmsChartData['notes'] = [];
    let [beat, ms] = [0, 0];
    for (const { bars, step, bpm = 150 } of plan) {
      timeline.push({ beat, bpm, timeMs: ms });
      for (let t = 0; t < bars * 4; t += step) notes.push({ id: notes.length + 1, t: beat + t, timeMs: ms + (t * 60_000) / bpm, l: ((notes.length * 3) % 7) + 1, type: 0 });
      beat += bars * 4;
      ms += (bars * 4 * 60_000) / bpm;
    }
    return { timeline, bars: Array.from({ length: beat / 4 + 1 }, (_, i) => i * 4), notes };
  };
  const overlaps = (s: { fromBar: number; toBar: number }, from: number, to: number) => s.fromBar <= to && s.toBar >= from;

  it('難所の直後の単発地帯は、休憩として外す', () => {
    const { sections, rests } = analyzeSong(build([{ bars: 16, step: 0.5 }, { bars: 6, step: 0.125 }, { bars: 8, step: 1 }, { bars: 8, step: 0.25 }]));
    expect(sections.some((s) => overlaps(s, 17, 22))).toBe(true);
    expect(sections.some((s) => overlaps(s, 23, 30))).toBe(false);
    expect(rests.some((r) => r.fromBar <= 23 && r.toBar >= 30)).toBe(true);
  });
  it('難所の間の短い谷は、手が休まるかどうかで分け、割合を残す', () => {
    const plan = (step: number) => [{ bars: 16, step: 0.5 }, { bars: 4, step: 0.125 }, { bars: 2, step }, { bars: 4, step: 0.125 }, { bars: 8, step: 0.5 }];
    expect(analyzeSong(build(plan(1))).valleys).toMatchObject([{ fromBar: 21, toBar: 22, outcome: 'rested' }]);
    const tired = analyzeSong(build(plan(0.166)));
    expect(tired.sections.some((s) => s.fromBar <= 20 && s.toBar >= 23)).toBe(true);
  });
  it('低速で詰まっている所は、時間あたりで軽くても休憩にしない', () => {
    const { rests } = analyzeSong(build([{ bars: 20, step: 0.25, bpm: 200 }, { bars: 4, step: 0.125, bpm: 80 }, { bars: 8, step: 0.125, bpm: 200 }]));
    expect(rests.some((r) => overlaps(r, 21, 24))).toBe(false);
  });
});

describe('刻みに乗らない拍', () => {
  it('ズレた曲は32分に丸めず、くっつかない間隔で置き直して、ズレの割合と同時押しの数を保つ', () => {
    const notes: BmsChartData['notes'] = [];
    const add = (t: number, l: number) => notes.push({ id: notes.length + 1, t, timeMs: (t * 60_000) / 170, l, type: 0 });
    for (let beat = 0; beat < 64; beat++) {
      [0, 0.17, 0.354, 0.521, 0.708, 0.875].forEach((x, i) => {
        add(beat + x, ((beat * 6 + i * 3) % 7) + 1);
        if (i % 2) add(beat + x + 0.0625, ((beat * 6 + i * 3 + 3) % 7) + 1);
      });
    }
    const zure: BmsChartData = { timeline: [{ beat: 0, bpm: 170, timeMs: 0 }], bars: Array.from({ length: 17 }, (_, i) => i * 4), notes };
    const target = profileOf(zure, 0, 32);
    expect(target.rhythms[0].grid).toBe(0);
    const hard = [{ ...target, bars: 8, position: 0, reasons: [], score: 1, load: 1, flow: new Array<number>(8).fill(1) }];
    const drill = makeDrill({ ...blueprint, hard }, 'same', 3);
    const made = profileOf(drill.data, drill.parts[0].fromBeat, drill.parts[0].toBeat);
    expect(Math.abs(made.micro.rate - target.micro.rate)).toBeLessThan(0.1);
    expect(Math.abs(made.sizes[0] - target.sizes[0])).toBeLessThan(0.1);
  });
});

describe('難しさの3段階と重点練習', () => {
  const base = { ...blueprint.hard[0], bars: 4, flow: [1, 1, 1, 1] };
  const loaded: typeof base = {
    ...base, jackMax: 4, units: { jack: 0.2, axis: 0.2 }, tempo: { bpm: 150, ratios: [0.5, 1], trend: 'mixed', stops: 0 },
    scratch: { perBeat: [{ count: 0, share: 0.7 }, { count: 1, share: 0.3 }], withKeys: 0.5, minMs: 400 }, micro: { rate: 0.2, gapsMs: [10, 20, 30] },
  };
  const scaled = (main: Parameters<typeof scaleProfile>[1], s: 'gentle' | 'hard') => scaleProfile(loaded, main, s);

  it('主役の要素は守り、脇と速さだけを動かす', () => {
    expect(scaled('density', 'gentle').tempo.bpm).toBeCloseTo(138);
    expect(scaled('density', 'hard')).toMatchObject({ bars: 5 });
    expect(scaled('chord', 'gentle').sizes).toEqual(loaded.sizes);
    expect(scaled('scratch', 'gentle').scratch.perBeat).toEqual(loaded.scratch.perBeat);
    expect(scaled('jack', 'gentle').units).toEqual(loaded.units);
    expect(scaled('delay', 'hard').micro).toMatchObject({ rate: 0.26, gapsMs: [10, 20, 30] });
    for (const s of ['gentle', 'hard'] as const) expect(scaled('sofran', s).tempo).toEqual(loaded.tempo);
  });
  it('ソフランの控えめは、速さが変わる直前に空きを作る', () => {
    const calm = makeDrill({ ...blueprint, overall: { ...blueprint.overall, mainLoad: 'sofran' }, hard: [loaded] }, 'gentle', 4);
    const [part] = calm.parts;
    const changes = calm.data.timeline.filter((x) => x.beat > part.fromBeat && x.beat < part.toBeat);
    expect(changes.length).toBeGreaterThan(0);
    for (const c of changes) expect(calm.data.notes.some((n) => n.l !== 0 && n.t >= c.beat - 0.4 && n.t < c.beat - 0.01)).toBe(false);
  });
  it('加速し続ける曲は、加速し続けるドリルになる', () => {
    const drill = makeDrill({ ...blueprint, hard: [{ ...loaded, tempo: { bpm: 100, ratios: [1.2, 1.4, 1.6, 2], trend: 'up', stops: 0 } }] }, 'same', 4);
    const [part] = drill.parts;
    const bpms = drill.data.timeline.filter((x) => x.beat >= part.fromBeat && x.beat < part.toBeat).map((x) => x.bpm);
    expect(bpms).toEqual([...bpms].sort((a, b) => a - b));
    expect(bpms.length).toBeGreaterThan(3);
  });
  it('重点練習は、その曲にある苦手だけを濃くし、速さを抑える', () => {
    const steady = { ...loaded, tempo: { ...loaded.tempo, ratios: [] } };
    const focused = focusProfile(steady, ['delay', 'cn']);
    expect(focused.micro.rate).toBeCloseTo(0.26);
    expect(focused.cn).toEqual(steady.cn);
    expect(focused.tempo.bpm).toBeLessThan(steady.tempo.bpm);
    expect(focusProfile({ ...steady, micro: { rate: 0, gapsMs: [] } }, ['delay'])).toMatchObject({ micro: { rate: 0 }, tempo: { bpm: 150 } });
  });
});
