// 対戦の倍率（MATCH-002）を決めるための測定。記録はリポジトリの外に置く。
// 使い方: TS を読める環境で clearRates.ts <plays.json> [倍率7つ。達成なし,A-EASY,EASY,NORMAL,HARD,EX-HARD,FC の千分率]...
// 実際の1回ごとの EX 率と BP 率を、同じ割合の打鍵に直して本物の判定に流し、ゲージごとの成否と点数を出す。
// 仮定: BP は半分が BAD・半分が見逃し。曲の中では、16区間の難しさの差（対数正規、σ=1）に応じて固まる
import { readFileSync } from 'node:fs';
import { generateChart } from '../../src/engine/generator';
import { JUDGE_TIMINGS, JudgeEngine } from '../../src/engine/judge';
import { createRng } from '../../src/engine/prng';
import { DEFAULT_GENERATOR_CONFIG } from '../../src/engine/share';
import { DEFAULT_RATES, STAGES, stageOf } from '../../src/engine/versus/clearRates';
import type { ClearRates, Stage } from '../../src/engine/versus/clearRates';
import type { BmsPlay } from '../../src/engine/bms/bmsPlay';
import type { SelectGauge } from '../../src/engine/types';

const [path, ...sets] = process.argv.slice(2);
const SAMPLES = 1500;
const GAUGES: SelectGauge[] = ['normal', 'hard', 'ex-hard'];
const rng = createRng(1);
const normal = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const quantile = (list: number[], q: number) => [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) * q)];

const plays = (JSON.parse(readFileSync(path, 'utf8')) as BmsPlay[]).filter((p) => p.kind !== 'best' && p.exScore && p.bp !== null && p.notes && p.notes >= 300 && p.exScore / p.notes / 2 >= 0.4);
const chart = generateChart({ ...DEFAULT_GENERATOR_CONFIG, measures: 64, seed: 7 });
const notes = chart.notes.filter((n) => n.type !== 1);
console.log(`記録 ${plays.length}件、譜面 ${notes.length}ノーツ`);

interface Sim { ex: number; by: Record<SelectGauge, { ex: number; stage: Stage }> }
function simulate(exRate: number, bpRate: number): Sim {
  const weights = Array.from({ length: 16 }, () => Math.exp(normal()));
  const mean = weights.reduce((a, b) => a + b) / 16;
  const hit = notes.map((_, i) => {
    if (rng() < (bpRate * weights[Math.floor((i / notes.length) * 16)]) / mean) return rng() < 0.5 ? 'bad' : 'miss';
    // 残りのノーツで EX 率を合わせる。PGREAT と GREAT だけで足りなければ GOOD を混ぜる
    const need = Math.min(1, exRate / Math.max(0.01, 1 - bpRate));
    return need >= 0.5 ? (rng() < need * 2 - 1 ? 'pg' : 'gr') : rng() < need * 2 ? 'gr' : 'gd';
  });
  const { PGREAT, GREAT, GOOD, BAD } = JUDGE_TIMINGS.normal.tap;
  const offset = { pg: 0, gr: (PGREAT + GREAT) / 2, gd: (GREAT + GOOD) / 2, bad: (GOOD + BAD) / 2 };
  const run = (gauge: SelectGauge) => {
    const judge = new JudgeEngine();
    judge.reset(notes, gauge, JUDGE_TIMINGS.normal, 'under');
    const events = notes.flatMap((n, i) => (hit[i] === 'miss' ? [] : [{ lane: n.l, at: n.timeMs + offset[hit[i] as keyof typeof offset] }])).sort((a, b) => a.at - b.at);
    for (const e of events) {
      judge.update(e.at, e.at);
      judge.handleInput(e.lane, 'press', e.at, e.at);
      judge.handleInput(e.lane, 'release', e.at + 5, e.at + 5);
    }
    judge.update(chart.totalDurationMs + 5000, chart.totalDurationMs + 5000);
    const s = judge.getSnapshot();
    return { ex: s.exScore / s.maxPossibleEx, stage: stageOf(s, true) };
  };
  const by = Object.fromEntries(GAUGES.map((g) => [g, run(g)])) as Sim['by'];
  return { ex: by.normal.ex, by };
}

const sims = Array.from({ length: SAMPLES }, () => {
  const p = plays[Math.floor(rng() * plays.length)];
  return simulate(p.exScore! / p.notes! / 2, p.bp! / p.notes!);
});
const share = (list: Sim[], test: (s: Sim) => boolean) => list.filter(test).length / Math.max(1, list.length);
console.log('\nEX 率ごとの、そのゲージを選んでクリアする割合');
for (const [lo, hi] of [[0.5, 0.6], [0.6, 0.7], [0.7, 0.75], [0.75, 0.8], [0.8, 0.85], [0.85, 0.9], [0.9, 1.01]]) {
  const bin = sims.filter((s) => s.ex >= lo && s.ex < hi);
  console.log(`${pct(lo)}〜 n=${bin.length}`, GAUGES.map((g) => `${g} ${pct(share(bin, (s) => s.by[g].stage === g || s.by[g].stage === 'full-combo'))}`).join(' '), `FC ${pct(share(bin, (s) => s.by.normal.stage === 'full-combo'))}`);
}
console.log('\n段階ごとの EX 率の中央値', STAGES.map((st) => {
  const list = sims.flatMap((s) => GAUGES.filter((g) => s.by[g].stage === st).map(() => s.ex));
  return `${st} ${list.length ? pct(quantile(list, 0.5)) : '-'}`;
}).join(' '));

const all: [string, ClearRates][] = [['今の初期値', DEFAULT_RATES], ...sets.map((s): [string, ClearRates] => [s, Object.fromEntries(s.split(',').map((v, i) => [STAGES[i], Number(v)])) as ClearRates])];
for (const [name, rates] of all) {
  console.log(`\n== ${name}: ${STAGES.map((s) => `${s} ${rates[s]}`).join(' ')}`);
  console.log('達成なしの人が、クリアした人に勝つのに要る EX の差', STAGES.slice(3).map((s) => `${s} ${pct(rates[s] / rates.failed - 1)}`).join(' '));
  // 2人がゲージを等しい確率で選ぶとする。EX の差が gap のとき、低い方が倍率で勝つ割合
  for (const gap of [0.02, 0.05, 0.1]) {
    let [n, flips] = [0, 0];
    for (let k = 0; k < 40_000; k++) {
      const [a, b] = [sims[Math.floor(rng() * sims.length)], sims[Math.floor(rng() * sims.length)]];
      const [x, y] = [a.by[GAUGES[Math.floor(rng() * 3)]], b.by[GAUGES[Math.floor(rng() * 3)]]];
      if (Math.abs(x.ex / y.ex - 1 - gap) > gap * 0.25) continue;
      n++;
      if (x.ex * rates[x.stage] < y.ex * rates[y.stage]) flips++;
    }
    console.log(`EX の差が約 ${pct(gap)}: 倍率で順位が入れ替わる ${pct(flips / Math.max(1, n))}（n=${n}）`);
  }
  for (const [lo, hi] of [[0.6, 0.7], [0.7, 0.75], [0.75, 0.8], [0.8, 0.85], [0.85, 0.9], [0.9, 1.01]]) {
    const bin = sims.filter((s) => s.ex >= lo && s.ex < hi);
    console.log(`EX ${pct(lo)}〜 の人の平均の倍率`, GAUGES.map((g) => `${g} ${(bin.reduce((a, s) => a + rates[s.by[g].stage], 0) / Math.max(1, bin.length)).toFixed(0)}`).join(' '));
  }
}
