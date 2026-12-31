import { useMemo, useState } from 'react';
import { gaugeOutcomes } from '../engine/gaugeOutcomes';
import { scoreGap } from '../engine/playAnalysis';
import type { JudgeSplit, LaneScore } from '../engine/playAnalysis';
import type { RunBundle } from '../engine/runTypes';
import type { ClearLamp, PlayResultPayload, PlaySide } from '../engine/types';
import { CHART_COLORS, GRADE_COLORS } from './chartColors';
import { GAUGE_LABELS } from './ruleLabels';
import { ScoreGraph } from './ScoreGraph';
import { GAUGE_BORDER } from '../engine/gaugeShift';
import { ScrubChart } from './ScrubChart';

const pct = (n: number, total: number): string => (total === 0 ? '−' : `${((n / total) * 100).toFixed(0)}%`);
const ms = (v: number | null): string => (v === null ? '−' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}ms`);

/** 1プレイを、時間・小節・レーンに分けて振り返る。左に数字、右に時間とレーンの図を置く */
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
  const border = GAUGE_BORDER[gaugeType];
  const { best } = result;
  return (
    <div className="analysis-view">
      <div className="analysis-column">
        <section className="result-card">
          <h3 className="panel-title">スコア情報</h3>
          <dl className="score-facts">
            <dt>CLEAR TYPE</dt>
            <dd>{summary.clearLamp}{best && lampRank(summary.clearLamp) > lampRank(best.clearLamp) && <Updated />}</dd>
            <dt>SCORE</dt>
            <dd>
              <strong>{snapshot.exScore}</strong> <strong className="grade">{snapshot.djLevel}</strong>
              {best && snapshot.exScore > best.exScore && <Updated />}
              <small>スコアレート {(snapshot.scoreRate * 100).toFixed(1)}%　{scoreGap(snapshot.exScore, snapshot.maxPossibleEx)}</small>
            </dd>
            <dt>MISS COUNT</dt>
            <dd>{analysis.missCount}{best && analysis.missCount < best.missCount && <Updated />}</dd>
          </dl>
        </section>

        <section className="result-card">
          <h3 className="panel-title">判定詳細</h3>
          <JudgeRows splits={analysis.splits} total={analysis.total} emptyPoor={snapshot.counts.emptyPoor} />
          <p className="combo-break"><span>COMBO BREAK</span><strong>{analysis.comboBreak}</strong></p>
        </section>

        <section className="result-card">
          <h3 className="panel-title">レーンの並び<span className="panel-sub">{result.placementLabel}</span></h3>
          <LanePattern order={result.laneOrder} side={side} />
        </section>
      </div>

      <div className="analysis-column">
        <section className="result-card">
          <h3 className="panel-title">グルーヴゲージの推移<span className="panel-sub">なぞると、その時点の値が出ます</span></h3>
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
            area={border !== undefined ? { from: border, below: CHART_COLORS.gauge, above: CHART_COLORS.gaugeClear } : { from: 100, below: CHART_COLORS.gaugeClear, above: CHART_COLORS.gaugeClear }}
            guides={border !== undefined ? [{ y: border, label: `クリア ${border}%` }] : []}
            marks={deadAtMs === null ? [] : [{ x: deadAtMs, label: 'ゲージ 0' }]}
            xMax={chartDurationMs}
            yMax={100}
            at={at}
            onScrub={setAt}
            step={chartDurationMs / Math.max(1, analysis.measures.length)}
            bubble={`${gauge.toFixed(0)}%`}
            readout={
              <>
                <strong>{gauge.toFixed(1)}%</strong>
                {measure ? (
                  <>
                    <span>{measure.measure}小節（{((at ?? 0) / 1000).toFixed(1)}秒）</span>
                    <span>達成度 {measure.rate === null ? '−' : `${(measure.rate * 100).toFixed(1)}%`} ／ ミス {measure.misses}</span>
                  </>
                ) : <span className="panel-sub">終了時</span>}
              </>
            }
          />
          <MeasureBars result={result} current={measure?.measure ?? null} onPick={setAt} />
        </section>

        <section className="result-card">
          <LaneGrades lanes={analysis.lanes} side={side} />
        </section>
      </div>

      <section className="result-card analysis-wide">
        <h3 className="panel-title">スコアの伸び方</h3>
        <ScoreGraph result={result} />
      </section>
    </div>
  );
}

const LAMPS: readonly ClearLamp[] = ['PRACTICE', 'FAILED', 'ASSIST CLEAR', 'EASY CLEAR', 'CLEAR', 'HARD CLEAR', 'EX-HARD CLEAR', 'FULL COMBO'];
const lampRank = (l: ClearLamp): number => LAMPS.indexOf(l);

const Updated = () => <span className="updated">自己ベスト更新</span>;

/** 早い側から遅い側へ1列に並べ、偏りを上下の形で見せる */
function JudgeRows({ splits, total, emptyPoor }: { splits: readonly JudgeSplit[]; total: number; emptyPoor: number }) {
  const of = (judge: JudgeSplit['judge']): JudgeSplit => splits.find((s) => s.judge === judge)!;
  const pg = of('PGREAT');
  const poor = of('POOR');
  const middle = (['BAD', 'GOOD', 'GREAT'] as const).map(of);
  const rows: { side: 'FAST' | 'SLOW' | ''; name: string; n: number; color: string; note?: string }[] = [
    { side: '', name: '空POOR', n: emptyPoor, color: CHART_COLORS.muted },
    ...middle.map((s) => ({ side: 'FAST' as const, name: s.judge, n: s.fast, color: CHART_COLORS.fast })),
    {
      side: '', name: 'PERFECT GREAT', n: pg.fast + pg.slow + pg.none, color: CHART_COLORS.perfect,
      note: `早い ${pg.fast} ／ 遅い ${pg.slow}`,
    },
    ...middle.toReversed().map((s) => ({ side: 'SLOW' as const, name: s.judge, n: s.slow + s.none, color: CHART_COLORS.slow })),
    { side: '', name: '見逃しPOOR', n: poor.fast + poor.slow + poor.none - emptyPoor, color: CHART_COLORS.muted },
  ];
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <table className="judge-rows">
      <tbody>
        {rows.map((r) => (
          <tr key={`${r.side}${r.name}`}>
            <th scope="row">
              {r.side && <span className={r.side === 'FAST' ? 'fs-fast' : 'fs-slow'}>{r.side}</span>}
              <span>{r.name}</span>
            </th>
            <td className="num">{r.n}</td>
            <td className="num sub">({pct(r.n, total)})</td>
            <td className="bar"><i style={{ width: `${(r.n / max) * 100}%`, background: r.color }} />{r.note && <small>{r.note}</small>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** 左の鍵盤から順に、元の譜面の何番が来たか。色は元の鍵盤の白黒 */
function LanePattern({ order, side }: { order: readonly number[] | null; side: PlaySide }) {
  if (!order) return <p className="panel-sub">ノーツごとに変わる配置なので、決まった並びはありません</p>;
  return (
    <div className="lane-pattern">
      <div aria-label={`左から ${order.join(' ')}`}>
        {order.map((l, i) => <span key={i} className={l === 0 ? 'none' : l % 2 === 1 ? 'white' : 'black'}>{l || '−'}</span>)}
      </div>
      <small>{side} の 1〜7鍵</small>
    </div>
  );
}

const GRADES = ['AAA', 'AA', 'A', 'B', 'C', 'D', 'E', 'F'] as const;
/** 段の境目。F だけ幅が2つ分ある */
const GRADE_FROM = [8, 7, 6, 5, 4, 3, 2, 0].map((n) => (n / 9) * 100);
/** 棒の色を、高さの段ごとに区切る */
const BANDS = `linear-gradient(to top, ${GRADES.map((g, i) => [GRADE_COLORS[g], GRADE_FROM[i], i === 0 ? 100 : GRADE_FROM[i - 1]] as const).toReversed().map(([c, from, to]) => `${c} ${from}% ${to}%`).join(', ')})`;

function MeasureBars({ result, current, onPick }: { result: PlayResultPayload; current: number | null; onPick: (startMs: number) => void }) {
  const { measures } = result.analysis;
  return (
    <>
      <h4 className="analysis-sub">小節ごとの達成度<span className="panel-sub">高さ＝その小節のスコアレート ／ 下の印＝ミスのあった小節</span></h4>
      <div className="measure-chart">
        <div className="measure-axis" aria-hidden="true">
          {GRADES.map((g, i) => <span key={g} style={{ bottom: `${GRADE_FROM[i]}%` }}>{g}</span>)}
        </div>
        <div className="measure-plot">
          {measures.map((m) => (
            <div
              key={m.measure}
              className={m.measure === current ? 'current' : undefined}
              title={`${m.measure}小節: ${m.rate === null ? 'ノーツなし' : `達成度 ${(m.rate * 100).toFixed(1)}%`} ／ 判定 ${m.judged} ／ ミス ${m.misses}`}
              onPointerEnter={() => onPick(m.startMs)}
              onPointerDown={() => onPick(m.startMs)}
            >
              <span><i style={{ backgroundImage: BANDS, clipPath: `inset(${100 - (m.rate ?? 0) * 100}% 0 0 0)` }} /></span>
              <b className={m.misses > 0 ? 'miss' : undefined} />
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

/** コントローラーの形に並べ、選んだレーンの詳しい数字を下に出す */
function LaneGrades({ lanes, side }: { lanes: readonly LaneScore[]; side: PlaySide }) {
  const [lane, setLane] = useState(0);
  const picked = lanes[lane];
  const button = (l: LaneScore, className: string) => (
    <button
      key={l.lane}
      className={`${className} ${l.lane === lane ? 'active' : ''}`}
      aria-pressed={l.lane === lane}
      aria-label={`${l.lane === 0 ? '皿' : `${l.lane}鍵`} ${l.grade ?? 'ノーツなし'}`}
      onPointerEnter={() => setLane(l.lane)}
      onClick={() => setLane(l.lane)}
    >
      <strong>{l.grade ?? '−'}</strong>
      <small>{l.rate === null ? '' : `${(l.rate * 100).toFixed(0)}%`}</small>
    </button>
  );
  return (
    <>
      <h3 className="panel-title">レーン別評価</h3>
      <div className={`lane-deck ${side === '2P' ? 'right' : ''}`}>
        {button(lanes[0], 'deck-scratch')}
        <div className="deck-keys">
          <div>{[2, 4, 6].map((l) => button(lanes[l], 'deck-black'))}</div>
          <div>{[1, 3, 5, 7].map((l) => button(lanes[l], 'deck-white'))}</div>
        </div>
      </div>
      <p className="lane-detail">
        <strong>{lane === 0 ? '皿' : `${lane}鍵`}</strong>
        {picked.rate === null ? 'ノーツなし' : `達成度 ${(picked.rate * 100).toFixed(1)}% ／ ミス ${picked.misses} ／ 平均 ${ms(picked.meanMs)} ／ FAST ${picked.fast} ／ SLOW ${picked.slow}`}
      </p>
    </>
  );
}
