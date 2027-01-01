import { useState } from 'react';
import { APP_NAME } from '../engine/identity';
import { GAUGE_BORDER, GAUGE_LABELS } from '../engine/gaugeShift';
import { saveResultImage } from '../engine/resultImage';
import type { RunBundle } from '../engine/runTypes';
import type { PlayResultPayload, PlaySide } from '../engine/types';
import { PlayAnalysisView } from './PlayAnalysisView';
import { ScoreGraph } from './ScoreGraph';

export type ResultTab = 'result' | 'analysis';

interface ResultViewProps {
  result: PlayResultPayload;
  /** このプレイの打鍵。残っていなければ null */
  run: RunBundle | null;
  dailyPlaySec: number;
  dailyPressCount: number;
  continuousPlaySec: number;
  breakReminderMinutes: number;
  side: PlaySide;
  /** 保存した記録を開いているとき。プレイを続ける操作は出さない */
  playedAt?: string;
  startTab?: ResultTab;
  onTab?: (tab: ResultTab) => void;
  /** 保存した記録を開いているとき、前後のプレイへ移る。なければ null */
  onPrevious?: (() => void) | null;
  onNext?: (() => void) | null;
  onOpenAnalytics: () => void;
  /** 同じ配置で、すぐにもう一度始める */
  onRetrySame: () => void;
  /** 配置だけ引き直して、すぐに始める。引き直すものがない配置では null */
  onRetryShuffled: (() => void) | null;
  onNextNewSeed: () => void;
  /** 打鍵が残っていなければ null */
  onReplay: (() => void) | null;
  onResetBreakTimer: () => void;
  onClose: () => void;
  /** 遊んだ直後だけ。難しさや譜面を選ぶ画面へ戻る */
  onChooseAgain?: () => void;
  chooseLabel?: string;
  /** 段位の途中。やり直しはできず、次の曲か、コースの結果へ進む */
  course?: { name: string; stage: number; stages: number } | null;
}

const LANE_LABELS = ['皿', '1鍵', '2鍵', '3鍵', '4鍵', '5鍵', '6鍵', '7鍵'];

