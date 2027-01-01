import type { ResultSummary } from '../engine/types';

const LANE_LABELS = ['皿', '1鍵', '2鍵', '3鍵', '4鍵', '5鍵', '6鍵', '7鍵'];

/** 打鍵のずれの分布と、レーン別の表 */
export function PlayTiming({ summary }: { summary: ResultSummary }) {
  const maxBinCount = Math.max(1, ...summary.histogram.map((b) => b.count));
  return (
    <>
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
    </>
  );
}
