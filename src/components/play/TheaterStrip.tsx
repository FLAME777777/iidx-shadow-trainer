import { GAUGE_LABELS } from '../../engine/gaugeShift';
import type { ReactNode } from 'react';
import type { ChartTraits } from '../../engine/chartTraits';
import type { DifficultyLevelMeta } from '../../engine/levels';
import type { ChartData, JudgeLiveSnapshot, PlaySettings } from '../../engine/types';
import { Live } from '../../liveStore';
import type { LiveStore } from '../../liveStore';
import { formatTags } from '../ChartTraits';

interface TheaterStripProps {
  chart: ChartData;
  currentLevelMeta: DifficultyLevelMeta;
  currentBand: string;
  traits: ChartTraits;
  measureText: ReactNode;
  loopStartMeasure: number | null;
  loopEndMeasure: number | null;
  settings: PlaySettings;
  judgeStore: LiveStore<JudgeLiveSnapshot>;
  measureStore: LiveStore<number>;
}

/** 集中モードのときの、1行の状態 */
export function TheaterStrip({
  chart,
  currentLevelMeta,
  currentBand,
  traits,
  measureText,
  loopStartMeasure,
  loopEndMeasure,
  settings,
  judgeStore,
  measureStore,
}: TheaterStripProps) {
  const loopLeftPct =
    !chart.config.infinite && loopStartMeasure !== null && loopEndMeasure !== null
      ? ((loopStartMeasure - 1) / Math.max(1, chart.totalMeasures)) * 100
      : 0;
  const loopWidthPct =
    !chart.config.infinite && loopStartMeasure !== null && loopEndMeasure !== null
      ? ((loopEndMeasure - loopStartMeasure + 1) / Math.max(1, chart.totalMeasures)) * 100
      : 0;
  return (
    <div className="theater-mini-strip">
      <div className="theater-mini-row">
        <span>
          <strong>
            {chart.source ? chart.source.title : `${currentLevelMeta.shortLabel} (${currentBand})`} / {formatTags(traits)}
          </strong>{' '}
          — MEASURE{' '}
          <span className="mono-accent">
            {measureText}
          </span>
          {loopStartMeasure !== null && loopEndMeasure !== null && (
            <span className="rate-badge" style={{ marginLeft: 10 }}>
              LOOP #{loopStartMeasure}–#{loopEndMeasure}
            </span>
          )}
        </span>
        {settings.judgeEnabled && (
          <Live store={judgeStore}>{(liveJudge) => (
          <span className="mono-accent">
            {GAUGE_LABELS[liveJudge.gaugeType]} {liveJudge.gauge.toFixed(0)}%
            {liveJudge.gaugeDead ? ' [DEAD]' : ''} ／ EX {liveJudge.exScore} (
            {liveJudge.djLevel}) ／{' '}
            <span className="fs-fast">F:{liveJudge.fastCount}</span>{' '}
            <span className="fs-slow">S:{liveJudge.slowCount}</span>
          </span>
          )}</Live>
        )}
      </div>
      {!chart.config.infinite && (
        <div className="theater-progress-track">
          {loopWidthPct > 0 && (
            <div
              className="theater-loop-mark"
              style={{ left: `${loopLeftPct}%`, width: `${loopWidthPct}%` }}
            />
          )}
          <Live store={measureStore}>
            {(measure) => (
              <div
                className="theater-progress-fill"
                style={{ width: `${Math.min(100, (measure / Math.max(1, chart.totalMeasures)) * 100)}%` }}
              />
            )}
          </Live>
        </div>
      )}
    </div>
  );
}
