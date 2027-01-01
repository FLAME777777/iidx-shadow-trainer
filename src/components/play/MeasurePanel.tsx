import type { Dispatch, SetStateAction } from 'react';
import type { MeasureStat } from '../../engine/types';
import { Live } from '../../liveStore';
import type { LiveStore } from '../../liveStore';

interface MeasurePanelProps {
  /** 区間の繰り返しと、小節への移動 */
  loop: boolean;
  liveRate: number;
  displayedStats: MeasureStat[];
  /** 小節が1つもないときの BPM */
  bpm: number;
  loopStartMeasure: number | null;
  loopEndMeasure: number | null;
  measureStore: LiveStore<number>;
  handleBarClick: (measureNumberOneBased: number) => void;
  loopSelectMode: boolean;
  setLoopSelectMode: Dispatch<SetStateAction<boolean>>;
  setLoopStartMeasure: Dispatch<SetStateAction<number | null>>;
  setLoopEndMeasure: Dispatch<SetStateAction<number | null>>;
}

/** 小節ごとのノーツ数と BPM。区間ループの指定もする */
export function MeasurePanel({
  loop,
  liveRate,
  displayedStats,
  bpm,
  loopStartMeasure,
  loopEndMeasure,
  measureStore,
  handleBarClick,
  loopSelectMode,
  setLoopSelectMode,
  setLoopStartMeasure,
  setLoopEndMeasure,
}: MeasurePanelProps) {
  const maxMeasureNotes = Math.max(1, ...displayedStats.map((s) => s.total));
  const bpmValues = displayedStats.map((s) => s.bpm);
  const minChartBpm = bpmValues.length > 0 ? Math.min(...bpmValues) : bpm;
  const maxChartBpm = bpmValues.length > 0 ? Math.max(...bpmValues) : bpm;
  const bpmPoints = displayedStats
    .map((stat, idx) => {
      const x = displayedStats.length <= 1 ? 50 : ((idx + 0.5) / displayedStats.length) * 100;
      const ratio =
        maxChartBpm === minChartBpm
          ? 0.5
          : (stat.bpm - minChartBpm) / (maxChartBpm - minChartBpm);
      return `${x.toFixed(2)},${(88 - ratio * 74).toFixed(2)}`;
    })
    .join(' ');
  return (
    <div className="measure-panel">
      <div className="measure-head">
        <div className="legend">
          <span>
            <i className="legend-dot" style={{ background: '#f1f5f9' }} />
            通常
          </span>
          <span>
            <i className="legend-dot" style={{ background: '#3b82f6' }} />
            CN
          </span>
          <span>
            <i className="legend-dot" style={{ background: '#ef4444' }} />
            皿
          </span>
          <span style={{ color: '#4ade80' }}>
            ━ BPM ({Math.round(minChartBpm * liveRate)}
            {maxChartBpm !== minChartBpm ? `–${Math.round(maxChartBpm * liveRate)}` : ''})
          </span>
        </div>
      </div>

      <div className="histogram-wrap">
        <div className="histogram-stage">
          <div className="histogram-bars">
            {displayedStats.map((stat) => {
              const totalPct = (stat.total / maxMeasureNotes) * 100;
              const normalPct = stat.total ? (stat.normal / stat.total) * totalPct : 0;
              const cnPct = stat.total ? (stat.cn / stat.total) * totalPct : 0;
              const scratchPct = stat.total ? (stat.scratch / stat.total) * totalPct : 0;
              const inLoop =
                loopStartMeasure !== null &&
                (loopEndMeasure !== null
                  ? stat.measure >= loopStartMeasure && stat.measure <= loopEndMeasure
                  : stat.measure === loopStartMeasure);
              return (
                <Live key={stat.measure} store={measureStore} pick={(m) => m === stat.measure}>{(isCurrent) => (
                <div
                  className={`hist-bar-col ${isCurrent ? 'current' : ''} ${
                    inLoop ? 'in-loop' : ''
                  }`}
                  title={`#${stat.measure}小節 [BPM${stat.bpm}]: 計${stat.total} (通常${stat.normal} / CN${stat.cn} / 皿${stat.scratch})`}
                  onClick={loop ? () => handleBarClick(stat.measure) : undefined}
                >
                  {scratchPct > 0 && (
                    <div className="hist-seg scratch" style={{ height: `${scratchPct}%` }} />
                  )}
                  {cnPct > 0 && (
                    <div className="hist-seg cn" style={{ height: `${cnPct}%` }} />
                  )}
                  {normalPct > 0 && (
                    <div className="hist-seg normal" style={{ height: `${normalPct}%` }} />
                  )}
                </div>
                )}</Live>
              );
            })}
          </div>
          {displayedStats.length > 0 && (
            <svg className="bpm-overlay" viewBox="0 0 100 100" preserveAspectRatio="none">
              <polyline
                fill="none"
                stroke="#4ade80"
                strokeWidth="2.2"
                vectorEffect="non-scaling-stroke"
                points={bpmPoints}
              />
            </svg>
          )}
        </div>
      </div>

      {loop && (
        <div className="loop-bar">
          <div className="inline-row">
            <button
              className={`pill ${!loopSelectMode ? 'active' : ''}`}
              onClick={() => setLoopSelectMode(false)}
            >
              小節へ移動
            </button>
            <button
              className={`pill ${loopSelectMode ? 'active' : ''}`}
              onClick={() => setLoopSelectMode(true)}
            >
              区間を繰り返す
            </button>
            {(loopStartMeasure !== null || loopEndMeasure !== null) && (
              <button
                className="btn btn-sm"
                onClick={() => {
                  setLoopStartMeasure(null);
                  setLoopEndMeasure(null);
                }}
              >
                繰り返しをやめる
              </button>
            )}
          </div>
          <span>
            {loopStartMeasure !== null && loopEndMeasure !== null
              ? `${loopStartMeasure}〜${loopEndMeasure} 小節を繰り返します`
              : loopStartMeasure !== null
                ? `始まりは ${loopStartMeasure} 小節。終わりの小節を押してください`
                : loopSelectMode
                  ? 'グラフの小節を2つ押して、区間を決めます'
                  : 'グラフの小節を押すと、そこから始まります'}
          </span>
        </div>
      )}
    </div>
  );
}
