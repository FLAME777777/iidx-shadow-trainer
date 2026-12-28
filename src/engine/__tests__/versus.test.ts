import { describe, expect, it } from 'vitest';
import { buildProfile } from '../ability/candidates';
import type { BmsLamp, BmsPlay } from '../bms/bmsPlay';
import { generateChart } from '../generator';
import { buildPlayChart } from '../playChart';
import { PlaySession } from '../playSession';
import type { RunBundle } from '../runTypes';
import { DEFAULT_GENERATOR_CONFIG, DEFAULT_PLAY_SETTINGS } from '../share';
import type { PlacementOption } from '../types';
import { challengeChart, challengeResult, parseChallenge, serializeChallenge } from '../versus/challenge';
import { compareRival, buildCard, parseCard, serializeCard } from '../versus/rivalCard';
import { verifyRun } from '../versus/verifyRun';
import { createRng } from '../prng';

const ME = { id: '1'.repeat(32), name: 'わたし' };
const RIVAL = { id: '2'.repeat(32), name: 'ライバル' };

function play({ seed = 1, spread = 12, skip = 7, placement = 'random' as PlacementOption } = {}): RunBundle {
  const out: RunBundle[] = [];
  const { chart } = buildPlayChart(generateChart({ ...DEFAULT_GENERATOR_CONFIG, measures: 8, seed }), placement, 5);
  const rng = createRng(3);
  const s = new PlaySession(
    () => ({ settings: DEFAULT_PLAY_SETTINGS, rate: 1, gamepadId: null, estimatedHz: 60, appVersion: 't' }),
    (b) => out.push(b)
  );
  s.loadChart(chart, placement, 5, 'normal');
  s.resume(0);
  chart.notes.forEach((n, i) => {
    if (i % skip === 0) return;
    const at = n.timeMs + (rng() - 0.5) * spread;
    s.input({ lane: n.l, kind: 'press', source: 'gamepad', chartMs: at, perfMs: at, quantMs: 1 }, true);
  });
  s.finish('end', chart.totalDurationMs, 0);
  const bundle = out[0];
  // テストは一瞬で終わるので、実際にかかる時間に合わせる
  bundle.record.endedAt = new Date(Date.parse(bundle.record.startedAt) + chart.totalDurationMs).toISOString();
  return bundle;
}

describe('打鍵ログの検証', () => {
  const good = play();
  const tamper = (edit: (b: RunBundle) => void) => {
    const b = structuredClone(good);
    edit(b);
    return verifyRun(b);
  };

  it('本物のプレイは、配置オプションつきでも認める', () => {
    expect(verifyRun(good)).toEqual({ ok: true, problems: [], notes: [], offSpeed: false });
  });

  it('点数だけ、譜面だけ、設定だけを書き換えた記録を認めない', () => {
    expect(tamper((b) => void (b.record.digest.exScore += 2)).problems.join()).toContain('採点し直した結果');
    expect(tamper((b) => void (b.chart.notes[5].timeMs += 1)).problems.join()).toContain('ハッシュ');
    expect(tamper((b) => void (b.record.config.seed += 1)).problems.join()).toContain('同じ譜面を作れません');
  });

  it('途中で遅くした、短すぎる、途中で止めた記録を認めない', () => {
    expect(tamper((b) => void b.record.controls.push({ type: 'rate', rate: 0.5, atInput: 3, watermarkMs: 0, chartMs: 0 })).ok).toBe(false);
    expect(tamper((b) => void (b.record.endedAt = b.record.startedAt)).problems.join()).toContain('短すぎます');
    expect(tamper((b) => void (b.record.outcome = 'interrupted')).ok).toBe(false);
  });

  it('こっそり遅くして遊んだ記録には印を付け、一瞬のもたつきには付けない', () => {
    expect(tamper((b) => void (b.inputs.perfMs = b.inputs.perfMs.map((v) => v / 0.9))).notes.join()).toContain('0.90 倍');
    const mid = good.inputs.count >> 1;
    expect(tamper((b) => void (b.inputs.perfMs = b.inputs.perfMs.map((v, i) => (i === mid ? v + 200 : v)))).notes).toEqual([]);
  });

  it('人の打鍵とは思えないほど正確な記録には、印を付ける', () => {
    const check = verifyRun(play({ spread: 0 }));
    expect(check.ok).toBe(true);
    expect(check.notes.join()).toContain('ばらつきが小さすぎます');
  });
});

