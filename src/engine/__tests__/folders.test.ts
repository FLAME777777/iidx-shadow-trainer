import { describe, expect, it } from 'vitest';
import { buildProfile } from '../ability/candidates';
import type { Profile, ProfileInput } from '../ability/candidates';
import { TARGET_RANGE, SLOT_COUNTS, describeTrait, recommendFifty, recoverFolder, surpriseFolder, traitFolder } from '../ability/folders';
import { diagnose } from '../ability/diagnosis';
import { TARGET_LAMPS, lampRank } from '../bms/bmsPlay';
import type { BmsLamp, BmsPlay } from '../bms/bmsPlay';
import type { DifficultyTable } from '../bms/difficultyTable';
import type { ChartAnalysis } from '../bms/playStore';
import { createRng } from '../prng';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 0, 1);
const LEVELS = ['9', '10', '11', '12', '13'];
const id = (i: number) => i.toString(16).padStart(32, '0');

/** 皿が得意・縦連が苦手な人の記録。前半の譜面だけ遊んでいる */
function world(count = 600, playedCount = 300): ProfileInput {
  const rng = createRng(5);
  const charts = Array.from({ length: count }, (_, i) => {
    const level = 9 + (i % 5);
    const base = [70, 84, 97, 115, 128][i % 5];
    const [scratch, jack] = [rng() < 0.3, rng() < 0.3];
    const radar = { NOTES: base, PEAK: base + 6, CHORD: base - 10, gachi: 0, jack: jack ? 40 : 0, axis: 0, delay: 0, SCRATCH: scratch ? 110 : 30, SOFRAN: 0, CHARGE: 0 };
    return { i, level, radar, scratch, jack, md5: id(i + 1) };
  });
  const plays: BmsPlay[] = charts.slice(0, playedCount).map((c) => {
    const ability = 11 + (c.scratch ? 1.2 : 0) - (c.jack ? 1.2 : 0);
    const lamp: BmsLamp = rng() < 1 / (1 + Math.exp(-2 * (ability - c.level))) ? 'HARD' : 'FAILED';
    return { id: `p${c.i}`, source: 'beatoraja', kind: 'play', md5: c.md5, sha256: null, playedAt: NOW - (1 + rng() * 40) * DAY, gauge: 'hard', lamp,
      bp: lamp === 'HARD' ? 20 : 80, exScore: 1000, notes: 1000, maxCombo: 100, playCount: 1, clearCount: 1, option: 'random' };
  });
  const analyses: ChartAnalysis[] = charts.map((c) => ({ md5: c.md5, version: '', radar: c.radar, noteCount: 1000, speed: { minBpm: 150, maxBpm: 150, changes: 0, stops: 0 } }));
  const table: DifficultyTable = {
    source: 't', name: 't', symbol: '☆', levels: LEVELS, fetchedAt: 0,
    entries: charts.map((c) => ({ level: String(c.level), title: `曲${c.i}`, artist: '', md5: c.md5, sha256: '', url: '', urlDiff: '' })),
  } as DifficultyTable;
  return {
    plays, analyses, tables: [table], now: NOW,
    charts: charts.map((c) => ({ md5: c.md5, sha256: '', title: `曲${c.i}`, artist: '', level: String(c.level) })),
  };
}
const input = world();
const profile: Profile = buildProfile(input);

describe('リコメンド50選', () => {
  const items = recommendFifty(profile);

  it('見込み 45〜85% で、まだ取っていないランプだけを、50 譜面選ぶ', () => {
    expect(items).toHaveLength(50);
    expect(new Set(items.map((i) => i.chart.key)).size).toBe(50);
    for (const i of items) {
      expect(i.chance).toBeGreaterThanOrEqual(TARGET_RANGE.min);
      expect(i.chance).toBeLessThanOrEqual(TARGET_RANGE.max);
      expect(lampRank(i.lamp)).toBeGreaterThan(lampRank(i.chart.best));
      expect(i.why).not.toBe('');
    }
  });

  it('得意の枠には皿の濃い譜面、苦手克服の枠には縦連の濃い譜面が入り、理由に出る', () => {
    const slot = (name: string) => items.filter((i) => i.slot === name);
    expect(slot('strength')).toHaveLength(SLOT_COUNTS.strength);
    expect(slot('weakness')).toHaveLength(SLOT_COUNTS.weakness);
    expect(slot('strength').every((i) => i.traits.some((t) => describeTrait(t, i.chart, 'bms').startsWith('皿が濃く、得意')))).toBe(true);
    expect(slot('weakness').every((i) => i.traits.some((t) => describeTrait(t, i.chart, 'bms').startsWith('縦連が濃く、苦手')))).toBe(true);
  });

  it('同じ日なら同じ、日が変われば違う顔ぶれになる', () => {
    const keys = (p: Profile) => recommendFifty(p).map((i) => i.chart.key);
    expect(keys({ ...profile })).toEqual(items.map((i) => i.chart.key));
    expect(keys({ ...profile, now: NOW + DAY })).not.toEqual(items.map((i) => i.chart.key));
  });

  it('記録がなくても、難易度だけで選べる', () => {
    expect(recommendFifty(buildProfile({ ...input, plays: [] })).length).toBeGreaterThan(0);
  });

  it('手元にない譜面は、頼まれたときだけ出す', () => {
    const none = buildProfile({ ...input, charts: [] });
    expect(recommendFifty(none)).toHaveLength(0);
    expect(recommendFifty(none, { includeMissing: true })).toHaveLength(50);
  });
});

