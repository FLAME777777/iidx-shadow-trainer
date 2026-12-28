// 能力推定の当たり具合を、分け方を変えて測る。記録はリポジトリの外に置く。
// 使い方: node --import tsx のように TS を読める環境で、abilityEval.ts <記録のフォルダ> [--split=future|charts] [--year=2026] [--radar-only]
//   plays.json … BmsPlay の配列、all.json … sha256 → { md5, radar, notes }、tables.json … 難易度表の配列
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chartFeatures, levelIndex } from '../../src/engine/ability/difficulty';
import { clearProbability, fitAbility } from '../../src/engine/ability/model';
import { toObservations } from '../../src/engine/ability/observations';
import type { Observation, PlayedChart } from '../../src/engine/ability/observations';
import { DEFAULT_ABILITY_SETTINGS } from '../../src/engine/ability/settings';
import type { BmsPlay, TargetLamp } from '../../src/engine/bms/bmsPlay';
import type { BmsRadarValues } from '../../src/engine/bms/bmsRadar';
import type { DifficultyTable } from '../../src/engine/bms/difficultyTable';

const [root, ...flags] = process.argv.slice(2);
const flag = (name: string) => flags.find((f) => f.startsWith(`--${name}`))?.split('=')[1];
const split = flag('split') ?? 'future';
const year = Number(flag('year') ?? 2026);
const radarOnly = flags.includes('--radar-only');
const load = <T>(name: string): T => JSON.parse(readFileSync(join(root, name), 'utf8')) as T;

const info = load<Record<string, { md5: string; radar: BmsRadarValues; notes: number | null }>>('all.json');
const { index } = levelIndex(load<DifficultyTable[]>('tables.json'));
const byChart = new Map<string, BmsPlay[]>();
for (const p of load<BmsPlay[]>('plays.json')) {
  if (!p.sha256 || !info[p.sha256] || p.kind === 'best' || p.playedAt === null) continue;
  const play = { ...p, notes: p.notes ?? info[p.sha256].notes };
  const list = byChart.get(p.sha256);
  if (list) list.push(play);
  else byChart.set(p.sha256, [play]);
}
/** 譜面を5組に分ける。sha256 の先頭で決めるので、いつも同じ分け方になる */
const FOLDS = 5;
const foldOf = (key: string) => parseInt(key.slice(0, 6), 16) % FOLDS;
const charts: (PlayedChart & { first: number; fold: number })[] = [...byChart].map(([key, plays]) => ({
  key, plays, first: Math.min(...plays.map((p) => p.playedAt!)), fold: foldOf(key),
  features: chartFeatures(radarOnly ? null : (index.get(info[key].md5) ?? index.get(key) ?? null), info[key].radar),
}));

const byKey = new Map(charts.map((c) => [c.key, c]));

const LAMPS: TargetLamp[] = ['EASY', 'CLEAR', 'HARD', 'EX-HARD'];
interface Row { chart: string; month: number; lamp: TargetLamp; y: number; measured: boolean; seen: boolean; debut: boolean; p: number[] }
const VARIANTS = [
  { name: '総合だけ・補正なし', traits: false, settings: { ...DEFAULT_ABILITY_SETTINGS, recenter: false } },
  { name: '総合だけ・補正あり', traits: false, settings: DEFAULT_ABILITY_SETTINGS },
  { name: '傾向込み・補正なし', traits: true, settings: { ...DEFAULT_ABILITY_SETTINGS, recenter: false } },
  { name: '傾向込み・補正あり', traits: true, settings: DEFAULT_ABILITY_SETTINGS },
];
const rows: Row[] = [];
const pick = (list: readonly PlayedChart[], keep: (at: number) => boolean) =>
  list.map((c) => ({ ...c, plays: c.plays.filter((p) => keep(p.playedAt!)) })).filter((c) => c.plays.length > 0);

