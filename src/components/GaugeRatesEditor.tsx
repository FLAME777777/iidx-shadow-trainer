import { GAUGE_LADDER } from '../engine/gaugeShift';
import { MAX_RATE, MIN_RATE, isPlain } from '../engine/versus/gaugeRates';
import type { GaugeRates } from '../engine/versus/gaugeRates';
import { InlineNumberInput } from './InlineNumberInput';
import { GAUGE_LABELS } from './ruleLabels';

const FROM_TOP = [...GAUGE_LADDER].reverse();

export const ratesText = (rates: GaugeRates): string => (isPlain(rates) ? 'なし' : FROM_TOP.map((g) => `${GAUGE_LABELS[g]} ×${(rates[g] / 100).toFixed(2)}`).join('・'));

/** 始める前に決める、ゲージごとの倍率（MATCH-002） */
export function GaugeRatesEditor({ rates, onChange }: { rates: GaugeRates; onChange: (next: GaugeRates) => void }) {
  return (
    <>
      <div className="bms-tools" role="group" aria-label="ゲージごとの倍率">
        <span className="panel-sub">ゲージごとの倍率</span>
        {FROM_TOP.map((g) => (
          <label key={g} className="panel-sub">
            {GAUGE_LABELS[g]} ×<InlineNumberInput value={rates[g] / 100} min={MIN_RATE / 100} max={MAX_RATE / 100} step={0.01} decimals={2} width={58} onChange={(v) => onChange({ ...rates, [g]: Math.round(v * 100) })} />
          </label>
        ))}
      </div>
      <div className="panel-sub">EX スコアに、曲が終わったときのゲージの倍率を掛けて順位を付けます。すべて 1.00 なら、EX スコアのまま比べます。</div>
    </>
  );
}
