import { describe, expect, it } from 'vitest';
import { chartFeatures, difficultyLabel, levelIndex, levelToDifficulty, predictDifficulty, traitDeviations, traitsForOption } from '../ability/difficulty';
import type { ChartFeatures } from '../ability/difficulty';
import { clearProbability, fitAbility } from '../ability/model';
import { toObservations, weightAt } from '../ability/observations';
import type { PlayedChart } from '../ability/observations';
import { isAbandoned, reachOf } from '../ability/reach';
import { DEFAULT_ABILITY_SETTINGS } from '../ability/settings';
import type { BmsGauge, BmsLamp, BmsPlay } from '../bms/bmsPlay';
import { BMS_RADAR_AXES } from '../bms/bmsRadar';
import type { BmsRadarAxis, BmsRadarValues } from '../bms/bmsRadar';
import { createRng } from '../prng';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 0, 1);
const traits = (over: Partial<BmsRadarValues> = {}): BmsRadarValues =>
  ({ ...(Object.fromEntries(BMS_RADAR_AXES.map((a) => [a, 0])) as BmsRadarValues), ...over });
const features = (difficulty: number, over: Partial<BmsRadarValues> = {}): ChartFeatures =>
  ({ difficulty, difficultySd: 0.3, levelLabel: null, traits: traits(over) });
let serial = 0;
const play = (lamp: BmsLamp, daysAgo: number | null, gauge: BmsGauge | null = 'hard', over: Partial<BmsPlay> = {}): BmsPlay => ({
  id: `p${serial++}`, source: 'beatoraja', kind: 'play', md5: null, sha256: null, playedAt: daysAgo === null ? null : NOW - daysAgo * DAY,
  gauge, lamp, bp: null, exScore: null, notes: 1000, maxCombo: null, playCount: null, clearCount: null, option: 'regular', ...over,
});
const chart = (key: string, f: ChartFeatures, plays: BmsPlay[]): PlayedChart => ({ key, features: f, plays });
const observe = (charts: PlayedChart[]) => toObservations(charts, DEFAULT_ABILITY_SETTINGS);

/** 地力 12、皿が得意（+0.8）、縦連が苦手（-0.8）な人が HARD で遊んだ記録 */
function simulate(count: number, seed = 1, now = NOW): PlayedChart[] {
  const rng = createRng(seed);
  return Array.from({ length: count }, (_, i) => {
    const f = features(10.5 + rng() * 3, { SCRATCH: rng() * 3 - 1.5, jack: rng() * 3 - 1.5 });
    const ability = 12 + 0.8 * f.traits!.SCRATCH - 0.8 * f.traits!.jack;
    const cleared = rng() < 1 / (1 + Math.exp(-1.6 * (ability - f.difficulty)));
    return chart(`c${i}`, f, [play(cleared ? 'HARD' : 'FAILED', (NOW - now) / DAY + rng() * 30)]);
  });
}

describe('難易度のものさし', () => {
  it('☆から★へ続き、表示と行き来できる', () => {
    expect(levelToDifficulty('☆', '11')).toBe(11);
    expect(levelToDifficulty('▽', '12+')).toBe(12.5);
    expect(difficultyLabel(levelToDifficulty('★', '7')!)).toBe('★7.0');
    expect(difficultyLabel(10.24)).toBe('☆10.2');
    expect(levelToDifficulty('★', '???')).toBeNull();
    expect(levelToDifficulty('ln', '3')).toBeNull();
  });

  it('表のない譜面は、レーダーから予測して不確かさを大きくする', () => {
    const radar = traits({ NOTES: 160, PEAK: 160, CHORD: 160 });
    const unknown = chartFeatures(null, radar);
    expect(unknown.difficulty).toBeCloseTo(predictDifficulty(radar));
    expect(unknown.difficulty).toBeGreaterThan(13);
    expect(unknown.difficultySd).toBeGreaterThan(chartFeatures({ symbol: '★', level: '9' }, radar).difficultySd);
  });

  it('同じレーダーでも、難しい帯ではふつう、易しい帯では濃いと読む', () => {
    const radar = traits({ NOTES: 160 });
    expect(traitDeviations(radar, 15).NOTES).toBeCloseTo(0, 0);
    expect(traitDeviations(radar, 10).NOTES).toBeGreaterThan(2);
  });

  it('縦連と軸を外すのは、ノーツごとに引き直すオプションだけ', () => {
    const t = traits({ jack: 2, axis: 1, CHORD: 1 });
    expect(traitsForOption(t, 'random')).toEqual(t);
    expect(traitsForOption(t, 'mirror')).toEqual(t);
    expect(traitsForOption(t, 's-random')).toEqual(traits({ CHORD: 1 }));
  });

  it('表の優先順は、追加した順によらない', () => {
    const table = (symbol: string, level: string) => ({ source: symbol, name: symbol, symbol, levels: [level], fetchedAt: 0,
      entries: [{ level, title: '', artist: '', md5: 'm', sha256: '', url: '', urlDiff: '' }] });
    const tables = [table('▽', '12'), table('★', '3')] as unknown as Parameters<typeof levelIndex>[0];
    expect(levelIndex(tables).index.get('m')).toEqual({ symbol: '★', level: '3', difficulty: 12.9 });
  });
});

