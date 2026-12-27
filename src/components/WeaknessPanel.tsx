import { useMemo } from 'react';
import { noteUnitLabel } from '../engine/chartTraits';
import { JUDGE_TIMING_LABELS } from '../engine/judge';
import type { RunRecord } from '../engine/runTypes';
import { MIN_CHARTS, MIN_NOTES } from '../engine/weakness';
import { isSameTiming } from '../engine/weakness';
import type { JudgeTiming } from '../engine/types';
import type { UnitResult } from '../engine/weakness';
import { RECENT_PLAYS, useWeaknesses } from '../useWeaknesses';

const percent = (rate: number) => `${(rate * 100).toFixed(1)}%`;

/** 判断できない理由のうち、遊べば解消するもの */
function shortage({ charts, notes }: UnitResult): string {
  if (charts === 0) return 'データなし';
  if (charts < MIN_CHARTS) return `あと${MIN_CHARTS - charts}譜面`;
  if (notes < MIN_NOTES) return 'ノーツ不足';
  return '差が不確か';
}

function UnitList({ title, items, note }: { title: string; items: UnitResult[]; note?: (r: UnitResult) => string }) {
  if (items.length === 0) return null;
  return (
    <div className="weakness-rest" role="group" aria-label={title}>
      <span className="panel-sub">{title}:</span>
      {items.map((r) => (
        <span key={r.unit} className="trait-tag">
          {noteUnitLabel(r.unit)}
          {note && `（${note(r)}）`}
        </span>
      ))}
    </div>
  );
}

/** ミスが多い配置。示すのは配置だけで、押し方や原因には触れない。 */
export function WeaknessPanel({ runs, timing }: { runs: readonly RunRecord[]; timing: JudgeTiming }) {
  const sameTiming = useMemo(() => runs.filter((r) => isSameTiming(r, timing)), [runs, timing]);
  const others = runs.length - sameTiming.length;
  const report = useWeaknesses(sameTiming);
  const by = (verdict: UnitResult['verdict']) =>
    report?.results.filter((r) => r.verdict === verdict) ?? [];
  const weak = by('weak');
  const unknown = by('unknown');
  return (
    <div className="panel">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">ミスが多い配置</h2>
          <div className="panel-sub" style={{ marginTop: 2 }}>
            最後まで通したプレイの新しい{RECENT_PLAYS}回（判定幅が{JUDGE_TIMING_LABELS[timing]}のもの）から、密度の近い別の配置と比べます。
            1回の打ち損ねで後に連なった BAD は、1個と数えます
          </div>
        </div>
        {report && <span className="panel-sub">集計したプレイ: {report.plays}回</span>}
      </div>
      <div aria-live="polite">
        {!report ? (
          <p className="panel-sub">集計しています…</p>
        ) : weak.length > 0 ? (
          <ul className="weakness-list">
            {weak.map((r) => (
              <li key={r.unit} className="weakness-item">
                <strong>{noteUnitLabel(r.unit)}</strong> でミスが多い
                <div className="panel-sub">
                  ミス {percent(r.missRate)}（密度の近い別の配置では {percent(r.peerMissRate)}）・
                  {r.charts}譜面 {r.notes.toLocaleString()}ノーツ
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="panel-sub">
            {unknown.length === report.results.length
              ? `まだ判断できません。いろいろな傾向の譜面を最後まで通すと、結果が出ます（1つの配置につき${MIN_CHARTS}譜面以上）。`
              : '今のところ、はっきりミスが多い配置はありません。'}
          </p>
        )}
      </div>
      {report !== null && report.plays > 0 && (
        <>
          <UnitList title="はっきりした差なし" items={by('even')} />
          <UnitList title="まだ判断できない" items={unknown} note={shortage} />
        </>
      )}
      {others > 0 && (
        <p className="panel-sub">判定幅の違う{others}回は混ぜていません。見るときは、判定幅の設定を切り替えてください。</p>
      )}
      {report !== null && report.skipped > 0 && (
        <p className="panel-sub">記録から成績を再現できなかった{report.skipped}回は使っていません。</p>
      )}
    </div>
  );
}
