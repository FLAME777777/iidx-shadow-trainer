import { useState } from 'react';
import { TRAIT_LABELS } from '../engine/chartTraits';
import type { TraitTag } from '../engine/chartTraits';
import { downloadBlob } from '../engine/resultImage';
import { loadRefits, refitsCsv } from '../engine/refitStats';

/** 自動の作り直しの集計。ふだんは見る必要がないので畳んでおく */
export function RefitStatsPanel() {
  const [rows] = useState(loadRefits);
  if (rows.length === 0) return null;
  const sum = (f: (r: (typeof rows)[number]) => number) => rows.reduce((s, r) => s + f(r), 0);
  const charts = sum((r) => r.charts);
  const refit = charts - sum((r) => r.byFits[0]);
  const worst = rows.filter((r) => r.charts > r.byFits[0]).sort((a, b) => (b.charts - b.byFits[0]) / b.charts - (a.charts - a.byFits[0]) / a.charts).slice(0, 12);
  return (
    <details className="panel">
      <summary>譜面の自動の作り直し（{charts} 譜面のうち {refit}、想定を超えたまま {sum((r) => r.gaveUp)}）</summary>
      <p className="panel-sub">傾向を選んで作った譜面が、レベルの想定を超えたときは、最大5回まで作り直します。その回数の集計です。</p>
      {worst.length > 0 && (
        <table className="lane-table">
          <thead><tr><th>傾向</th><th>Lv</th><th>譜面</th><th>作り直した</th><th>超えたまま</th></tr></thead>
          <tbody>
            {worst.map((r) => (
              <tr key={`${r.generator}/${r.level}/${r.traits}`}>
                <td>{r.traits.split('+').map((t) => TRAIT_LABELS[t as TraitTag] ?? t).join('＋')}</td><td>{r.level}</td><td>{r.charts}</td><td>{r.charts - r.byFits[0]}</td><td>{r.gaveUp}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <button className="btn btn-sm" onClick={() => downloadBlob(new Blob([`\uFEFF${refitsCsv(rows)}`], { type: 'text/csv' }), 'refit-stats.csv')}>集計を書き出す（CSV）</button>
    </details>
  );
}
