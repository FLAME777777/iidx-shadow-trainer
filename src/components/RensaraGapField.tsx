import { SCRATCH_MIN_GAP_RANGE, rensaraDivision, scratchMinGapMs } from '../engine/rensaraPhrase';
import type { GeneratorConfig } from '../engine/types';
import { InlineNumberInput } from './InlineNumberInput';

interface RensaraGapFieldProps {
  config: Pick<GeneratorConfig, 'level' | 'bpm' | 'scratchRhythm' | 'scratchMinGapMs' | 'rensaraStyles'>;
  /** 再生の倍率 */
  rate: number;
  onChange: (minGapMs: number | undefined) => void;
}

/** 連皿の最小間隔。守れない分割を選んだときは、粗い分割に変わることを知らせる。 */
export function RensaraGapField({ config, rate, onChange }: RensaraGapFieldProps) {
  const { bpm, scratchRhythm, scratchMinGapMs: custom } = config;
  const minGapMs = scratchMinGapMs(config);
  const division = rensaraDivision(config);
  const msOf = (div: number) => Math.round(240000 / bpm / div);
  const wanted = scratchRhythm === 'musical-mix' ? null : Number(scratchRhythm);
  return (
    <div className="inline-row">
      <span className="panel-sub">連皿の最小間隔:</span>
      <label className="toggle-chip">
        <input
          type="checkbox"
          checked={custom === undefined}
          onChange={(e) => onChange(e.target.checked ? undefined : minGapMs)}
        />
        レベルと枚数に合わせる
      </label>
      <InlineNumberInput
        value={minGapMs}
        min={SCRATCH_MIN_GAP_RANGE.min}
        max={SCRATCH_MIN_GAP_RANGE.max}
        step={1}
        width={64}
        unit="ms"
        disabled={custom === undefined}
        onChange={onChange}
      />
      <span className="panel-sub">
        {wanted !== null && division < wanted
          ? `${wanted}分は${msOf(wanted)}msで最小間隔より短いため、${division}分で作ります（${msOf(division)}ms）`
          : `最も細かい所で${division}分（${msOf(division)}ms）`}
        {rate !== 1 && `。${rate.toFixed(2)}倍では${Math.round(msOf(division) / rate)}ms`}
      </span>
    </div>
  );
}
