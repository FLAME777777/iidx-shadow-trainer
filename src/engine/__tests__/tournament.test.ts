import { describe, expect, it } from 'vitest';
import { placeChart } from '../arena/chart';
import { generateChart } from '../generator';
import { PlaySession } from '../playSession';
import { createRng } from '../prng';
import { buildDigest, replayRun } from '../replay';
import type { RunBundle, RunRecord } from '../runTypes';
import { DEFAULT_GENERATOR_CONFIG, DEFAULT_PLAY_SETTINGS } from '../share';
import type { ChartData, ChartSource, GaugeShift, GaugeType, PlacementOption } from '../types';
import { drawNumber, drawSeed, nextDraw } from '../versus/draws';
import { bestRuns, createTournament, hasGenerated, mergeEntry, parseEntry, parseTournament, ruleProblems, serializeEntry, serializeTournament, songOf, standings } from '../versus/tournament';
import { DEFAULT_RATES } from '../versus/clearRates';
import type { ClearRates, Stage } from '../versus/clearRates';
import type { GaugeRates } from '../versus/gaugeRates';
import type { SongResult, TournamentEntry } from '../versus/tournament';

const HOST = { id: '1'.repeat(32), name: '主催' };
const A = { id: 'a'.repeat(32), name: 'エー' };
const B = { id: 'b'.repeat(32), name: 'ビー' };
const NOW = Date.now();
const CONFIG = { ...DEFAULT_GENERATOR_CONFIG, measures: 8, seed: 21 };
const FIRST: ChartSource = { kind: 'bms', md5: 'd'.repeat(32), title: 'いちばん', artist: '', level: '9' };
const BASE: ChartData = { ...generateChart(CONFIG), source: FIRST };
const BMS: ChartSource = { kind: 'bms', md5: 'c'.repeat(32), title: 'きょく', artist: '', level: '10' };
const BMS_BASE: ChartData = { ...generateChart({ ...CONFIG, seed: 5 }), source: BMS };
const RULES = { gaugeType: 'normal' as const, judgeTiming: 'normal' as const, placements: ['regular', 'random'] as PlacementOption[] };
const SPEC = { title: 'ためしの大会', host: HOST, startsAt: NOW - 60_000, days: 7, rules: RULES, songs: [songOf(FIRST, BASE), songOf(BMS, BMS_BASE)] };
const T = createTournament(SPEC);
const seedOf = (i: number, n = 1) => drawSeed(T.id, T.songs[i].chartHash, A.id, n);
const bases = [BASE, BMS_BASE];
const baseOf = (own: boolean) => (s: (typeof T.songs)[number]) => Promise.resolve(s.source.md5 === BMS.md5 && !own ? null : bases[T.songs.findIndex((x) => x.chartHash === s.chartHash)]);

function play(base: ChartData, skip: number, placement: PlacementOption = 'random', seed = 7, gaugeType: GaugeType = 'normal', gaugeShift: GaugeShift = 'continue'): RunBundle {
  const out: RunBundle[] = [];
  const chart = placeChart(base, placement, seed);
  const rng = createRng(skip);
  const s = new PlaySession(() => ({ settings: DEFAULT_PLAY_SETTINGS, rate: 1, gamepadId: null, estimatedHz: 60, appVersion: 't' }), (b) => out.push(b));
  s.setGaugeShift(gaugeShift);
  s.loadChart(chart, placement, seed, gaugeType);
  s.resume(0);
  chart.notes.forEach((n, i) => {
    if (i % skip === 0) return;
    const at = n.timeMs + (rng() - 0.5) * 24;
    s.input({ lane: n.l, kind: 'press', source: 'gamepad', chartMs: at, perfMs: at, quantMs: 1 }, true);
  });
  s.finish('end', chart.totalDurationMs, 0);
  const [bundle] = out;
  bundle.record.endedAt = new Date(Date.parse(bundle.record.startedAt) + chart.totalDurationMs).toISOString();
  return bundle;
}

