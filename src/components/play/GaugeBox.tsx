import { GAUGE_LABELS, isCleared } from '../../engine/gaugeShift';
import type { GaugeType, JudgeLiveSnapshot } from '../../engine/types';
import { Live } from '../../liveStore';
import type { LiveStore } from '../../liveStore';

const gaugeFillClass = (gaugeType: GaugeType, gauge: number, dead: boolean): string => dead
  ? 'dead'
  : gaugeType === 'ex-hard'
    ? 'ex-hard'
    : gaugeType === 'hard'
      ? 'hard'
      : isCleared(gaugeType, gauge)
        ? 'normal-clear'
        : `${gaugeType}-low`;

/** レーンの真下に出す、ゲージとスコア */
export function GaugeBox({ judgeStore }: { judgeStore: LiveStore<JudgeLiveSnapshot> }) {
  return (
    <Live store={judgeStore}>{(j) => (
      <>
        <div className="gauge-row">
          <span className="hud-label">{GAUGE_LABELS[j.gaugeType]} {j.gaugeDead ? '(DEAD)' : ''}</span>
          <strong style={{ color: j.gaugeDead ? '#f87171' : '#f8fafc' }}>{j.gauge.toFixed(0)}%</strong>
        </div>
        <div className="gauge-track">
          <div className={`gauge-fill ${gaugeFillClass(j.gaugeType, j.gauge, j.gaugeDead)}`} style={{ width: `${j.gauge}%` }} />
        </div>
        <div className="gauge-row">
          <span className="hud-label">EX <b>{j.exScore}</b> ({(j.scoreRate * 100).toFixed(1)}%)</span>
          <strong style={{ color: '#38bdf8' }}>{j.djLevel}</strong>
        </div>
      </>
    )}</Live>
  );
}