describe('挑戦状', () => {
  it('相手とまったく同じ譜面を作り直せて、結果を比べられる', () => {
    const theirs = play({ skip: 7 });
    const challenge = parseChallenge(serializeChallenge(theirs, RIVAL));
    expect(challenge.from).toEqual(RIVAL);
    const item = challengeChart(challenge);
    const rebuilt = buildPlayChart(generateChart(item.config), item.placement!, item.placementSeed!).chart;
    expect(rebuilt.notes).toEqual(theirs.chart.notes);

    expect(challengeResult(challenge, [])).toBeNull();
    const [better, worse] = [play({ skip: 30 }).record, play({ skip: 3 }).record];
    expect(challengeResult(challenge, [worse])!.outcome).toBe('lose');
    expect(challengeResult(challenge, [worse, better])!.outcome).toBe('win');
    // 速度を変えた記録、別の譜面の記録とは比べない
    expect(challengeResult(challenge, [{ ...better, initialRate: 0.8 }, play({ seed: 9 }).record])).toBeNull();
  });

  it('書き換えた挑戦状と、関係のないファイルは受け取らない', () => {
    const raw = JSON.parse(serializeChallenge(play(), RIVAL));
    raw.run.record.digest.exScore += 10;
    expect(() => parseChallenge(JSON.stringify(raw))).toThrow(/一致しません/);
    expect(() => parseChallenge('{"a":1}')).toThrow(/挑戦状のファイルではありません/);
    expect(() => parseChallenge('null')).toThrow(/挑戦状のファイルではありません/);
    expect(() => parseChallenge('こんにちは')).toThrow(/挑戦状のファイルではありません/);
  });
});

describe('ライバルカード', () => {
  const id = (i: number) => i.toString(16).padStart(32, '0');
  const plays = (lamps: readonly [number, BmsLamp, number][]): BmsPlay[] =>
    lamps.map(([i, lamp, exScore]) => ({ id: `${i}`, source: 'lr2', kind: 'best', md5: id(i), sha256: null, playedAt: null, gauge: null, lamp, bp: 30, exScore, notes: 1000, maxCombo: null, playCount: 1, clearCount: 1, option: null }));
  const table = { source: 't', name: 't', symbol: '☆', levels: ['10'], fetchedAt: 0,
    entries: Array.from({ length: 30 }, (_, i) => ({ level: '10', title: `曲${i}`, artist: '', md5: id(i), sha256: '', url: '', urlDiff: '' })) };
  const profileOf = (lamps: readonly [number, BmsLamp, number][]) =>
    buildProfile({ plays: plays(lamps), charts: [], analyses: [], tables: [table] as unknown as Parameters<typeof buildProfile>[0]['tables'], now: 1e12 });
  const yes = () => true;
  const mine = profileOf([[1, 'EASY', 1000], [2, 'HARD', 1500], [3, 'CLEAR', 1200], [4, 'HARD', 1400]]);
  const theirs = profileOf([[1, 'HARD', 1100], [2, 'EASY', 1300], [3, 'CLEAR', 1250], [5, 'HARD', 1500]]);
  const card = parseCard(serializeCard(buildCard(theirs, RIVAL, [ME.id], yes)));

  it('勝敗を数え、相手のカードに自分がいれば相互ライバルになる', () => {
    const r = compareRival(mine, card, ME.id, yes);
    expect(r).toMatchObject({ name: 'ライバル', mutual: true, shared: 3, lamps: { win: 1, lose: 1, draw: 1 }, scores: { win: 1, lose: 2, draw: 0 } });
    expect(compareRival(mine, { ...card, rivals: [] }, ME.id, yes).mutual).toBe(false);
  });

  it('挑戦状には、相手が上の譜面だけが入る。相手だけが遊んだ譜面も入る', () => {
    const items = compareRival(mine, card, ME.id, yes).challenges;
    const keys = items.map((i) => i.chart.key);
    expect(keys).toContain(id(1));
    expect(keys).toContain(id(5));
    expect(keys).not.toContain(id(2));
    expect(items.find((i) => i.chart.key === id(3))).toMatchObject({ behind: 'score' });
    expect(items.find((i) => i.chart.key === id(3))!.why).toContain('50 点差');
  });

  it('おかしな値の入ったカードから、使える記録だけを取り出す', () => {
    const raw = JSON.parse(serializeCard(card));
    raw.records.push({ md5: 'x', lamp: 'HARD' }, { md5: id(9), lamp: '<b>' }, null, { md5: id(9), sha256: 5, lamp: 'HARD', exScore: -1, playCount: 'a' });
    raw.name = '  長い'.repeat(50);
    raw.traits = { jack: 'x', axis: 1e9, SCRATCH: 0.5 };
    const parsed = parseCard(JSON.stringify(raw));
    expect(parsed.records).toHaveLength(card.records.length + 1);
    expect(parsed.records.at(-1)).toMatchObject({ sha256: '', exScore: null, playCount: 0 });
    expect(parsed.name.length).toBeLessThanOrEqual(24);
    expect(parsed.traits).toEqual({ SCRATCH: 0.5 });
    expect(() => parseCard('[]')).toThrow(/ではありません/);
  });
});
