import type { ReactNode } from 'react';
import type { ChartTraits } from '../../engine/chartTraits';
import type { DifficultyLevelMeta } from '../../engine/levels';
import type { ChartData, GaugeType, JudgeLiveSnapshot, PlaySettings } from '../../engine/types';
import { Live } from '../../liveStore';
import type { LiveStore } from '../../liveStore';
import { TraitTagList } from '../ChartTraits';
import type { PlacementChoice } from '../placementOptions';

const gaugeFillClass = (gaugeType: GaugeType, gauge: number, dead: boolean): string => dead
  ? 'dead'
  : gaugeType === 'ex-hard'
    ? 'ex-hard'
    : gaugeType === 'hard'
      ? 'hard'
      : gauge >= 80
        ? 'normal-clear'
        : 'normal-low';

interface PlayHudProps {
  bpmStore: LiveStore<number>;
  liveRate: number;
  settings: PlaySettings;
  activePlacementInfo: PlacementChoice | undefined;
  greenStore: LiveStore<number>;
  speedGreens: { min: number; max: number; } | null;
  effectiveWhite: number;
  liveHiSpeed: number;
  judgeStore: LiveStore<JudgeLiveSnapshot>;
  chart: ChartData;
  currentLevelMeta: DifficultyLevelMeta;
  currentBand: string;
  traits: ChartTraits;
  measureText: ReactNode;
  actualDensity: { avgDensity: number; peakDensity: number; };
  loopStartMeasure: number | null;
  loopEndMeasure: number | null;
}

/** レーンの横に出す、速さ・ゲージ・スコア */
export function PlayHud({
  bpmStore,
  liveRate,
  settings,
  activePlacementInfo,
  greenStore,
  speedGreens,
  effectiveWhite,
  liveHiSpeed,
  judgeStore,
  chart,
  currentLevelMeta,
  currentBand,
  traits,
  measureText,
  actualDensity,
  loopStartMeasure,
  loopEndMeasure,
}: PlayHudProps) {
  return (
    <div className="hud-column">
      <div className="hud-box">
        <div className="hud-label">BPM / RATE</div>
        <div className="hud-value bpm"><Live store={bpmStore}>{(bpm) => bpm}</Live></div>
        <div className="rate-badge">
          {liveRate.toFixed(2)}x{' '}
          {settings.placement !== 'regular' ? `[${activePlacementInfo?.label}]` : ''}
        </div>
      </div>
      <div className="hud-box">
        <div className="hud-label">
          GREEN {settings.fhs ? `(固定:${settings.greenNumber})` : '(調整中)'}
        </div>
        <div className="hud-value green"><Live store={greenStore}>{(green) => green}</Live></div>
        {speedGreens && <div className="green-range" title="今のハイスピードのまま、いちばん遅い所と、いちばん速い所での緑数字">{speedGreens.min}-{speedGreens.max}</div>}
      </div>
      <div className="hud-box">
        <div className="hud-label">WHITE / HS</div>
        <div className="hud-value white" style={{ fontSize: 19 }}>
          {effectiveWhite}{' '}
          <span style={{ color: '#fbbf24', fontSize: 14 }}>
            ({liveHiSpeed.toFixed(2)})
          </span>
        </div>
      </div>

      {settings.judgeEnabled && (
        <Live store={judgeStore}>{(liveJudge) => (
        <div className="hud-box">
          <div className="hud-label">
            {settings.gaugeType.toUpperCase()} {liveJudge.gaugeDead ? '(DEAD)' : ''}
          </div>
          <div
            className="hud-value small"
            style={{ color: liveJudge.gaugeDead ? '#f87171' : '#f8fafc' }}
          >
            {liveJudge.gauge.toFixed(0)}%{' '}
            <span style={{ color: '#38bdf8', fontSize: 12 }}>[{liveJudge.djLevel}]</span>
          </div>
          <div className="gauge-track">
            <div
              className={`gauge-fill ${gaugeFillClass(settings.gaugeType, liveJudge.gauge, liveJudge.gaugeDead)}`}
              style={{ width: `${liveJudge.gauge}%` }}
            />
          </div>
          <div className="hud-label" style={{ marginTop: 6 }}>
            EX {liveJudge.exScore} ({(liveJudge.scoreRate * 100).toFixed(1)}%)
          </div>
          <div className="judge-mini-grid">
            <span style={{ color: '#e3eceb' }}>PG:{liveJudge.counts.PGREAT}</span>
            <span style={{ color: '#e0bd5a' }}>GR:{liveJudge.counts.GREAT}</span>
            <span style={{ color: '#d8a04c' }}>GD:{liveJudge.counts.GOOD}</span>
            <span style={{ color: '#c46a4a' }}>
              BP:{liveJudge.counts.BAD + liveJudge.counts.POOR}
            </span>
            <span className="fs-fast">F:{liveJudge.fastCount}</span>
            <span className="fs-slow">S:{liveJudge.slowCount}</span>
          </div>
        </div>
        )}</Live>
      )}

      <div className="hud-box">
        <div className="hud-label">
          {chart.source ? `BMS ${chart.source.level}` : `${currentLevelMeta.shortLabel} (${currentBand})`}
        </div>
        {chart.source && <div className="hud-title">{chart.source.title}</div>}
        <TraitTagList traits={traits} />
        <div className="hud-label" style={{ marginTop: 6 }}>
          MEASURE
        </div>
        <div className="hud-value small">
          {measureText}
        </div>
        <div className="hud-label" style={{ marginTop: 6 }}>
          AVG / PEAK
        </div>
        <div className="hud-value small">
          {actualDensity.avgDensity} / {actualDensity.peakDensity}
        </div>
        {loopStartMeasure !== null && loopEndMeasure !== null && (
          <div className="rate-badge" style={{ color: '#38bdf8', marginTop: 4 }}>
            LOOP #{loopStartMeasure}–#{loopEndMeasure}
          </div>
        )}
      </div>
    </div>
  );
}
