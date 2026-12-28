// レーダー6指標を公式値と照合する。譜面・公式値はリポジトリ外に置く。
// 使い方: node tools/calibration/radarCompare.ts <照合用JSONのフォルダ...> [--charts] [--errors=誤差の一覧.csv]
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ChartNote } from '../../src/engine/types.ts';
import { RADAR_AXES, RADAR_REFERENCE, analyzeChart, radarValue, type RadarValues } from '../../src/engine/chartTraits.ts';

interface CalibrationChart {
  tag: string;
  diff: string;
  title: string;
  tempo: [timeMs: number, bpm: number][];
  notes: [timeMs: number, lane: number, holdMs: number][];
  /** 公式の SOF-LAN は SOFLAN という名前で入っている */
  official: Record<string, number>;
}

/** 公式の表示上限。この値は「200 以上」という意味しか持たない */
const OFFICIAL_CAP = 200;
const isCapped = (value: number) => value >= OFFICIAL_CAP;

const args = process.argv.slice(2);
const flags = args.filter((a) => a.startsWith('--'));
const roots = args.filter((a) => !a.startsWith('--'));
if (roots.length === 0) throw new Error('照合用JSONのフォルダを指定してください');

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

// 同じ譜面が複数のフォルダにあれば、先に指定した方を使う
const files = new Map<string, string>();
for (const root of roots) {
  for (const f of readdirSync(root)) if (f.endsWith('.json') && !files.has(f)) files.set(f, join(root, f));
}
const rows = [...files.values()]
  .map((path) => {
    const chart: CalibrationChart = JSON.parse(readFileSync(path, 'utf8'));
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
  // 低すぎる値は比が暴れるので外す。上限張り付きは正確な値ではないので、下限としてだけ確かめる
  const used = rows.filter((r) => r.official[axis] >= 5 && !isCapped(r.official[axis]) && r.amounts[axis] > 0);
  // 100 を超えると刻みが変わる指標があるので、基準量は 100 以下の譜面だけで見積もる
  const refOf = (rs: typeof rows) => median(rs.map((r) => (100 * r.amounts[axis]) / r.official[axis]));
  const errors = (rs: typeof rows) => {
    const es = rs.map((r) => Math.abs(radarValue(axis, r.amounts[axis]) - r.official[axis])).sort((a, b) => a - b);
    if (es.length === 0) return '—';
    const mean = es.reduce((a, b) => a + b, 0) / es.length;
    return `平均${mean.toFixed(1)} 中央${median(es).toFixed(1)} 90%${es[Math.floor(es.length * 0.9)].toFixed(1)} 最大${es.at(-1)!.toFixed(1)}（${es.length}）`;
  };
  const signed = used.map((r) => radarValue(axis, r.amounts[axis]) - r.official[axis]);
  const low = used.filter((r) => r.official[axis] <= 100);
  const high = used.filter((r) => r.official[axis] > 100);
  const capped = rows.filter((r) => isCapped(r.official[axis]));
  const xs = used.map((r) => r.radar[axis]);
  const ys = used.map((r) => r.official[axis]);
  console.log(
    `\n[${axis}] n=${used.length} 相関=${correlation(xs, ys).toFixed(3)} 順位相関=${correlation(ranks(xs), ranks(ys)).toFixed(3)}`,
    `\n  基準量の候補=${refOf(low).toFixed(3)}（現在 ${RADAR_REFERENCE[axis]}）`,
    `\n  ズレ: 100以下 ${errors(low)}  100超 ${errors(high)}`,
    `\n  偏り（符号つき）: 平均${(signed.reduce((a, b) => a + b, 0) / signed.length).toFixed(1)} 中央${median(signed).toFixed(1)}`,
    `\n  上限張り付き=${capped.length} うち200未満に出たもの=${capped.filter((r) => r.radar[axis] < OFFICIAL_CAP).length}`,
    `\n  公式0なのに実測あり=${rows.filter((r) => r.official[axis] === 0 && r.radar[axis] > 0).length} 公式ありで実測0=${rows.filter((r) => r.official[axis] > 0 && r.amounts[axis] === 0).length}`
  );
}
// 1譜面ごとの誤差。平均だけでは、大きく外れた譜面が隠れる。--errors=出力先.csv（リポジトリの外に置くこと）
const errorsTo = flags.find((f) => f.startsWith('--errors='))?.slice('--errors='.length);
if (errorsTo) {
  const lines = rows.flatMap((r) =>
    RADAR_AXES.filter((a) => r.official[a] >= 5).map((a) => {
      const value = radarValue(a, r.amounts[a]);
      const error = isCapped(r.official[a]) ? '' : (value - r.official[a]).toFixed(2);
      return { a, size: Math.abs(Number(error)), text: [a, r.chart.tag, r.chart.diff, r.official[a], value.toFixed(2), error, isCapped(r.official[a]) ? '上限張り付き' : ''].join(',') };
    })
  );
  lines.sort((x, y) => x.a.localeCompare(y.a) || y.size - x.size);
  writeFileSync(errorsTo, `\uFEFF指標,譜面,難易度,公式値,本アプリ,誤差,備考\n${lines.map((l) => l.text).join('\n')}\n`);
}
if (flags.includes('--charts')) {
  console.log(`\n| 譜面 | ${RADAR_AXES.join(' | ')} |\n|---|${RADAR_AXES.map(() => '---').join('|')}|`);
  for (const r of rows) {
    const cells = RADAR_AXES.map((a) => {
      const diff = r.radar[a] - Math.round(r.official[a]);
      if (isCapped(r.official[a])) return `200以上→${r.radar[a]}`;
      return `${Math.round(r.official[a])}→${r.radar[a]} (${diff > 0 ? '+' : ''}${diff})`;
    });
    console.log(`| ${r.chart.title.replaceAll('|', '\\|')} ${r.chart.diff} | ${cells.join(' | ')} |`);
  }
}