describe('記録の読み方', () => {
  it('挑んでいないランプは、失敗にせず欠測にする', () => {
    const o = observe([chart('a', features(11), [play('EASY', 1, 'easy')])]);
    expect(o.map((x) => [x.lamp, x.cleared])).toEqual([['EASY', true]]);
  });

  it('ゲージが分からないときは、まわりの記録でそのランプを狙っていたかを見る', () => {
    const easyOnly = Array.from({ length: 20 }, (_, i) => chart(`e${i}`, features(15), [play(i % 2 ? 'EASY' : 'FAILED', 5, null)]));
    expect(new Set(observe(easyOnly).map((o) => o.lamp))).toEqual(new Set(['EASY']));
    const mixed = easyOnly.map((c, i) => (i < 5 ? chart(c.key, c.features, [play('HARD', 5, null)]) : c));
    expect(observe(mixed).filter((o) => o.lamp === 'HARD' && !o.cleared).length).toBe(15);
  });

  it('狙ったか分からなくても、BP が多すぎるプレイだけは弱い失敗として数える', () => {
    const o = observe([chart('a', features(15), [play('EASY', 1, 'easy', { bp: 70 })]), chart('b', features(15), [play('EASY', 1, 'easy', { bp: 30 })])]);
    expect(o.filter((x) => x.lamp === 'HARD').map((x) => [x.chart, x.cleared, x.inferred, x.strength])).toEqual([['a', false, true, 0.5]]);
  });

  it('成功はゆっくり、失敗は速く古びる。日時がない記録は弱い', () => {
    const [ok, ng] = observe([chart('a', features(11), [play('HARD', 180)]), chart('b', features(11), [play('FAILED', 180)])])
      .filter((o) => o.lamp === 'HARD');
    expect(weightAt(ok, NOW, DEFAULT_ABILITY_SETTINGS)).toBeCloseTo(0.63, 2);
    expect(weightAt(ng, NOW, DEFAULT_ABILITY_SETTINGS)).toBeCloseTo(1 / 16, 3);
    const [undated] = observe([chart('c', features(11), [play('HARD', null, null, { kind: 'best' })])]).filter((o) => o.lamp === 'HARD');
    expect(weightAt(undated, NOW, DEFAULT_ABILITY_SETTINGS)).toBe(DEFAULT_ABILITY_SETTINGS.undatedWeight);
  });

  it('同じ譜面を何度クリアしても、1回ぶんにしかならない', () => {
    const once = observe([chart('a', features(11), [play('HARD', 1)])]);
    expect(observe([chart('a', features(11), [play('HARD', 9), play('HARD', 5), play('HARD', 1)])])).toHaveLength(once.length);
  });
});

