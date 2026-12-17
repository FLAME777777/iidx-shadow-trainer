import { useEffect, useState } from 'react';
import type { KeyboardEvent } from 'react';

interface InlineNumberInputProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  decimals?: number;
  unit?: string;
  disabled?: boolean;
  width?: number;
  onChange: (nextValue: number) => void;
}

export function InlineNumberInput({
  value,
  min,
  max,
  step = 1,
  decimals = 0,
  unit,
  disabled = false,
  width = 64,
  onChange,
}: InlineNumberInputProps) {
  const formatVal = (v: number) => (decimals > 0 ? v.toFixed(decimals) : String(Math.round(v)));
  const [draft, setDraft] = useState<string>(() => formatVal(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(formatVal(value));
    }
  }, [value, focused, decimals]);

  const roundValue = (v: number): number => {
    const clamped = Math.max(min, Math.min(max, v));
    return decimals > 0 ? Number(clamped.toFixed(decimals)) : Math.round(clamped);
  };

  const commit = (raw: string) => {
    const parsed = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(parsed)) {
      const next = roundValue(parsed);
      onChange(next);
      setDraft(formatVal(next));
    } else {
      setDraft(formatVal(value));
    }
  };

  const handleChange = (raw: string) => {
    setDraft(raw);
    if (raw.trim() === '' || raw === '-' || raw.endsWith('.')) return;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= min && parsed <= max) {
      onChange(roundValue(parsed));
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      commit(draft);
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      setDraft(formatVal(value));
      e.currentTarget.blur();
    }
  };

  return (
    <span className="inline-num-wrap">
      <input
        type="number"
        className="inline-num-input"
        style={{ width }}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        value={draft}
        onFocus={(e) => {
          setFocused(true);
          e.currentTarget.select();
        }}
        onChange={(e) => handleChange(e.target.value)}
        onBlur={() => {
          setFocused(false);
          commit(draft);
        }}
        onKeyDown={handleKeyDown}
      />
      {unit && <span className="inline-num-unit">{unit}</span>}
    </span>
  );
}