import { MATCH_SHIFTS } from '../engine/gaugeShift';
import type { GaugeType, MatchShift } from '../engine/types';
import { GAUGE_LABELS, MATCH_SHIFT_LABELS } from './ruleLabels';

export interface MatchGaugeChoice {
  gaugeType: GaugeType;
  gaugeShift: MatchShift;
}

/** 曲の直前に決める、自分のゲージと、なくなったときの扱い（AID-010） */
export function MatchGauge({ value, disabled = false, onChange }: { value: MatchGaugeChoice; disabled?: boolean; onChange: (next: MatchGaugeChoice) => void }) {
  const { gaugeType, gaugeShift } = value;
  return (
    <>
      <div className="bms-tools" role="group" aria-label="自分のゲージ">
        <span className="panel-sub">自分のゲージ</span>
        {(['normal', 'hard', 'ex-hard'] as const).map((g) => (
          <button key={g} className={`pill ${g === gaugeType ? 'active' : ''}`} aria-pressed={g === gaugeType} disabled={disabled} onClick={() => onChange({ gaugeType: g, gaugeShift })}>{GAUGE_LABELS[g]}</button>
        ))}
      </div>
      <div className="bms-tools" role="group" aria-label="ゲージがなくなったら">
        <span className="panel-sub">ゲージがなくなったら</span>
        {MATCH_SHIFTS.map((s) => (
          <button key={s} className={`pill ${s === gaugeShift ? 'active' : ''}`} aria-pressed={s === gaugeShift} disabled={disabled || gaugeType === 'normal'} onClick={() => onChange({ gaugeType, gaugeShift: s })}>{MATCH_SHIFT_LABELS[s]}</button>
        ))}
        {gaugeType === 'normal' && <span className="panel-sub">NORMAL は、なくなりません</span>}
      </div>
    </>
  );
}