describe('能力の推定', () => {
  it('作った人の地力と、得意・不得意を取り戻す', () => {
    const { lamps } = fitAbility(observe(simulate(600)), { now: NOW });
    expect(Math.abs(lamps.HARD.overall.value - 12)).toBeLessThan(0.4);
    expect(lamps.HARD.traits.SCRATCH.value).toBeGreaterThan(0.4);
    expect(lamps.HARD.traits.jack.value).toBeLessThan(-0.4);
    expect(Math.abs(lamps.HARD.traits.delay.value)).toBeLessThan(0.05);
  });

  it('測っていない傾向は、苦手ではなく不確かと出る', () => {
    const { common } = fitAbility(observe(simulate(600)), { now: NOW });
    expect(common.traits.gachi.value).toBeCloseTo(0);
    expect(common.traits.gachi.sd).toBeGreaterThan(common.traits.jack.sd * 2);
  });

  it('記録がなければ見込みだけを返し、記録が増えるほど確かになる', () => {
    const sd = [0, 20, 300].map((n) => fitAbility(observe(simulate(n)), { now: NOW }).lamps.HARD.overall.sd);
    expect(sd[1]).toBeLessThan(sd[0]);
    expect(sd[2]).toBeLessThan(sd[1]);
    expect(sd.every(Number.isFinite)).toBe(true);
  });

  it('傾向込みの予測は、総合の地力だけの予測より、まだ見ていない譜面でよく当たる', () => {
    const observations = observe(simulate(400));
    const [full, overall] = [true, false].map((useTraits) => fitAbility(observations, { now: NOW, useTraits }));
    const loss = (ability: typeof full, useTraits: boolean) =>
      observe(simulate(400, 2)).filter((o) => o.lamp === 'HARD').reduce((sum, o) => {
        const p = clearProbability(ability, 'HARD', o, { useTraits });
        return sum - Math.log(o.cleared ? p : 1 - p);
      }, 0);
    expect(loss(full, true)).toBeLessThan(loss(overall, false) * 0.95);
  });

  it('昔できても最近できていなければ、今の見込みは下がる', () => {
    const old = simulate(200, 1, NOW - 400 * DAY);
    const slump = Array.from({ length: 80 }, (_, i) => chart(`s${i}`, features(10 + (i % 20) / 10), [play('FAILED', i % 20)]));
    const [before, after] = [old, [...old, ...slump]].map((c) => fitAbility(observe(c), { now: NOW }));
    expect(clearProbability(after, 'HARD', features(11))).toBeLessThan(clearProbability(before, 'HARD', features(11)) - 0.3);
  });

  it('HARD の方が CLEAR より取りやすい人も、そのまま表す', () => {
    const charts = Array.from({ length: 200 }, (_, i) => {
      const f = features(10 + (i % 30) / 10);
      const hard = i % 2 === 0;
      return chart(`c${i}`, f, [play(hard ? (f.difficulty < 12 ? 'HARD' : 'FAILED') : f.difficulty < 11 ? 'CLEAR' : 'FAILED', 3, hard ? 'hard' : 'normal')]);
    });
    const { lamps } = fitAbility(observe(charts), { now: NOW });
    expect(lamps.HARD.overall.value).toBeGreaterThan(lamps.CLEAR.overall.value);
  });

  it('EASY より NORMAL、HARD より EX-HARD の方が取りやすいとは言わない', () => {
    const charts = Array.from({ length: 100 }, (_, i) => chart(`c${i}`, features(10 + i / 25), [play(i < 50 ? 'CLEAR' : 'FAILED', 3, i < 50 ? 'normal' : 'easy')]));
    const ability = fitAbility(observe(charts), { now: NOW });
    for (const d of [10, 12, 14, 16]) {
      const p = (lamp: 'EASY' | 'CLEAR' | 'HARD' | 'EX-HARD' | 'FULL COMBO') => clearProbability(ability, lamp, features(d));
      expect(p('CLEAR')).toBeLessThanOrEqual(p('EASY'));
      expect(p('EX-HARD')).toBeLessThanOrEqual(p('HARD'));
      expect(p('FULL COMBO')).toBeLessThanOrEqual(p('EX-HARD'));
    }
  });

  it('同じ譜面で失敗が続けば、その譜面の見込みだけが下がる', () => {
    const base = simulate(300);
    const stuck = chart('stuck', features(11), [play('FAILED', 1), play('FAILED', 2), play('FAILED', 3)]);
    const ability = fitAbility(observe([...base, stuck]), { now: NOW });
    expect(clearProbability(ability, 'HARD', features(11), { chart: 'stuck' })).toBeLessThan(clearProbability(ability, 'HARD', features(11)) - 0.1);
  });

  it('どの軸の名前も、傾向として扱う', () => {
    const { common } = fitAbility([], { now: NOW });
    expect(Object.keys(common.traits)).toEqual([...BMS_RADAR_AXES] satisfies BmsRadarAxis[]);
  });
});

describe('達成した譜面の分布から読む', () => {
  const s = DEFAULT_ABILITY_SETTINGS;
  const off = { ...s, reachSd: Infinity, dropAbandoned: false };
  const levelOf = (charts: PlayedChart[], settings = s, now = NOW) => fitAbility(toObservations(charts, settings), { now, settings }).lamps.HARD.overall.value;
  /** 易しい譜面に、昔のまま残った低いランプ */
  const abandoned = Array.from({ length: 1000 }, (_, i) =>
    chart(`old${i}`, features(8 + (i % 4)), [play('EASY', null, null, { kind: 'best', bp: 200, notes: 1000 })])
  );

  it('放置した低いランプがいくら残っていても、地力は下がらない', () => {
    const now = simulate(200);
    const before = levelOf(now, off) - levelOf([...now, ...abandoned], off);
    expect(before).toBeGreaterThan(0.1);
    expect(Math.abs(levelOf([...now, ...abandoned]) - levelOf(now))).toBeLessThan(before / 2);
  });

  it('最近の記録がそろっていれば、分布ではほとんど動かない', () => {
    const now = simulate(200);
    expect(Math.abs(levelOf(now) - levelOf(now, { ...s, reachSd: Infinity }))).toBeLessThan(0.3);
  });

  it('上位の境目より上の失敗と、日時の分かる失敗は外さない', () => {
    const observations = observe([...simulate(200), ...abandoned]);
    const reach = reachOf(observations, s);
    const dropped = observations.filter((o) => isAbandoned(o, reach));
    expect(dropped.length).toBeGreaterThan(0);
    for (const o of dropped) expect(o.playedAt === null && !o.cleared && o.difficulty < reach[o.lamp]!.edge).toBe(true);
    // 日時のない記録だけの人では外さない
    const undated = observe(abandoned);
    expect(undated.some((o) => isAbandoned(o, reachOf(undated, s)))).toBe(false);
  });
});
