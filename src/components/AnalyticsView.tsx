import { useMemo } from 'react';
import {
  WEAKNESS_MENUS,
  buildCountermeasureLaunch,
  buildWeaknessMenuLaunch,
  computeAnalyticsProfile,
  getChartModeLabel,
} from '../engine/analytics';
import type { CountermeasureLaunchSpec, DifficultyLevel } from '../engine/types';
import type { RunHistory } from '../useRunHistory';
import { BackupPanel } from './BackupPanel';

interface AnalyticsViewProps {
  runHistory: RunHistory;
  currentLevel: DifficultyLevel;
  onLaunchSpec: (spec: CountermeasureLaunchSpec) => void;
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
  runHistory,
  currentLevel,
  onLaunchSpec,
}: AnalyticsViewProps) {
  const history = runHistory.entries;
  const profile = useMemo(() => computeAnalyticsProfile(history), [history]);
  const primaryWeakness = profile.topWeaknesses[0] ?? null;

  const handleClearConfirm = () => {
    if (window.confirm(
        '保存されたプレイ履歴・入力ログ・系統別分析データをすべて消去しますか？（途中で止めたプレイの記録も消えます）'
      )) {
      runHistory.clear();
    }
  };

  return (
    <div className="home-stack">
      {/* 1. 総合サマリー ＆ 最弱系統ワンクリック対策カード */}
      <div className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">BPIM2風 12系統別 得意・不得意分析（匿名ローカル集計）</h2>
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
          {history.length > 0 && (
            <button className="btn btn-sm btn-danger" onClick={handleClearConfirm}>
              履歴をすべて消去
            </button>
          )}
        </div>

        {primaryWeakness ? (
          <div className="recommend-banner">
            <div>
              <div className="hub-badge" style={{ marginBottom: 4 }}>
                最優先の弱点候補（アプリ内実測・参考値）
              </div>
              <div style={{ fontSize: 15, fontWeight: 700, color: '#f8fafc' }}>
                「{primaryWeakness.label}」が平均より{' '}
                <span style={{ color: '#f87171' }}>
                  {primaryWeakness.diffFromOverallPct?.toFixed(1)}%
                </span>{' '}
                低めです（平均 {((primaryWeakness.avgScoreRate ?? 0) * 100).toFixed(1)}% ／{' '}
                {primaryWeakness.playCount}回プレイ）
              </div>
              <div className="bind-desc" style={{ marginTop: 3 }}>
                ※ 試行数が少ない系統はブレが大きいため、各系統 3回以上の完走で傾向が安定します。
              </div>
            </div>
            <button
              className="btn btn-primary"
              onClick={() =>
                onLaunchSpec(
                  buildCountermeasureLaunch(
                    primaryWeakness.mode,
                    primaryWeakness.avgLevel,
                    currentLevel,
                    true
                  )
                )
              }
            >
              ▶ {primaryWeakness.label} をワンクリック対策練習
            </button>
          </div>
        ) : (
          <div className="info-hint">
            {profile.totalPlays === 0
              ? 'まだ完走リザルトの記録がありません。有限小節（16〜32小節等）を完走すると自動で蓄積され、ここに得意・不得意バーグラフが表示されます。まずは下の「弱点別メニュー7選」から始めてみてください！'
              : '2系統以上を完走すると、全系統平均を 0% とした得意・不得意の平均差バーグラフが算出されます。'}
          </div>
        )}
      </div>

      {/* 2. BPIM2風 12系統 偏差バーグラフ */}
      <div className="panel">
        <div className="panel-header">
          <h2 className="panel-title">12系統別 平均差バーグラフ（左＝不得意 ／ 中央0%＝自己平均 ／ 右＝得意）</h2>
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
              <div key={row.mode} className="bpim-row">
                <div className="bpim-name">
                  <strong>{row.label}</strong>
                  <span className="bpim-sub">
                    {row.playCount > 0
                      ? `${row.playCount}回${row.confidence === 'low' ? '・参考' : ''} / Lv.${row.avgLevel}`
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
                    {row.playCount > 0 && !isLeft && (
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
                          row.status === 'weak'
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

      <BackupPanel runHistory={runHistory} />

      {/* 4. 最近の完走履歴（直近20件） */}
      <div className="panel">
        <div className="panel-header">
          <h2 className="panel-title">最近のプレイ履歴（直近 20 件）</h2>
          <span className="panel-sub">件数の上限なし・この端末内に保存</span>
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
                    <td>Lv.{item.level}</td>
                    <td>
                      {item.bpm}×{item.playbackRate.toFixed(2)}x
                      {item.finalPlaybackRate ? `→${item.finalPlaybackRate.toFixed(2)}x` : ''}
                    </td>
                    <td>{item.clearLamp}</td>
                    <td>
                      <strong>{item.djLevel}</strong> ({(item.scoreRate * 100).toFixed(1)}%)
                    </td>
                    <td>{item.sdMs !== null ? `±${item.sdMs}ms` : '-'}</td>
                    <td>{item.weakestLane !== null ? LANE_LABELS[item.weakestLane] : '-'}</td>
                    <td>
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