const [good, bad, mirror, bms] = [play(BASE, 9, 'random', seedOf(0)), play(BASE, 3, 'random', seedOf(0, 2)), play(BASE, 20, 'mirror'), play(BMS_BASE, 5, 'random', seedOf(1))];
/** Random Trainer で決めた並び。引いた配置ではない */
const chosen = play(BASE, 30, 'random', 7);
const all = [good, bad, mirror, bms, chosen];
const replayDigest = (b: RunBundle) => buildDigest(replayRun(b));
const load = (r: RunRecord) => Promise.resolve(all.find((b) => b.record.id === r.id) ?? null);
const best = bestRuns(T, all.map((b) => b.record), A.id);

describe('大会', () => {
  it('大会ファイルは往復でき、中身を書き換えると大会IDが合わなくなる', () => {
    const text = serializeTournament(T);
    expect(parseTournament(text)).toEqual(T);
    expect(T.id).toMatch(/^[0-9A-F]{10}$/);
    for (const edit of [{ endsAt: T.endsAt + 1000 }, { title: '別' }, { rules: { ...T.rules, gaugeType: 'hard' } }, { songs: T.songs.slice(1) }]) {
      expect(() => parseTournament(JSON.stringify({ ...(JSON.parse(text) as object), ...edit }))).toThrow(/大会ID/);
    }
    expect(() => parseTournament('{}')).toThrow(/大会ファイルではありません/);
  });

  it('アシスト扱いの配置だけの大会や、課題曲のない大会は開けない', () => {
    expect(() => createTournament({ ...SPEC, rules: { ...RULES, placements: ['h-random', 'all-scratch'] } })).toThrow(/配置/);
    expect(createTournament({ ...SPEC, rules: { ...RULES, placements: ['h-random', 'random'] } }).rules.placements).toEqual(['random']);
    expect(() => createTournament({ ...SPEC, songs: [] })).toThrow(/課題曲/);
    expect(() => createTournament({ ...SPEC, songs: [SPEC.songs[0], SPEC.songs[0]] })).toThrow(/2回/);
  });

  it('生成した譜面は課題曲にできない。入っている大会ファイルも読まない', () => {
    const generated = { source: { kind: 'generated', config: CONFIG }, chartHash: '0'.repeat(16) } as unknown as (typeof T.songs)[number];
    expect(() => createTournament({ ...SPEC, songs: [generated] })).toThrow(/BMS だけ/);
    expect(() => parseTournament(JSON.stringify({ ...(JSON.parse(serializeTournament(T)) as object), songs: [T.songs[0], generated] }))).toThrow(/BMS だけ/);
    expect([hasGenerated(T), hasGenerated({ ...T, songs: [T.songs[0], generated] })]).toEqual([false, true]);
  });

  it('期間内でルールに合う記録のうち、曲ごとのベストだけを選ぶ', () => {
    expect(best.map((r) => r?.id)).toEqual([good.record.id, bms.record.id]);
    const edit = (e: Partial<RunRecord>) => ruleProblems(T, { ...good.record, ...e }).join();
    expect(edit({})).toBe('');
    expect(edit({ startedAt: new Date(T.startsAt - 1).toISOString() })).toContain('期間');
    expect(edit({ endedAt: new Date(T.endsAt + 1).toISOString() })).toContain('期間');
    expect(edit({ startedAt: 'x' })).toContain('期間');
    expect(edit({ initialRate: 0.9 })).toContain('等倍');
    expect(edit({ initialGaugeType: 'hard' })).toContain('ゲージ');
    expect(edit({ gaugeShift: 'under' })).toContain('切り替え');
    expect(edit({ controls: [{ type: 'pause', atInput: 0, watermarkMs: 0, chartMs: 0 }] })).toContain('止めたり');
  });

  it('今の大会では、ゲージは参加者が決める。なくなった後は、反応しなくなるか、次のゲージへ移った記録だけを数える', async () => {
    const { gaugeType: _, ...rules } = RULES;
    const t = createTournament({ ...SPEC, rules: { ...rules, freeOrder: true } });
    expect('gaugeType' in t.rules).toBe(false);
    expect(parseTournament(serializeTournament(t))).toEqual(t);
    const run = (gauge: GaugeType, shift: GaugeShift, skip = 4) => play(BASE, skip, 'random', 7, gauge, shift);
    const problems = (b: RunBundle) => ruleProblems(t, b.record).join();
    const freeze = run('ex-hard', 'freeze');
    expect(freeze.record.digest.gaugeDeadAtMs).not.toBeNull();
    for (const ok of [freeze, run('ex-hard', 'under'), run('normal', 'freeze'), run('normal', 'continue'), run('ex-hard', 'continue', 1e6)]) expect(problems(ok)).toBe('');
    for (const bad of ['continue', 'groove', 'best'] as const) expect(problems(run('ex-hard', bad))).toContain('なくなったとき');
    // 受け取った側の採点でも、反応しなくなった所で点数が止まる
    const text = await serializeEntry(t, A, [freeze.record, null], () => Promise.resolve(freeze), baseOf(true));
    expect((await parseEntry(text, t, baseOf(true))).results[0]).toMatchObject({ exScore: freeze.record.digest.exScore, lamp: 'FAILED', verified: true });
    // 記録から扱いを消すと、採点が合わなくなる
    const forged = JSON.parse(text) as { runs: RunBundle[] };
    delete forged.runs[0].record.gaugeShift;
    await expect(parseEntry(JSON.stringify(forged), t, baseOf(true))).rejects.toThrow(/1曲目/);
  });

  it('参加ファイルに譜面は入らず、受け取った側が課題曲から作り直して採点する', async () => {
    const text = await serializeEntry(T, A, best, load, baseOf(true));
    expect(text).not.toContain('bpmTimeline');
    const entry = await parseEntry(text, T, baseOf(true));
    expect(entry).toMatchObject({ player: A, results: [{ exScore: good.record.digest.exScore, verified: true }, { exScore: bms.record.digest.exScore, verified: true }] });
    // 譜面が手元にない人には、確かめていない記録として見える
    expect((await parseEntry(text, T, baseOf(false))).results.map((r) => r?.verified)).toEqual([true, false]);
  });

  it('点数を書き換えた参加ファイルや、別の大会のものを受け取らない', async () => {
    const text = await serializeEntry(T, A, best, load, baseOf(true));
    const forged = JSON.parse(text) as { runs: RunBundle[]; tournament: string };
    forged.runs[0].record.digest.exScore += 2;
    await expect(parseEntry(JSON.stringify(forged), T, baseOf(true))).rejects.toThrow(/1曲目/);
    await expect(parseEntry(text.replace(T.id, 'X'), T, baseOf(true))).rejects.toThrow(/別の大会/);
    const late = JSON.parse(text) as { runs: RunBundle[] };
    late.runs[1].record.endedAt = new Date(T.endsAt + 5000).toISOString();
    await expect(parseEntry(JSON.stringify(late), T, baseOf(true))).rejects.toThrow(/2曲目.*期間/);
    await expect(parseEntry(JSON.stringify(late), T, baseOf(false))).rejects.toThrow(/2曲目/);
  });

  it('ふだんは並びの指定を認めない。同じ配置は最初の1回だけ数える', async () => {
    expect(T.rules.freeOrder).toBe(false);
    expect(chosen.record.digest.exScore).toBeGreaterThan(good.record.digest.exScore);
    expect(best[0]?.id).toBe(good.record.id);
    const again = { ...chosen.record, id: 'again', placementSeed: seedOf(0), startedAt: new Date(Date.parse(good.record.startedAt) + 60_000).toISOString(), endedAt: new Date(Date.parse(good.record.endedAt) + 60_000).toISOString() };
    expect(bestRuns(T, [good.record, again], A.id)[0]?.id).toBe(good.record.id);

    const text = await serializeEntry(T, A, [chosen.record, null], load, baseOf(true));
    await expect(parseEntry(text, T, baseOf(true))).rejects.toThrow(/引いた配置ではありません/);
    // ほかの人が引いた配置も使えない
    await expect(parseEntry(await serializeEntry(T, B, [good.record, null], load, baseOf(true)), T, baseOf(true))).rejects.toThrow(/引いた配置ではありません/);
    expect((await parseEntry(await serializeEntry(T, A, [bad.record, null], load, baseOf(true)), T, baseOf(true))).results[0]?.draw).toBe(2);
  });

  it('主催者が認めた大会と、決まりができる前の大会では、並びを決めてよい', async () => {
    const free = createTournament({ ...SPEC, rules: { ...RULES, freeOrder: true } });
    expect(free.id).not.toBe(T.id);
    expect(bestRuns(free, [chosen.record], A.id)[0]?.id).toBe(chosen.record.id);
    const text = await serializeEntry(free, A, [chosen.record, null], load, baseOf(true));
    expect((await parseEntry(text, free, baseOf(true))).results[0]).toMatchObject({ verified: true });
    const { freeOrder: _, ...oldRules } = T.rules;
    expect(bestRuns({ ...T, rules: oldRules }, [chosen.record], A.id)[0]?.id).toBe(chosen.record.id);
    // 決まりを書き換えると、大会IDが合わない
    expect(() => parseTournament(JSON.stringify({ ...(JSON.parse(serializeTournament(T)) as object), rules: { ...T.rules, freeOrder: true } }))).toThrow(/大会ID/);
  });

  it('禁止したオプションや速度の変更は、記録を書き換えても採点し直すときに弾く', async () => {
    const text = await serializeEntry(T, A, best, load, baseOf(true));
    const tamper = async (edit: (r: RunBundle) => void) => {
      const raw = JSON.parse(text) as { runs: RunBundle[] };
      edit(raw.runs[0]);
      return parseEntry(JSON.stringify(raw), T, baseOf(true));
    };
    const wide = { PGREAT: 150, GREAT: 150, GOOD: 150, BAD: 150 };
    // 幅を広げ、点数もそれに合わせて書き換えた記録
    await expect(tamper((r) => {
      r.record.judgeTiming = { id: 'normal', windows: { tap: wide, tail: wide } };
      r.record.digest = replayDigest({ ...good, record: { ...good.record, judgeTiming: r.record.judgeTiming } });
    })).rejects.toThrow(/判定幅の数値/);
    // 0.8倍で遊び、等倍と書いた記録。実時間の方が長くかかっている
    await expect(tamper((r) => {
      r.inputs.perfMs = Array.from(r.inputs.perfMs, (v) => v / 0.8) as unknown as Float64Array;
    })).rejects.toThrow(/速さが、等倍と合いません/);
    await expect(tamper((r) => { r.record.initialRate = 0.8; })).rejects.toThrow(/等倍ではありません/);
    await expect(tamper((r) => { r.record.placement = 'h-random'; })).rejects.toThrow(/記録が読めません/);
    await expect(tamper((r) => { r.record.initialGaugeType = 'hard'; })).rejects.toThrow();
    await expect(tamper((r) => { r.record.controls = [{ type: 'rate', rate: 0.5, atInput: 3, watermarkMs: null, chartMs: 0 }]; })).rejects.toThrow(/設定を変えたり/);
    // ランプは書いてある値を使わず、採点し直した結果から決める
    expect((await tamper((r) => { r.record.entry.clearLamp = 'FULL COMBO'; })).results[0]?.lamp).not.toBe('FULL COMBO');
  });

  it('引いた配置は、何回目かを後から確かめられる', () => {
    expect(new Set([1, 2, 3, 4].map((n) => seedOf(0, n))).size).toBe(4);
    expect(drawNumber(T.id, T.songs[0].chartHash, A.id, seedOf(0, 37))).toBe(37);
    expect(drawNumber(T.id, T.songs[1].chartHash, A.id, seedOf(0, 37))).toBeNull();
    expect(nextDraw(T.id, T.songs[0].chartHash, A.id)).toBe(seedOf(0, 1));
  });

  it('記録がなければ、参加ファイルを作らない', async () => {
    await expect(serializeEntry(T, A, [null, null], load, baseOf(true))).rejects.toThrow(/まだありません/);
  });
});

