import { MAX_RATE, MIN_RATE, STAGES, STAGE_LABELS, rateText } from '../engine/versus/clearRates';
import type { ClearRates } from '../engine/versus/clearRates';
import { InlineNumberInput } from './InlineNumberInput';

const FROM_TOP = [...STAGES].reverse();

export const ratesText = (rates: ClearRates | null): string => (rates ? FROM_TOP.map((s) => `${STAGE_LABELS[s]} ${rateText(rates[s])}`).join('・') : 'なし');

/** 始める前に決める、達成した段階ごとの倍率（MATCH-002） */
export function ClearRatesEditor({ on, rates, onChange }: { on: boolean; rates: ClearRates; onChange: (on: boolean, next: ClearRates) => void }) {
  return (
    <>
      <div className="bms-tools" role="group" aria-label="倍率">
        <span className="panel-sub">倍率</span>
        {[true, false].map((v) => (
          <button key={String(v)} className={`pill ${v === on ? 'active' : ''}`} aria-pressed={v === on} onClick={() => onChange(v, rates)}>{v ? 'ON' : 'OFF'}</button>
        ))}
        {on && FROM_TOP.map((s) => (
          <label key={s} className="panel-sub">
            {STAGE_LABELS[s]} ×<InlineNumberInput value={rates[s] / 1000} min={MIN_RATE / 1000} max={MAX_RATE / 1000} step={0.005} decimals={3} width={66} onChange={(v) => onChange(on, { ...rates, [s]: Math.round(v * 1000) })} />
          </label>
        ))}
      </div>
      <div className="panel-sub">{on ? 'EX スコアに、達成した段階の倍率を掛けて順位を付けます。選んだゲージに失敗したら、EASY・ASSIST EASY・達成なしのどれかの倍率になります。' : 'EX スコアのまま比べます。'}</div>
    </>
  );
}
