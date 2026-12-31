import { MATCH_SHIFTS, SELECT_GAUGES } from '../engine/gaugeShift';
import type { MatchShift, SelectGauge } from '../engine/types';
import { GAUGE_LABELS, MATCH_SHIFT_LABELS } from './ruleLabels';

export interface MatchGaugeChoice {
  gaugeType: SelectGauge;
  gaugeShift: MatchShift;
}

/** 曲の直前に決める、自分のゲージと、なくなったときの扱い（AID-010） */
export function MatchGauge({ value, disabled = false, onChange }: { value: MatchGaugeChoice; disabled?: boolean; onChange: (next: MatchGaugeChoice) => void }) {
  const { gaugeType, gaugeShift } = value;
  return (
    <>
      <div className="bms-tools" role="group" aria-label="自分のゲージ">
        <span className="panel-sub">自分のゲージ</span>
        {SELECT_GAUGES.map((g) => (
          <button key={g} className={`pill ${g === gaugeType ? 'active' : ''}`} aria-pressed={g === gaugeType} disabled={disabled} onClick={() => onChange({ gaugeType: g, gaugeShift })}>{GAUGE_LABELS[g]}</button>
        ))}
      </div>
      <div className="bms-tools" role="group" aria-label="ゲージがなくなったら">
        <span className="panel-sub">ゲージがなくなったら</span>
        {MATCH_SHIFTS.map((s) => (
          <button key={s} className={`pill ${s === gaugeShift ? 'active' : ''}`} aria-pressed={s === gaugeShift} disabled={disabled} onClick={() => onChange({ gaugeType, gaugeShift: s })}>{MATCH_SHIFT_LABELS[s]}</button>
        ))}
        <span className="panel-sub">
          {gaugeShift === 'under'
            ? 'EX-HARD → HARD → NORMAL → EASY → ASSIST EASY のうち、選んだゲージから下で、クリアできるいちばん上のものになります'
            : gaugeType === 'normal' && 'NORMAL はなくならないので、最後まで反応します'}
        </span>
      </div>
    </>
  );
}
