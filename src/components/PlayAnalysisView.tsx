import { useMemo, useState } from 'react';
import { gaugeOutcomes } from '../engine/gaugeOutcomes';
import type { JudgeSplit, LaneScore } from '../engine/playAnalysis';
import type { RunBundle } from '../engine/runTypes';
import type { PlayResultPayload, PlaySide } from '../engine/types';
import { CHART_COLORS } from './chartColors';
import { GAUGE_LABELS } from './ruleLabels';
import { ScoreGraph } from './ScoreGraph';
import { ScrubChart } from './ScrubChart';

const JUDGE_NAMES = { PGREAT: 'PERFECT GREAT', GREAT: 'GREAT', GOOD: 'GOOD', BAD: 'BAD', POOR: 'POOR' } as const;

const pct = (n: number, total: number): string => (total === 0 ? '−' : `${((n / total) * 100).toFixed(1)}%`);
const ms = (v: number | null): string => (v === null ? '−' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}ms`);

/** 1プレイを、時間・小節・レーンに分けて振り返る */
export function PlayAnalysisView({ result, run, side }: { result: PlayResultPayload; run: RunBundle | null; side: PlaySide }) {
  const { analysis, snapshot, summary, chartDurationMs } = result;
  const outcomes = useMemo(() => (run ? gaugeOutcomes(run) : []), [run]);
  const [gaugeType, setGaugeType] = useState(snapshot.gaugeType);
  // 途中でゲージを変えたプレイもあるので、遊んだゲージは記録のまま見せる
  const other = gaugeType === snapshot.gaugeType ? undefined : outcomes.find((o) => o.gaugeType === gaugeType);
  const gaugeHistory = other?.history ?? result.gaugeHistory;
  const [finalGauge, deadAtMs] = other ? [other.gauge, other.deadAtMs] : [snapshot.gauge, snapshot.gaugeDeadAtMs];
  const [at, setAt] = useState<number | null>(null);
  const measure = at === null ? null : analysis.measures.findLast((m) => m.startMs <= at) ?? analysis.measures[0];
  const gauge = at === null ? finalGauge : (gaugeHistory.findLast((g) => g.timeMs <= at)?.gauge ?? finalGauge);
  const facts: [string, string | number][] = [
    ['CLEAR TYPE', summary.clearLamp],
    ['DJ LEVEL', snapshot.djLevel],
    ['SCORE', `${snapshot.exScore}（${snapshot.counts.PGREAT}/${snapshot.counts.GREAT}）`],
    ['MISS COUNT', analysis.missCount],
    ['COMBO BREAK', analysis.comboBreak],
  ];
  return (
    <div className="analysis-view">
      <dl className="analysis-facts">
        {facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        <div>
          <dt>PLAYER01 LANE</dt>
          <dd>{result.laneOrder ? result.laneOrder.map((l) => l || '−').join('') : 'ノーツごとに変化'}<small>{result.placementLabel}</small></dd>
        </div>
      </dl>

      <section className="result-card">
        <h3 className="panel-title">判定の内訳（FAST ／ SLOW）</h3>
        <JudgeSplitTable splits={analysis.splits} total={analysis.total} />
      </section>

      <section className="result-card">
        <h3 className="panel-title">グルーヴゲージの推移</h3>
        {outcomes.length > 0 && (
          <div className="inline-row" role="group" aria-label="ゲージの種類">
            {outcomes.map((o) => (
              <button key={o.gaugeType} className={`pill ${o.gaugeType === gaugeType ? 'active' : ''}`} aria-pressed={o.gaugeType === gaugeType} onClick={() => setGaugeType(o.gaugeType)}>
                {GAUGE_LABELS[o.gaugeType]}{o.gaugeType === snapshot.gaugeType ? '（今回）' : ` なら ${o.lamp}`}
              </button>
            ))}
          </div>
        )}
        <ScrubChart
          label="ゲージの推移"
          valueText={measure ? `${measure.measure}小節 ${gauge.toFixed(1)}%` : `終了時 ${gauge.toFixed(1)}%`}
          lines={[{ id: 'gauge', label: 'ゲージ', color: CHART_COLORS.mine, points: gaugeHistory.map((g) => ({ x: g.timeMs, y: g.gauge })) }]}
          guides={gaugeType === 'normal' ? [{ y: 80, label: 'クリア 80%' }] : []}
          marks={deadAtMs === null ? [] : [{ x: deadAtMs, label: 'ゲージ 0' }]}
          xMax={chartDurationMs}
          yMax={100}
          at={at}
          onScrub={setAt}
          step={chartDurationMs / Math.max(1, analysis.measures.length)}
          readout={
            <>
              <strong>{gauge.toFixed(1)}%</strong>
              {measure ? (
                <>
                  <span>{measure.measure}小節（{((at ?? 0) / 1000).toFixed(1)}秒）</span>
                  <span>達成度 {measure.rate === null ? '−' : `${(measure.rate * 100).toFixed(1)}%`} ／ ミス {measure.misses}</span>
                </>
              ) : <span className="panel-sub">終了時。グラフをなぞると、その時点の値が出ます</span>}
            </>
          }
        />
        <MeasureBars result={result} current={measure?.measure ?? null} onPick={(startMs) => setAt(startMs)} />
      </section>

      <section className="result-card">
        <h3 className="panel-title">レーン別の評価</h3>
        <LaneGrades lanes={analysis.lanes} side={side} />
      </section>

      <section className="result-card">
        <h3 className="panel-title">スコアの伸び方</h3>
        <ScoreGraph result={result} />
      </section>
    </div>
  );
}

function JudgeSplitTable({ splits, total }: { splits: readonly JudgeSplit[]; total: number }) {
  const max = Math.max(1, ...splits.flatMap((s) => [s.fast, s.slow]));
  const sum = (key: 'fast' | 'slow' | 'none'): number => splits.reduce((n, s) => n + s[key], 0);
  return (
    <table className="split-table">
      <thead>
        <tr><th className="split-fast">FAST</th><th /><th>判定</th><th /><th className="split-slow">SLOW</th><th>見逃し・空POOR・0ms</th><th>計</th></tr>
      </thead>
      <tbody>
        {[...splits].reverse().map((s) => (
          <tr key={s.judge}>
            <td className="num">{s.fast}<small>{pct(s.fast, total)}</small></td>
            <td className="split-cell fast"><i style={{ width: `${(s.fast / max) * 100}%`, background: CHART_COLORS.fast }} /></td>
            <th scope="row">{JUDGE_NAMES[s.judge]}</th>
            <td className="split-cell"><i style={{ width: `${(s.slow / max) * 100}%`, background: CHART_COLORS.slow }} /></td>
            <td className="num">{s.slow}<small>{pct(s.slow, total)}</small></td>
            <td className="num">{s.none}<small>{pct(s.none, total)}</small></td>
            <td className="num">{s.fast + s.slow + s.none}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <td className="num">{sum('fast')}<small>{pct(sum('fast'), total)}</small></td><td /><th scope="row">合計</th><td />
          <td className="num">{sum('slow')}<small>{pct(sum('slow'), total)}</small></td>
          <td className="num">{sum('none')}<small>{pct(sum('none'), total)}</small></td>
          <td className="num">{total}</td>
        </tr>
      </tfoot>
    </table>
  );
}

/** 枠の高さが小節の密度、塗りが取れた割合 */
function MeasureBars({ result, current, onPick }: { result: PlayResultPayload; current: number | null; onPick: (startMs: number) => void }) {
  const { measures } = result.analysis;
  const max = Math.max(1, ...measures.map((m) => m.judged));
  return (
    <>
      <h4 className="analysis-sub">小節ごとの達成度<span className="panel-sub">枠の高さ＝ノーツの多さ ／ 塗り＝取れた割合 ／ 下の印＝ミスのあった小節</span></h4>
      <div className="measure-bars">
        {measures.map((m) => (
          <div
            key={m.measure}
            className={m.measure === current ? 'current' : undefined}
            title={`${m.measure}小節: ${m.rate === null ? 'ノーツなし' : `達成度 ${(m.rate * 100).toFixed(1)}%`} ／ 判定 ${m.judged} ／ ミス ${m.misses}`}
            onPointerEnter={() => onPick(m.startMs)}
            onPointerDown={() => onPick(m.startMs)}
          >
            <span style={{ height: `${(m.judged / max) * 100}%` }}><i style={{ height: `${(m.rate ?? 0) * 100}%` }} /></span>
            <b className={m.misses > 0 ? 'miss' : undefined} />
          </div>
        ))}
      </div>
    </>
  );
}

function LaneGrades({ lanes, side }: { lanes: readonly LaneScore[]; side: PlaySide }) {
  const keys = lanes.slice(1);
  const order = side === '2P' ? [...keys, lanes[0]] : [lanes[0], ...keys];
  return (
    <div className="lane-grades">
      {order.map((l) => (
        <div key={l.lane} className={l.lane === 0 ? 'scratch' : l.lane % 2 === 1 ? 'white' : 'black'}>
          <span>{l.lane === 0 ? '皿' : l.lane}</span>
          <strong>{l.grade ?? '−'}</strong>
          <span>{l.rate === null ? 'ノーツなし' : `${(l.rate * 100).toFixed(1)}%`}</span>
          <small>ミス {l.misses}</small>
          <small>平均 {ms(l.meanMs)}</small>
          <small>F{l.fast} ／ S{l.slow}</small>
        </div>
      ))}
    </div>
  );
}
