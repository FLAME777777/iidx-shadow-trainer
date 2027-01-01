import { useState } from 'react';
import { APP_NAME } from '../engine/identity';
import type { Guide } from '../app/keyGuide';
import { GAUGE_BORDER, GAUGE_LABELS } from '../engine/gaugeShift';
import { TARGET_RATES } from '../engine/playAnalysis';
import { saveResultImage } from '../engine/resultImage';
import type { RunBundle } from '../engine/runTypes';
import type { PlayResultPayload, PlaySide, ScoreTarget } from '../engine/types';
import { PlayAnalysisView } from './PlayAnalysisView';
import { PlayTiming } from './PlayTiming';
import { GameFrame } from './game/GameFrame';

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
  /** 目標のスコア。保存した記録では出さない */
  target?: ScoreTarget;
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
  target,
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
  const { snapshot, summary, gaugeHistory, best } = result;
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
  const maxTimeMs = Math.max(1, result.chartDurationMs, gaugeHistory.at(-1)?.timeMs ?? 1);
  const xOf = (ms: number) => Math.min(100, Math.max(0, (ms / maxTimeMs) * 100));
  const gaugePoints = gaugeHistory.length > 1
    ? gaugeHistory.map((p) => `${xOf(p.timeMs).toFixed(2)},${gaugeY(Math.min(100, Math.max(0, p.gauge))).toFixed(2)}`).join(' ')
    : '0,76 100,76';
  const deadX = snapshot.gaugeDeadAtMs === null ? null : xOf(snapshot.gaugeDeadAtMs);
  const border = GAUGE_BORDER[snapshot.gaugeType];
  const breakDue = !playedAt && breakReminderMinutes > 0 && continuousPlaySec >= breakReminderMinutes * 60;
  const { counts } = snapshot;
  const bp = counts.BAD + counts.POOR;
  const targetEx = target && Math.ceil(snapshot.maxPossibleEx * TARGET_RATES[target]);
  const title = result.source ? result.source.title : `${result.levelLabel}　${result.traitLabel}`;
  const ending = result.outcome === 'full' ? '' : result.outcome === 'partial' ? '途中から始めたプレイ（分析の対象外）' : result.stopped ? '途中で終わったプレイ（自己ベストと分析には入りません）' : '途中までのリザルト';

  const guide: readonly Guide[] = !page
    ? [{ keys: '皿', text: '選ぶ' }, { keys: '白鍵', text: '押す' }, { keys: '2鍵', text: '閉じる' }]
    : course
      ? [{ keys: '鍵盤', text: course.stage < course.stages && !snapshot.gaugeDead && !result.stopped ? '次の曲へ' : 'コースの結果へ' }]
      : [
          ...(result.source && chooseLabel?.startsWith('選曲') ? [{ keys: '鍵盤', text: chooseLabel }] : [{ keys: '白鍵', text: '始める前の画面へ' }, { keys: '黒鍵', text: chooseLabel ?? '戻る' }]),
          { keys: '5鍵 長押し', text: '違う配置でもう一度' }, { keys: '7鍵 長押し', text: '同じ配置でもう一度' }, { keys: '皿', text: '下のボタンを選ぶ' },
        ];
  const vs = (label: string, diff: number, good: boolean) => <div className={diff === 0 ? '' : good ? 'good' : 'bad'}><dt>{label}</dt><dd>{diff > 0 ? '+' : diff < 0 ? '−' : '±'}{Math.abs(diff)}</dd></div>;

  return (
    <div className="modal-backdrop result-page">
      <div className="modal-card" role="dialog" aria-label="リザルト">
        <GameFrame
          title={tab === 'analysis' ? 'PLAY ANALYSIS' : 'RESULT'}
          info={course ? `${course.name}　${course.stage} / ${course.stages} 曲目` : tab === 'analysis' ? title : ending}
          aside={playedAt ? new Date(playedAt).toLocaleString('ja-JP') : undefined}
          guide={guide}
          onBack={tab === 'analysis' ? () => setTab('result') : page ? undefined : onClose}
          className="result"
          tool={tab === 'analysis'}
        >
          {tab === 'analysis' ? <><PlayAnalysisView result={result} run={run} side={side} /><PlayTiming summary={summary} /></> : (
            <>
              <div className="result-main">
                <div className="result-song"><span className="level">{result.source ? result.levelLabel : `Lv.${result.levelLabel}`}</span><h2>{title}</h2><p>{result.source?.artist}</p></div>
                <div className={`result-lamp ${lampClass(summary.clearLamp)}`}>{summary.clearLamp}</div>
                <div className="result-score">
                  <strong className="result-dj">{snapshot.djLevel}</strong>
                  <div>
                    <small>EX SCORE</small>
                    <b className="result-ex">{snapshot.exScore}<i>/{snapshot.maxPossibleEx}</i></b>
                    <span>{(snapshot.scoreRate * 100).toFixed(2)}%</span>
                  </div>
                </div>
                <dl className="facts">
                  {best ? vs('自己ベスト', snapshot.exScore - best.exScore, snapshot.exScore > best.exScore) : <div><dt>自己ベスト</dt><dd>{result.outcome === 'full' ? '初めて' : '-'}</dd></div>}
                  {targetEx !== undefined && vs(`目標 ${target}`, snapshot.exScore - targetEx, snapshot.exScore >= targetEx)}
                  <div><dt>MAX COMBO</dt><dd>{snapshot.maxCombo}</dd></div>
                  <div className={best && bp < best.missCount ? 'good' : ''}><dt>BP</dt><dd>{bp}{best && <small>{bp === best.missCount ? '±0' : bp < best.missCount ? `−${best.missCount - bp}` : `+${bp - best.missCount}`}</small>}</dd></div>
                </dl>
              </div>
              <div className="result-detail">
                <table className="result-judge">
                  <tbody>
                    {(['PGREAT', 'GREAT', 'GOOD', 'BAD', 'POOR'] as const).map((k) => <tr key={k} className={k}><th>{k}</th><td>{counts[k]}</td></tr>)}
                    <tr className="fs-fast"><th>FAST</th><td>{snapshot.fastCount}</td></tr>
                    <tr className="fs-slow"><th>SLOW</th><td>{snapshot.slowCount}</td></tr>
                  </tbody>
                </table>
                <div className="result-gauge">
                  <p><b>{GAUGE_LABELS[snapshot.gaugeType]}</b><strong>{snapshot.gauge.toFixed(0)}%</strong></p>
                  <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="ゲージの推移">
                    {border !== undefined && <rect x="0" y={gaugeY(100)} width="100" height={gaugeY(border) - gaugeY(100)} className="clear-zone" />}
                    <polyline points={gaugePoints} vectorEffect="non-scaling-stroke" />
                    {deadX !== null && <line x1={deadX} y1="4" x2={deadX} y2="96" vectorEffect="non-scaling-stroke" />}
                  </svg>
                  <p className="result-terms">{result.source ? '' : `BPM ${result.bpm}　`}{result.playbackRate !== 1 && `${result.playbackRate.toFixed(2)}倍　`}{result.placementLabel}{result.laneOrder && result.placementLabel !== '正規' ? ` ${result.laneOrder.map((l) => l || '−').join('')}` : ''}　ずれの平均 {summary.meanMs === null ? '-' : `${summary.meanMs >= 0 ? '+' : ''}${summary.meanMs}ms`}　ばらつき {summary.sdMs === null ? '-' : `±${summary.sdMs}ms`}</p>
                </div>
              </div>
              <div className="result-foot">
                {imageError && <p className="error-text" role="alert">{imageError}</p>}
                {!playedAt && (
                  <p>{breakDue && <b>続けて {formatDuration(continuousPlaySec)} 遊んでいます。ひと息入れませんか。 <button className="btn btn-sm" onClick={onResetBreakTimer}>時間を数え直す</button></b>}今日 {formatDuration(dailyPlaySec)}・{dailyPressCount.toLocaleString()} 打{result.isLowRefreshWarning && `　画面の更新は約${result.estimatedHz}Hz`}</p>
                )}
                <div className="result-tools">
                  <button className="btn btn-sm" onClick={() => setTab('analysis')}>プレーアナライズ</button>
                  {onReplay && <button className="btn btn-sm" onClick={onReplay}>リプレイを見る</button>}
                  <button className="btn btn-sm" onClick={saveImage}>画像で保存</button>
                  {playedAt && (
                    <>
                      <button className="btn btn-sm" disabled={!onPrevious} onClick={onPrevious ?? undefined}>← 前のプレイ</button>
                      <button className="btn btn-sm" disabled={!onNext} onClick={onNext ?? undefined}>次のプレイ →</button>
                    </>
                  )}
                  {!playedAt && !course && (
                    <>
                      <button className="btn btn-sm" onClick={onOpenAnalytics}>記録と分析</button>
                      {!result.source && <button className="btn btn-sm" onClick={onNextNewSeed}>別の譜面にする</button>}
                      <button className="btn btn-sm" disabled={!onRetryShuffled} title={onRetryShuffled ? undefined : 'RANDOM など、引き直せる配置を選んでいるときに使えます'} onClick={onRetryShuffled ?? undefined}>違う配置でもう一度</button>
                      <button className="btn btn-sm" onClick={onRetrySame}>同じ配置でもう一度</button>
                    </>
                  )}
                  {page && !course && onChooseAgain && <button className="btn btn-sm" onClick={onChooseAgain}>{chooseLabel}</button>}
                  {page && !(result.source && chooseLabel?.startsWith('選曲')) && <button className="btn btn-sm btn-primary" onClick={onClose}>{course ? '次へ' : '始める前の画面へ'}</button>}
                </div>
              </div>
            </>
          )}
        </GameFrame>
      </div>
    </div>
  );
}
