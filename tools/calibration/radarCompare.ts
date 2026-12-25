// レーダー6指標を公式値と照合する。譜面・公式値はリポジトリ外に置く。
// 使い方: node tools/calibration/radarCompare.ts <照合用JSONのフォルダ> [--charts]
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { ChartNote } from '../../src/engine/types.ts';
import { RADAR_AXES, RADAR_REFERENCE, analyzeChart, type RadarValues } from '../../src/engine/chartTraits.ts';

interface CalibrationChart {
  tag: string;
  diff: string;
  title: string;
  tempo: [timeMs: number, bpm: number][];
  notes: [timeMs: number, lane: number, holdMs: number][];
  /** 公式の SOF-LAN は SOFLAN という名前で入っている */
  official: Record<string, number>;
}

const [root, ...flags] = process.argv.slice(2);
if (!root) throw new Error('照合用JSONのフォルダを指定してください');

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length === 0 ? NaN : (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2;
};
const correlation = (xs: number[], ys: number[]) => {
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  const [mx, my] = [mean(xs), mean(ys)];
  const sum = (f: (i: number) => number) => xs.reduce((a, _, i) => a + f(i), 0);
  return (
    sum((i) => (xs[i] - mx) * (ys[i] - my)) /
    Math.sqrt(sum((i) => (xs[i] - mx) ** 2) * sum((i) => (ys[i] - my) ** 2))
  );
};
const ranks = (xs: number[]) => {
  const order = xs.map((_, i) => i).sort((a, b) => xs[a] - xs[b]);
  const out: number[] = [];
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j < order.length && xs[order[j]] === xs[order[i]]) j++;
    for (let k = i; k < j; k++) out[order[k]] = (i + j - 1) / 2;
    i = j;
  }
  return out;
};

const rows = readdirSync(root)
  .filter((f) => f.endsWith('.json'))
  .map((f) => {
    const chart: CalibrationChart = JSON.parse(readFileSync(join(root, f), 'utf8'));
    const notes = chart.notes.map(
      ([timeMs, l, holdMs], id) =>
        ({ id, l, timeMs, type: holdMs > 0 ? 1 : 0, endTimeMs: holdMs > 0 ? timeMs + holdMs : undefined }) as ChartNote
    );
    const { amounts, radar } = analyzeChart(notes, chart.tempo.map(([timeMs, speed]) => ({ timeMs, speed })));
    const official = Object.fromEntries(
      RADAR_AXES.map((a) => [a, chart.official[a === 'SOFRAN' ? 'SOFLAN' : a] ?? 0])
    ) as RadarValues;
    return { chart, amounts, radar, official };
  })
  // 公式値が載っていない譜面は全指標が 0 になっている
  .filter((r) => RADAR_AXES.some((a) => r.official[a] > 0));

console.log(`${rows.length} 譜面 / ${new Set(rows.map((r) => r.chart.tag)).size} 曲`);
for (const axis of RADAR_AXES) {
  // 低すぎる値は比が暴れ、公式値は 200 で頭打ちになるので、どちらも計算から外す
  const used = rows.filter((r) => r.official[axis] >= 5 && r.official[axis] < 199.9 && r.amounts[axis] > 0);
  const refOf = (rs: typeof rows) => median(rs.map((r) => (100 * r.amounts[axis]) / r.official[axis]));
  const errorWith = (ref: number, rs: typeof rows) =>
    median(rs.map((r) => Math.abs((100 * r.amounts[axis]) / ref - r.official[axis])));
  const songs = [...new Set(used.map((r) => r.chart.tag))].sort();
  const [even, odd] = [0, 1].map((k) => used.filter((r) => songs.indexOf(r.chart.tag) % 2 === k));
  const band = [[5, 50], [50, 100], [100, 200]].map(([lo, hi]) => {
    const rs = used.filter((r) => r.official[axis] >= lo && r.official[axis] < hi);
    return `${lo}-${hi}: ${refOf(rs).toFixed(2)}(${rs.length})`;
  });
  const xs = used.map((r) => r.amounts[axis]);
  const ys = used.map((r) => r.official[axis]);
  console.log(
    `\n[${axis}] n=${used.length} 相関=${correlation(xs, ys).toFixed(3)} 順位相関=${correlation(ranks(xs), ranks(ys)).toFixed(3)}`,
    `\n  基準量の候補=${refOf(used).toFixed(2)}（現在 ${RADAR_REFERENCE[axis]}）  帯域ごと ${band.join('  ')}`,
    `\n  ズレの中央値: 候補=${errorWith(refOf(used), used).toFixed(1)} 現在=${errorWith(RADAR_REFERENCE[axis], used).toFixed(1)}`,
    `別の曲で検証=${errorWith(refOf(even), odd).toFixed(1)} / ${errorWith(refOf(odd), even).toFixed(1)}`,
    `\n  公式0なのに実測あり=${rows.filter((r) => r.official[axis] === 0 && r.radar[axis] > 0).length} 公式ありで実測0=${rows.filter((r) => r.official[axis] > 0 && r.amounts[axis] === 0).length}`
  );
}
if (flags.includes('--charts')) {
  console.log(`\n| 譜面 | ${RADAR_AXES.join(' | ')} |\n|---|${RADAR_AXES.map(() => '---').join('|')}|`);
  for (const r of rows) {
    const cells = RADAR_AXES.map((a) => {
      const diff = r.radar[a] - Math.round(r.official[a]);
      return `${Math.round(r.official[a])}→${r.radar[a]} (${diff > 0 ? '+' : ''}${diff})`;
    });
    console.log(`| ${r.chart.title.replaceAll('|', '\\|')} ${r.chart.diff} | ${cells.join(' | ')} |`);
  }
}
