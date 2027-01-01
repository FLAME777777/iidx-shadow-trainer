import { useMemo } from 'react';
import {
  WEAKNESS_MENUS,
  buildCountermeasureLaunch,
  buildWeaknessMenuLaunch,
  computeAnalyticsProfile,
  getChartModeLabel,
} from '../engine/analytics';
import { JUDGE_TIMING_LABELS } from '../engine/judge';
import type { CountermeasureLaunchSpec, DifficultyLevel, JudgeTiming } from '../engine/types';
import type { RunRecord } from '../engine/runTypes';
import type { RunHistory } from '../useRunHistory';
import { PLACEMENT_LABELS } from './placementOptions';
import { BackupPanel } from './BackupPanel';
import { RefitStatsPanel } from './RefitStatsPanel';
import { WeaknessPanel } from './WeaknessPanel';

interface AnalyticsViewProps {
  /** weak は傾向ごとの成績と対策、records は履歴と控え */
  part: 'weak' | 'records';
  runHistory: RunHistory;
  currentLevel: DifficultyLevel;
  judgeTiming: JudgeTiming;
  onLaunchSpec: (spec: CountermeasureLaunchSpec) => void;
  onOpenRun: (record: RunRecord) => void;
}

const LANE_LABELS = ['皿', '1鍵', '2鍵', '3鍵', '4鍵', '5鍵', '6鍵', '7鍵'];