for (let month = 0; month < 12; month++) {
  const [from, to] = [Date.UTC(year, month, 1), Date.UTC(year, month + 1, 1)];
  // future … 月初までの記録で、その月を予測する。charts … その月の終わりまでの、ほかの組の譜面の記録で予測する
  for (const fold of split === 'charts' ? Array.from({ length: FOLDS }, (_, i) => i) : [null]) {
    const now = fold === null ? from : to;
    const train = pick(fold === null ? charts : charts.filter((c) => c.fold !== fold), (at) => at < now);
    const known = new Set(train.map((c) => c.key));
    const observations = toObservations(train, DEFAULT_ABILITY_SETTINGS);
    const fits = VARIANTS.map(({ traits, settings }) => fitAbility(observations, { now, settings, useTraits: traits }));
    // 正解は、その月に初めて遊んだ日の結果。続けて遊んだ分は数えない
    const target = pick(charts.filter((c) => fold === null || c.fold === fold), (at) => at >= from && at < to).map((c) => {
      const first = Math.min(...c.plays.map((p) => p.playedAt!));
      return { ...c, plays: c.plays.filter((p) => p.playedAt === first) };
    });
    const truth: Observation[] = toObservations(target, { ...DEFAULT_ABILITY_SETTINGS, impliedWeight: 1, bpWeight: 0 });
    for (const o of truth) {
      if (!LAMPS.includes(o.lamp)) continue;
      const seen = known.has(o.chart);
      const p = fits.map((a, i) => clearProbability(a, o.lamp, o, { useTraits: VARIANTS[i].traits, ...(seen ? { chart: o.chart } : {}) }));
      const { first } = byKey.get(o.chart)!;
      rows.push({ debut: first >= from && first < to, chart: o.chart, month, lamp: o.lamp, y: Number(o.cleared), measured: o.origin !== 'guessed', seen, p });
    }
  }
}

function auc(list: readonly Row[], v: number): number {
  const sorted = list.map((r) => [r.p[v], r.y]).sort((a, b) => a[0] - b[0]);
  let [rank, hits] = [0, 0];
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j < sorted.length && sorted[j][0] === sorted[i][0]) j++;
    for (let k = i; k < j; k++) if (sorted[k][1]) { rank += (i + j + 1) / 2; hits++; }
    i = j;
  }
  return (rank - (hits * (hits + 1)) / 2) / (hits * (sorted.length - hits));
}
const loss = (list: readonly Row[], v: number) => -list.reduce((s, r) => s + Math.log(Math.max(1e-6, r.y ? r.p[v] : 1 - r.p[v])), 0) / list.length;
/** 95%の範囲。同じ譜面の結果は互いに似るので、譜面ごとにまとめて選び直す */
function range(list: readonly Row[], v: number): string {
  const groups = new Map<string, Row[]>();
  for (const r of list) (groups.get(r.chart) ?? groups.set(r.chart, []).get(r.chart)!).push(r);
  const pool = [...groups.values()];
  let state = 1;
  const next = () => ((state = (state * 48271) % 2147483647) / 2147483647);
  const values = Array.from({ length: 200 }, () => auc(Array.from(pool, () => pool[Math.floor(next() * pool.length)]).flat(), v)).sort((a, b) => a - b);
  return `${values[5].toFixed(3)}〜${values[194].toFixed(3)}`;
}
const BANDS: [string, number, number][] = [['25%', 0.15, 0.35], ['50%', 0.4, 0.6], ['65%', 0.57, 0.73], ['75%', 0.65, 0.82], ['85%', 0.79, 0.91], ['90%', 0.85, 0.95]];

function report(title: string, list: readonly Row[]): void {
  console.log(`\n## ${title}（${list.length}件、失敗のうち狙いを推定したもの ${list.filter((r) => !r.measured).length} / ${list.filter((r) => !r.y).length}）`);
  VARIANTS.forEach(({ name }, v) => {
    const parts = LAMPS.map((l) => {
      const of = list.filter((r) => r.lamp === l);
      return `${l} ${auc(of, v).toFixed(3)}${v === 3 ? `[${range(of, v)}]` : ''}/${loss(of, v).toFixed(3)}(${of.length})`;
    });
    const mean = LAMPS.reduce((s, l) => s + auc(list.filter((r) => r.lamp === l), v), 0) / LAMPS.length;
    console.log(`${name}: ${parts.join('  ')}  ランプ別の平均 ${mean.toFixed(3)}  全体 ${auc(list, v).toFixed(3)}/${loss(list, v).toFixed(3)}`);
  });
  for (const v of [2, 3]) {
    for (const lamp of [null, ...LAMPS]) {
      const cells = BANDS.map(([label, low, high]) => {
        const of = list.filter((r) => (lamp === null || r.lamp === lamp) && r.p[v] >= low && r.p[v] < high);
        const mean = (f: (r: Row) => number) => ((100 * of.reduce((s, r) => s + f(r), 0)) / of.length).toFixed(0);
        return of.length < 20 ? `${label}:-` : `${label}付近 ${mean((r) => r.p[v])}→${mean((r) => r.y)}(${of.length})`;
      });
      console.log(`校正 ${VARIANTS[v].name} ${lamp ?? '全体'}: ${cells.join(' ')}`);
    }
  }
}
console.log(`分け方: ${split} ${year}年 ${radarOnly ? 'レーダーだけ' : '難易度表あり'}`);
report('初めて遊んだ譜面', rows.filter((r) => r.debut));
// 遊び直しは、ランプやスコアが良くなったときだけ残る記録だと、成功に片寄る。並べ替えの参考にとどめる
report('遊び直し', rows.filter((r) => !r.debut));