function formatDuration(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}分${String(s).padStart(2, '0')}秒`;
}

/** ゲージの％を、推移の図の縦の位置にする */
const gaugeY = (gauge: number): number => 96 - gauge * 0.9;

function lampClass(lamp: PlayResultPayload['summary']['clearLamp']): string {
  if (lamp === 'FULL COMBO') return 'lamp-fc';
  if (lamp === 'EX-HARD CLEAR') return 'lamp-exh';
  if (lamp === 'HARD CLEAR') return 'lamp-hard';
  if (lamp === 'CLEAR') return 'lamp-clear';
  if (lamp === 'EASY CLEAR') return 'lamp-easy';
  if (lamp === 'ASSIST CLEAR') return 'lamp-assist';
  if (lamp === 'FAILED') return 'lamp-fail';
  return 'lamp-practice';
}

export function ResultView({
  result,
  run,
  dailyPlaySec,
  dailyPressCount,
  continuousPlaySec,
  breakReminderMinutes,
  side,
  playedAt,
  startTab = 'result',
  onTab,
  onPrevious,
  onNext,
  onOpenAnalytics,
  onRetrySame,
  onRetryShuffled,
  onNextNewSeed,
  onReplay,
  onResetBreakTimer,
  onClose,
  onChooseAgain,
  course,
  chooseLabel,
}: ResultViewProps) {
  /** 遊んだ直後は、重ねた窓ではなく1つの画面として出す */
  const page = onChooseAgain !== undefined;
  const { snapshot, summary, gaugeHistory } = result;
  const [tab, setTabState] = useState(startTab);
  const setTab = (next: ResultTab) => {
    setTabState(next);
    onTab?.(next);
  };
  const [imageError, setImageError] = useState<string | null>(null);
  const saveImage = (): void => {
    setImageError(null);
    saveResultImage(result, { appName: APP_NAME, date: playedAt ? new Date(playedAt) : new Date(), side }).catch((e: unknown) =>
      setImageError(e instanceof Error ? e.message : '画像を作れませんでした。')
    );
  };
  const maxBinCount = Math.max(1, ...summary.histogram.map((b) => b.count));

  // 仮想ゲージ推移 SVG の折れ線ポイント計算
  const maxTimeMs = Math.max(
    1,
    result.chartDurationMs,
    gaugeHistory.length > 0 ? gaugeHistory[gaugeHistory.length - 1].timeMs : 1
  );
  const gaugePoints =
    gaugeHistory.length > 1
      ? gaugeHistory
          .map((pt) => {
            const x = Math.min(100, Math.max(0, (pt.timeMs / maxTimeMs) * 100));
            const y = gaugeY(Math.min(100, Math.max(0, pt.gauge)));
            return `${x.toFixed(2)},${y.toFixed(2)}`;
          })
          .join(' ')
      : '0,76 100,76';

  const deadX =
    snapshot.gaugeDeadAtMs !== null
      ? Math.min(100, Math.max(0, (snapshot.gaugeDeadAtMs / maxTimeMs) * 100))
      : null;

  const border = GAUGE_BORDER[snapshot.gaugeType];
  const gaugeStroke =
    snapshot.gaugeType === 'ex-hard'
      ? '#facc15'
      : snapshot.gaugeType === 'hard'
        ? '#f97316'
        : '#38bdf8';

  const breakDue =
    breakReminderMinutes > 0 && continuousPlaySec >= breakReminderMinutes * 60;

  return (
    <div className={page ? 'modal-backdrop result-page' : 'modal-backdrop'} onClick={page ? undefined : onClose}>
      <div
        className="modal-card"
        style={{ width: tab === 'analysis' ? 'min(1180px, 100%)' : 'min(960px, 100%)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* ヘッダー */}
        <div className="modal-header">
          <div>
            <div className="inline-row">
              <span className={`result-lamp ${lampClass(summary.clearLamp)}`}>
                {summary.clearLamp}
              </span>
              <h2 className="panel-title" style={{ fontSize: 17 }}>
                {result.levelLabel} ({result.tableTag}) ／ {result.traitLabel}
              </h2>
            </div>
            <div className="panel-sub" style={{ marginTop: 4 }}>
              BPM {result.bpm} × {result.playbackRate.toFixed(2)}x ／ 配置:{' '}
              {result.placementLabel}
              {result.laneOrder && result.placementLabel !== '正規' ? `（${result.laneOrder.map((l) => l || '−').join('')}）` : ''} {result.source ? '' : ` ／ Seed ${result.seed}`} ／{' '}
              {result.outcome === 'full'
                ? '完走リザルト'
                : result.outcome === 'partial'
                  ? '途中から開始したリザルト（分析の対象外）'
                  : result.stopped
                    ? '途中で終わったリザルト（自己ベストと分析には入らない）'
                    : '途中・手動確認リザルト'}
            </div>
          </div>
          {page ? (
            <div className="inline-row">
              {course ? (
                <>
                  <strong>{course.name}　{course.stage} / {course.stages} 曲目</strong>
                  <button className="btn btn-sm btn-primary" onClick={onClose}>{course.stage < course.stages && !snapshot.gaugeDead && !result.stopped ? '次の曲へ' : 'コースの結果へ'}（どの鍵盤でも / Enter）</button>
                </>
              ) : result.source && chooseLabel?.startsWith('選曲') ? (
                <button className="btn btn-sm btn-primary" onClick={onClose}>{chooseLabel}（どの鍵盤でも / Enter）</button>
              ) : (
                <>
                  <button className="btn btn-sm" onClick={onChooseAgain}>{chooseLabel}（黒鍵 / Esc）</button>
                  <button className="btn btn-sm btn-primary" onClick={onClose}>始める前の画面へ（白鍵 / Enter）</button>
                </>
              )}
            </div>
          ) : (
            <button className="btn btn-sm" onClick={onClose}>
              閉じる
            </button>
          )}
        </div>

        <div className="result-tools">
          <div className="inline-row" role="tablist" aria-label="リザルトの表示">
            <button role="tab" aria-selected={tab === 'result'} className={`pill ${tab === 'result' ? 'active' : ''}`} onClick={() => setTab('result')}>リザルト</button>
            <button role="tab" aria-selected={tab === 'analysis'} className={`pill ${tab === 'analysis' ? 'active' : ''}`} onClick={() => setTab('analysis')}>プレーアナライズ</button>
          </div>
          <div className="inline-row">
            {playedAt && (
              <>
                <button className="btn btn-sm" disabled={!onPrevious} onClick={onPrevious ?? undefined}>← 前のプレイ</button>
                <button className="btn btn-sm" disabled={!onNext} onClick={onNext ?? undefined}>次のプレイ →</button>
              </>
            )}
            {onReplay && <button className="btn btn-sm" onClick={onReplay}>リプレイを見る</button>}
            <button className="btn btn-sm" onClick={saveImage}>画像で保存</button>
          </div>
        </div>
        {imageError && <p className="error-text" role="alert">{imageError}</p>}

        {/* 任意の休憩リマインド */}
        {!playedAt && breakDue && (
          <div className="break-banner">
            <span>
              連続プレイ時間が {formatDuration(continuousPlaySec)} に達しました（目安{' '}
              {breakReminderMinutes}分）。集中維持のため、ひと息入れるのもおすすめです。
            </span>
            <button className="btn btn-sm" onClick={onResetBreakTimer}>
              タイマーをリセット
            </button>
          </div>
        )}

        {tab === 'analysis' ? <PlayAnalysisView result={result} run={run} side={side} /> : <>
        {/* 上段：スコア・判定内訳 ＋ 仮想ゲージ推移グラフ */}
        <div className="result-top-grid">
          <div className="result-card">
            <div className="result-score-hero">
              <div>
                <div className="hud-label">DJ LEVEL / RATE</div>
                <div className="result-dj">{snapshot.djLevel}</div>
              </div>
              <div>
                <div className="hud-label">EX SCORE</div>
                <div className="result-ex">
                  {snapshot.exScore}
                  <span className="result-ex-sub"> / {snapshot.maxPossibleEx}</span>
                </div>
                <div className="bind-desc">
                  スコア率 {(snapshot.scoreRate * 100).toFixed(2)}% ／ MAX COMBO{' '}
                  {snapshot.maxCombo}
                </div>
              </div>
            </div>

            <div className="result-judge-grid">
              <div className="rj-item">
                <span style={{ color: '#e3eceb' }}>PGREAT</span>
                <strong>{snapshot.counts.PGREAT}</strong>
              </div>
              <div className="rj-item">
                <span style={{ color: '#e0bd5a' }}>GREAT</span>
                <strong>{snapshot.counts.GREAT}</strong>
              </div>
              <div className="rj-item">
                <span style={{ color: '#d8a04c' }}>GOOD</span>
                <strong>{snapshot.counts.GOOD}</strong>
              </div>
              <div className="rj-item">
                <span style={{ color: '#cf8346' }}>BAD</span>
                <strong>{snapshot.counts.BAD}</strong>
              </div>
              <div className="rj-item">
                <span style={{ color: '#c46a4a' }}>POOR (内 空POOR)</span>
                <strong>
                  {snapshot.counts.POOR} ({snapshot.counts.emptyPoor})
                </strong>
              </div>
              <div className="rj-item">
                <span>
                  <span className="fs-fast">FAST</span> / <span className="fs-slow">SLOW</span>
                </span>
                <strong>
                  <span className="fs-fast">{snapshot.fastCount}</span> /{' '}
                  <span className="fs-slow">{snapshot.slowCount}</span>
                </strong>
              </div>
            </div>
          </div>

          <div className="result-card">
            <div className="panel-header" style={{ marginBottom: 6 }}>
              <span className="panel-title" style={{ fontSize: 13 }}>
                仮想ゲージ推移（{GAUGE_LABELS[snapshot.gaugeType]}：{snapshot.gauge.toFixed(0)}%）
              </span>
              <span className="panel-sub">
                {snapshot.gaugeDead && snapshot.gaugeDeadAtMs !== null
                  ? `仮想DEAD @ ${(snapshot.gaugeDeadAtMs / 1000).toFixed(1)}秒`
                  : border !== undefined
                    ? `クリアライン ${border}%`
                    : '0になると FAILED'}
              </span>
            </div>
            <div className="result-svg-box">
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="result-svg">
                <line
                  x1="0"
                  y1={gaugeY(border ?? 80)}
                  x2="100"
                  y2={gaugeY(border ?? 80)}
                  stroke={
                    border !== undefined
                      ? 'rgba(239,68,68,0.65)'
                      : 'rgba(148,163,184,0.22)'
                  }
                  strokeDasharray="2 2"
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                />
                <polyline
                  fill="none"
                  stroke={gaugeStroke}
                  strokeWidth="2.2"
                  vectorEffect="non-scaling-stroke"
                  points={gaugePoints}
                />
                {deadX !== null && (
                  <line
                    x1={deadX}
                    y1="4"
                    x2={deadX}
                    y2="96"
                    stroke="#ef4444"
                    strokeWidth="1.5"
                    strokeDasharray="3 2"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
              </svg>
            </div>
            <div className="info-hint" style={{ marginTop: 6 }}>
              同期度サマリー（有効打鍵 {summary.validTimingSamples}件）：平均{' '}
              <strong>
                {summary.meanMs !== null
                  ? `${summary.meanMs >= 0 ? '+' : ''}${summary.meanMs}ms`
                  : '-'}
              </strong>{' '}
              ／ 中央値{' '}
              <strong>
                {summary.medianMs !== null
                  ? `${summary.medianMs >= 0 ? '+' : ''}${summary.medianMs}ms`
                  : '-'}
              </strong>{' '}
              ／ ばらつき(SD){' '}
              <strong>{summary.sdMs !== null ? `±${summary.sdMs}ms` : '-'}</strong>
            </div>
            {result.isLowRefreshWarning && (
              <div className="status-wait" style={{ fontSize: 11, marginTop: 4 }}>
                ※ 測定時モニター更新 約{result.estimatedHz}Hz（パッド入力は約
                {(1000 / Math.max(1, result.estimatedHz)).toFixed(1)}ms単位の量子化を含みます）
              </div>
            )}
          </div>
        </div>

        <div className="result-card">
          <h3 className="panel-title" style={{ fontSize: 13 }}>スコアグラフ</h3>
          <ScoreGraph result={result} />
        </div>

        {/* 中段：FAST / SLOW 偏差ヒストグラム */}
        <div className="result-card">
          <div className="panel-header" style={{ marginBottom: 6 }}>
            <span className="panel-title" style={{ fontSize: 13 }}>
              打鍵タイミング偏差ヒストグラム（−150ms FAST ← 0ms → SLOW ＋150ms）
            </span>
            <span className="panel-sub">中央2本（±15ms）＝PGREAT帯</span>
          </div>
          <div className="timing-hist">
            {summary.histogram.map((bin, idx) => {
              const pct = (bin.count / maxBinCount) * 100;
              const cls = bin.isPgreatZone
                ? 'bin-pg'
                : bin.toMs <= 0
                  ? 'bin-fast'
                  : 'bin-slow';
              return (
                <div
                  key={idx}
                  className="timing-bin-col"
                  title={`${bin.fromMs}ms 〜 ${bin.toMs}ms: ${bin.count}件`}
                >
                  <div className={`timing-bin-bar ${cls}`} style={{ height: `${pct}%` }} />
                </div>
              );
            })}
          </div>
          <div className="timing-axis">
            <span>−150ms (FAST)</span>
            <span>−75ms</span>
            <span style={{ color: '#e3eceb', fontWeight: 700 }}>0ms (JUST)</span>
            <span>＋75ms</span>
            <span>＋150ms (SLOW)</span>
          </div>
        </div>

        {/* 下段：レーン別同期度 ＆ 同時押し脱落鍵分析 */}
        <div className="result-card">
          <div className="panel-header" style={{ marginBottom: 6 }}>
            <span className="panel-title" style={{ fontSize: 13 }}>
              レーン別同期度 ＆ 同時押し脱落鍵分析
            </span>
            <span className="panel-sub">
              同時押し評価 {summary.evaluatedChordGroups}回中 部分脱落{' '}
              <strong>{summary.partialChordDropGroups}回</strong>
              {summary.weakestLane !== null
                ? ` ／ 要強化レーン: ${LANE_LABELS[summary.weakestLane]}`
                : ''}
            </span>
          </div>
          <div className="lane-table-wrap">
            <table className="lane-table">
              <thead>
                <tr>
                  <th>レーン</th>
                  <th>ノーツ数</th>
                  <th>抜け(BAD/見逃し)</th>
                  <th>抜け率</th>
                  <th>空POOR</th>
                  <th>同時押し脱落</th>
                  <th>平均ズレ</th>
                  <th>ばらつき(SD)</th>
                </tr>
              </thead>
              <tbody>
                {summary.laneStats.map((st) => {
                  const isWeak = summary.weakestLane === st.lane;
                  return (
                    <tr key={st.lane} className={isWeak ? 'weak-lane-row' : ''}>
                      <td>
                        <strong>{LANE_LABELS[st.lane]}</strong>
                        {isWeak && <span className="weak-tag">弱点</span>}
                      </td>
                      <td>{st.totalNotes}</td>
                      <td>{st.missCount}</td>
                      <td>{(st.missRate * 100).toFixed(1)}%</td>
                      <td>{st.emptyPoorCount}</td>
                      <td style={{ color: st.chordDropCount > 0 ? '#fbbf24' : undefined }}>
                        {st.chordDropCount}
                      </td>
                      <td>
                        {st.meanMs !== null
                          ? `${st.meanMs >= 0 ? '+' : ''}${st.meanMs.toFixed(1)}ms`
                          : '-'}
                      </td>
                      <td>{st.sdMs !== null ? `±${st.sdMs.toFixed(1)}ms` : '-'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        </>}

        {/* フッター：本日の練習量 ＋ 次アクション */}
        <div className="modal-footer">
          <span className="panel-sub" hidden={playedAt !== undefined}>
            本日の練習量：実プレイ <strong>{formatDuration(dailyPlaySec)}</strong> ／ 累積打鍵{' '}
            <strong>{dailyPressCount.toLocaleString()} 打</strong>（連続{' '}
            {formatDuration(continuousPlaySec)}）
          </span>
          <div className="inline-row">
            {!playedAt && !course && (
              <>
                <button className="btn btn-sm" onClick={onOpenAnalytics}>
                  系統別分析を見る
                </button>
                {!result.source && (
                  <button className="btn btn-sm" onClick={onNextNewSeed}>
                    別Seedで新譜面へ
                  </button>
                )}
                <button
                  className="btn btn-sm"
                  disabled={!onRetryShuffled}
                  title={onRetryShuffled ? undefined : 'RANDOM など、引き直せる配置を選んでいるときに使えます'}
                  onClick={onRetryShuffled ?? undefined}
                >
                  違う配置でもう一度（5鍵 長押し）
                </button>
                <button className="btn btn-primary btn-sm" onClick={onRetrySame}>
                  同じ配置でもう一度（7鍵 長押し）
                </button>
              </>
            )}
            <button className="btn btn-sm" onClick={onClose}>
              閉じる
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