function formatShortDate(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '-';
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(
      d.getMinutes()
    ).padStart(2, '0')}`;
  } catch {
    return '-';
  }
}

export function AnalyticsView({
  part,
  runHistory,
  currentLevel,
  judgeTiming,
  onLaunchSpec,
  onOpenRun,
}: AnalyticsViewProps) {
  const history = runHistory.entries;
  const records = useMemo(() => new Map(runHistory.completeRuns.map((r) => [r.id, r])), [runHistory.completeRuns]);
  const profile = useMemo(
    () => computeAnalyticsProfile(history.filter((e) => (e.judgeTiming ?? 'normal') === judgeTiming)),
    [history, judgeTiming]
  );

  const handleClearConfirm = () => {
    if (window.confirm(
        '保存されたプレイ履歴・入力ログ・系統別分析データをすべて消去しますか？（途中で止めたプレイの記録も消えます）'
      )) {
      runHistory.clear();
    }
  };

  if (part === 'weak') return (
    <div className="home-stack">
      <WeaknessPanel runs={runHistory.completeRuns} timing={judgeTiming} />

      {/* 1. 総合サマリー */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">系統別の成績（この端末内の集計・判定幅 {JUDGE_TIMING_LABELS[judgeTiming]}）</h2>
            <div className="panel-sub" style={{ marginTop: 2 }}>
              総完走記録 <strong>{profile.totalPlays} プレイ</strong> ／ 計測済み系統{' '}
              <strong>{profile.playedModeCount} / 12</strong> ／ 総合平均スコア率{' '}
              <strong>
                {profile.overallAvgScoreRate !== null
                  ? `${(profile.overallAvgScoreRate * 100).toFixed(1)}%`
                  : '-'}
              </strong>
            </div>
          </div>
        </div>

        {profile.totalPlays === 0 && (
          <div className="info-hint">
            まだ完走の記録がありません。小節数を決めた譜面を最後まで通すと、ここに成績がたまります。
          </div>
        )}
      </div>

      {/* 2. BPIM2風 12系統 偏差バーグラフ */}
      <div className="panel">
        <div className="panel-header">
          <h2 className="panel-title">系統別の平均スコア率（中央0%＝自分の平均。レベルの差は考えない）</h2>
          <span className="panel-sub">スケール：−15% 〜 ＋15%</span>
        </div>

        <div className="bpim-list">
          {profile.rows.map((row) => {
            const diff = row.diffFromOverallPct ?? 0;
            const barPct = Math.min(100, (Math.abs(diff) / 15) * 100);
            const isLeft = diff < 0;
            const barClass =
              row.status === 'strong'
                ? 'bpim-fill-strong'
                : row.status === 'weak'
                  ? 'bpim-fill-weak'
                  : 'bpim-fill-neutral';

            return (
              <div key={row.mode + (row.cnRange ?? '')} className="bpim-row">
                <div className="bpim-name">
                  <strong>{row.label}</strong>
                  <span className="bpim-sub">
                    {row.playCount > 0
                      ? `${row.playCount}回${row.confidence === 'low' ? '・参考' : ''} / ${row.cnRange ? 'BMS ' : ''}Lv.${row.avgLevel}`
                      : '未プレイ'}
                  </span>
                </div>

                <div className="bpim-bar-area">
                  <div className="bpim-half bpim-left">
                    {row.playCount > 0 && isLeft && (
                      <div className={`bpim-fill ${barClass}`} style={{ width: `${barPct}%` }} />
                    )}
                  </div>
                  <div className="bpim-zero" />
                  <div className="bpim-half bpim-right">
                    {row.playCount > 0 && !isLeft && !row.cnRange && (
                      <div className={`bpim-fill ${barClass}`} style={{ width: `${barPct}%` }} />
                    )}
                  </div>
                </div>

                <div className="bpim-metrics">
                  <span
                    className={
                      row.status === 'strong'
                        ? 'status-ok'
                        : row.status === 'weak'
                          ? 'error-text'
                          : 'mono-accent'
                    }
                    style={{ marginTop: 0, minWidth: 56, textAlign: 'right' }}
                  >
                    {row.diffFromOverallPct !== null
                      ? `${row.diffFromOverallPct >= 0 ? '+' : ''}${row.diffFromOverallPct.toFixed(1)}%`
                      : '--'}
                  </span>
                  <span className="bind-code" style={{ minWidth: 54, textAlign: 'right' }}>
                    {row.avgScoreRate !== null ? `${(row.avgScoreRate * 100).toFixed(1)}%` : '-'}
                  </span>
                  <span className="bind-desc" style={{ minWidth: 54, textAlign: 'right' }}>
                    {row.avgSdMs !== null ? `±${row.avgSdMs}ms` : '-'}
                  </span>
                  <button
                    className={`btn btn-sm ${row.status === 'weak' ? 'btn-primary' : ''}`}
                    onClick={() =>
                      onLaunchSpec(
                        buildCountermeasureLaunch(
                          row.mode,
                          row.avgLevel,
                          currentLevel,
                          row.status === 'weak',
                          row.cnRange
                        )
                      )
                    }
                  >
                    対策練習
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 3. 悩み・弱点別 おすすめ練習メニュー7選（ワンクリック起動：REV-14） */}
      <div className="panel">
        <div className="panel-header">
          <h2 className="panel-title">悩み・弱点別 おすすめ練習メニュー7選（ワンクリック起動）</h2>
          <span className="panel-sub">プリセット・Lv・配置・速度倍率を一括適用して即開始</span>
        </div>

        <div className="weakness-menu-grid">
          {WEAKNESS_MENUS.map((menu) => (
            <div key={menu.id} className="weakness-card">
              <div className="inline-row" style={{ justifyContent: 'space-between' }}>
                <span className="hub-badge">{menu.subtitle}</span>
                <span className="bind-code">{menu.recommendedText}</span>
              </div>
              <div className="saved-title" style={{ marginTop: 4 }}>
                {menu.title}
              </div>
              <div className="bind-desc" style={{ flex: 1, lineHeight: 1.45 }}>
                {menu.guide}
              </div>
              <button
                className="btn btn-sm btn-primary"
                style={{ alignSelf: 'flex-start', marginTop: 6 }}
                onClick={() => onLaunchSpec(buildWeaknessMenuLaunch(menu))}
              >
                ▶ このメニューを開始
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
  return (
    <div className="home-stack">
      <BackupPanel runHistory={runHistory} />
      <RefitStatsPanel />

      {/* 4. 最近の完走履歴（直近20件） */}
      <div className="panel">
        <div className="panel-header">
          <h2 className="panel-title">最近のプレイ履歴（直近 20 件）</h2>
          <span className="panel-sub">件数の上限なし・この端末内に保存</span>
          {history.length > 0 && (
            <button className="btn btn-sm btn-danger" onClick={handleClearConfirm}>
              履歴をすべて消去
            </button>
          )}
        </div>
        {history.length === 0 ? (
          <p className="panel-sub">履歴はまだありません。</p>
        ) : (
          <div className="lane-table-wrap">
            <table className="lane-table">
              <thead>
                <tr>
                  <th>日時</th>
                  <th>系統</th>
                  <th>Lv</th>
                  <th>BPM×倍率</th>
                  <th>ランプ</th>
                  <th>DJ / スコア率</th>
                  <th>BP</th>
                  <th>コンボ</th>
                  <th>オプション</th>
                  <th>回数</th>
                  <th>SD</th>
                  <th>弱点レーン</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {history.slice(0, 20).map((item) => (
                  <tr key={item.id}>
                    <td>{formatShortDate(item.playedAt)}</td>
                    <td style={{ textAlign: 'left' }}>{getChartModeLabel(item.mode)}</td>
                    <td>{item.cnRange ? 'BMS ' : ''}Lv.{item.level}</td>
                    <td>
                      {item.bpm}×{item.playbackRate.toFixed(2)}x
                      {item.finalPlaybackRate ? `→${item.finalPlaybackRate.toFixed(2)}x` : ''}
                    </td>
                    <td>{item.clearLamp}</td>
                    <td>
                      <strong>{item.djLevel}</strong> ({(item.scoreRate * 100).toFixed(1)}%)
                    </td>
                    <td>{item.bp ?? '-'}</td>
                    <td>{item.maxCombo ?? '-'}</td>
                    <td>{PLACEMENT_LABELS[item.placement] ?? item.placement}</td>
                    <td>{item.playCount ?? '-'}</td>
                    <td>{item.sdMs !== null ? `±${item.sdMs}ms` : '-'}</td>
                    <td>{item.weakestLane !== null ? LANE_LABELS[item.weakestLane] : '-'}</td>
                    <td className="history-actions">
                      {records.has(item.id) && (
                        <button className="btn btn-sm" style={{ padding: '2px 7px', fontSize: 11 }} onClick={() => onOpenRun(records.get(item.id)!)}>
                          リザルト
                        </button>
                      )}
                      <button
                        className="btn btn-sm btn-danger"
                        style={{ padding: '2px 7px', fontSize: 11 }}
                        onClick={() => runHistory.remove(item.id)}
                      >
                        削除
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