describe('大会の順位', () => {
  const r = (exScore: number, bp: number, verified = true): SongResult => ({ exScore, bp, lamp: 'CLEAR', placement: 'regular', playedAt: NOW, verified, notes: [] });
  const e = (player: typeof A, ...results: (SongResult | null)[]): TournamentEntry => ({ player, results });

  it('合計 EX だけで並べ、同点なら BP や曲数が違っても同じ順位にする', () => {
    const C = { id: 'c'.repeat(32), name: 'シー' };
    const D = { id: 'd'.repeat(32), name: 'ディー' };
    const table = standings([e(A, r(100, 9), r(100, 9)), e(B, r(120, 5), r(80, 5)), e(C, r(80, 5), r(120, 5)), e(D, null, null)]);
    expect(table.map((s) => [s.player.name, s.rank])).toEqual([['エー', 1], ['ビー', 1], ['シー', 1]]);
    expect(standings([e(A, r(200, 0), null), e(B, r(100, 9), r(100, 9)), e(C, r(199, 0), null)]).map((s) => s.rank)).toEqual([1, 1, 3]);
  });

  const OLD: GaugeRates = { 'assist-easy': 100, easy: 100, normal: 100, hard: 100, 'ex-hard': 110 };

  it('倍率が ON の大会では、達成した段階の倍率を掛けて並べる。FAILED にも掛ける', () => {
    const rules = { clearRates: { ...DEFAULT_RATES, normal: 1000, 'ex-hard': 1100 } };
    const on = (result: SongResult, stage: Stage) => ({ ...result, stage });
    const table = standings([e(A, on(r(105, 0), 'normal')), e(B, on(r(100, 9), 'ex-hard'))], rules);
    expect(table.map((s) => [s.player.name, s.rank, s.score, s.exScore])).toEqual([['ビー', 1, 110000, 100], ['エー', 2, 105000, 105]]);
    // 端数で同点が割れない: 110 × 1.000 と 100 × 1.100
    expect(standings([e(A, on(r(110, 0), 'normal')), e(B, on(r(100, 9), 'ex-hard'))], rules).map((s) => s.rank)).toEqual([1, 1]);
    expect(mergeEntry([e(A, on(r(105, 0), 'normal'))], e(A, on(r(100, 9), 'ex-hard')), rules)[0].results[0]?.exScore).toBe(100);
    expect((['failed', 'assist-easy', 'easy'] as const).map((s) => standings([e(A, on(r(100, 9), s))], rules)[0].score)).toEqual([95000, 97500, 100000]);
  });

  it('前の版で倍率を決めた大会は、終わったときのゲージの倍率のまま並べる', () => {
    const table = standings([e(A, { ...r(105, 0), gauge: 'normal' }), e(B, { ...r(100, 9), gauge: 'ex-hard' })], { gaugeRates: OLD });
    expect(table.map((s) => [s.player.name, s.rank, s.score])).toEqual([['ビー', 1, 110000], ['エー', 2, 105000]]);
  });

  it('倍率は大会IDに入る。OFF の大会のIDと決まりは、倍率ができる前と同じ', () => {
    const { gaugeType: _, ...rules } = RULES;
    const make = (more: { clearRates?: ClearRates; gaugeRates?: GaugeRates } = {}) => createTournament({ ...SPEC, rules: { ...rules, ...more } });
    const weighed = make({ clearRates: DEFAULT_RATES });
    const old = make({ gaugeRates: OLD });
    expect('clearRates' in make().rules).toBe(false);
    expect(new Set([weighed.id, old.id, make().id, make({ clearRates: { ...DEFAULT_RATES, hard: 1031 } }).id]).size).toBe(4);
    for (const t of [weighed, old]) {
      expect(parseTournament(serializeTournament(t))).toEqual(t);
      expect(() => parseTournament(JSON.stringify({ ...(JSON.parse(serializeTournament(t)) as object), rules: make().rules }))).toThrow(/大会ID/);
    }
    expect(() => make({ clearRates: { ...DEFAULT_RATES, hard: 499 } })).toThrow(/倍率/);
    expect(() => make({ clearRates: { ...DEFAULT_RATES, hard: 1000.5 } })).toThrow(/倍率/);
    expect(() => make({ gaugeRates: { ...OLD, hard: 49 } })).toThrow(/倍率/);
  });

  it('何度送っても曲ごとのベストが残り、確かめた記録を優先する', () => {
    const merged = mergeEntry([e(A, r(100, 9), r(50, 1))], e(A, r(90, 0), r(60, 1)));
    expect(merged).toHaveLength(1);
    expect(merged[0].results.map((x) => x?.exScore)).toEqual([100, 60]);
    expect(mergeEntry([e(A, r(999, 0, false))], e(A, r(100, 9)))[0].results[0]?.exScore).toBe(100);
    expect(mergeEntry([e(A, r(100, 9))], e(A, null))[0].results[0]?.exScore).toBe(100);
  });
});