describe('得意・不得意の表示', () => {
  it('得意・苦手・まだ分からないを分け、根拠を付ける', () => {
    const d = diagnose(profile);
    const trait = (axis: string) => d.traits.find((t) => t.axis === axis)!;
    expect(d.unit).toBe('☆');
    expect(trait('SCRATCH')).toMatchObject({ state: 'measured' });
    expect(trait('SCRATCH').steps).toBeGreaterThan(0);
    expect(trait('jack').steps).toBeLessThan(0);
    expect(trait('jack').cleared).toBeLessThan(trait('jack').expected);
    expect(trait('jack').examples.length).toBeGreaterThan(0);
    expect(trait('jack').examples.every((e) => !e.cleared)).toBe(true);
    // 濃い譜面を1度も遊んでいない傾向は、苦手ではなく推定中
    expect(trait('gachi')).toMatchObject({ state: 'estimating', attempts: 0 });
    expect(d.lamps.find((l) => l.lamp === 'HARD')!.label).toMatch(/^☆1[01]\./);
  });

  it('記録がなければ、すべて推定中', () => {
    const d = diagnose(buildProfile({ ...input, plays: [] }));
    expect(d.lamps.every((l) => l.label === null)).toBe(true);
    expect(d.traits.every((t) => t.state === 'estimating')).toBe(true);
  });
});

describe('ほかのフォルダ', () => {
  it('回収には、昔の低いランプのまま残っていて、今なら取れる譜面が入る', () => {
    const easy = input.plays.find((p) => p.lamp === 'HARD' && Number.parseInt(p.md5!, 16) % 5 === 1)!;
    const old: BmsPlay = { ...easy, id: 'old', md5: id(301), playedAt: NOW - 400 * DAY, lamp: 'EASY', gauge: 'easy' };
    const items = recoverFolder(buildProfile({ ...input, plays: [...input.plays, old] }));
    expect(items.map((i) => i.chart.key)).toContain(id(301));
    for (const i of items) {
      expect(i.chance).toBeGreaterThan(TARGET_RANGE.max);
      expect(NOW - i.chart.lastPlayedAt!).toBeGreaterThan(90 * DAY);
    }
  });

  it('逆リコメンドは、武器・上振れ・予想外の失敗を分ける', () => {
    const hard = id(305); // ☆13 相当で、得意な傾向もない譜面
    const easy = id(301); // ☆9 相当
    const as = (md5: string, lamp: BmsLamp): BmsPlay => ({ ...input.plays[0], id: md5, md5, playedAt: NOW - DAY, lamp, bp: lamp === 'HARD' ? 20 : 80 });
    const groups = surpriseFolder(buildProfile({ ...input, plays: [...input.plays, as(hard, 'HARD'), as(easy, 'FAILED')] }));
    expect(groups.over.map((i) => i.chart.key)).toContain(hard);
    expect(groups.slip.map((i) => i.chart.key)).toContain(easy);
    for (const w of groups.weapon) expect(w.chance).toBeGreaterThan(w.overallChance);
    expect(groups.over[0]).toMatchObject({ option: 'random', bp: 20 });
  });

  it('傾向別ランダムは、同じ Seed なら同じ、違う Seed なら違う 20 譜面を出す', () => {
    const draw = (seed: number, over = {}) => traitFolder(profile, 'SCRATCH', { seed, ...over }).map((i) => i.chart.key);
    expect(draw(1)).toHaveLength(20);
    expect(draw(1)).toEqual(draw(1));
    expect(draw(1)).not.toEqual(draw(2));
    for (const i of traitFolder(profile, 'SCRATCH', { seed: 1 })) {
      expect(i.chart.features.traits!.SCRATCH).toBeGreaterThanOrEqual(1);
      expect(i.chart.lastPlayedAt === null || NOW - i.chart.lastPlayedAt >= 14 * DAY).toBe(true);
    }
    expect(traitFolder(profile, 'SCRATCH', { seed: 1, preferUnplayed: true }).every((i) => i.chart.playCount === 0)).toBe(true);
  });

  it('下位のゲージより上位の方が高い見込みになる譜面を出さない', () => {
    for (const c of profile.candidates) expect(c.chance.CLEAR).toBeLessThanOrEqual(c.chance.EASY);
    expect(Object.keys(profile.candidates[0].chance)).toEqual([...TARGET_LAMPS]);
  });
});
