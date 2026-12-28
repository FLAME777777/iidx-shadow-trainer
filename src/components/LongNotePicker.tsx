import { useMemo } from 'react';
import { isBmsCn } from '../engine/cnBms';
import { countLongNotes } from '../engine/longNotes';
import type { ChartNote, GeneratorConfig } from '../engine/types';

const HCN_OPTIONS: { id: GeneratorConfig['hcn']; label: string }[] = [
  { id: undefined, label: 'なし' },
  { id: 'some', label: '一部' },
  { id: 'all', label: 'すべて' },
];

const LENGTH_OPTIONS: { id: GeneratorConfig['cnLength']; label: string }[] = [
  { id: undefined, label: 'おまかせ' },
  { id: 'long', label: '長め' },
  { id: 'short', label: '短め' },
];

/** CN や皿の譜面に、BSS・MSS と HCN を入れるか、CN をどの長さにするか。実際に入った数も示す */
export function LongNotePicker({
  config,
  notes,
  onChange,
}: {
  config: GeneratorConfig;
  notes: readonly ChartNote[];
  onChange: (next: GeneratorConfig) => void;
}) {
  const counts = useMemo(() => countLongNotes(notes), [notes]);
  const hasKeyCn =
    config.cnEnabled || config.mode === 'cn' || (config.mode === 'mix' && config.mixModes.includes('cn'));
  const pill = (active: boolean) => ({
    className: `pill ${active ? 'active' : ''}`,
    style: { padding: '4px 10px', fontSize: 12 },
  });
  const set = <K extends 'bss' | 'mss' | 'hcn' | 'cnLength'>(key: K, value: GeneratorConfig[K]) => {
    const next = { ...config };
    if (value === undefined) delete next[key];
    else next[key] = value;
    onChange(next);
  };
  return (
    <div className="sub-options">
      {!isBmsCn(config) && (['bss', 'mss'] as const).map((key) => (
        <span key={key} className="inline-row" style={{ gap: 6, marginRight: 10 }}>
          <span className="panel-sub">{key === 'bss' ? 'BSS（皿の長押し）' : 'MSS（往復）'}:</span>
          <button {...pill(config[key] !== 'off')} onClick={() => set(key, undefined)}>
            出す
          </button>
          <button {...pill(config[key] === 'off')} onClick={() => set(key, 'off')}>
            出さない
          </button>
        </span>
      ))}
      <span className="inline-row" style={{ gap: 6 }}>
        <span className="panel-sub">HCN（離すとゲージが減り続ける CN）:</span>
        {HCN_OPTIONS.map((o) => (
          <button key={o.label} {...pill(config.hcn === o.id)} onClick={() => set('hcn', o.id)}>
            {o.label}
          </button>
        ))}
      </span>
      {hasKeyCn && (
        <span className="inline-row" style={{ gap: 6 }}>
          <span className="panel-sub">CN の長さ:</span>
          {LENGTH_OPTIONS.map((o) => (
            <button key={o.label} {...pill(config.cnLength === o.id)} onClick={() => set('cnLength', o.id)}>
              {o.label}
            </button>
          ))}
        </span>
      )}
      <div className="panel-sub" style={{ marginTop: 4 }}>
        この譜面: CN {counts.cn}・HCN {counts.hcn}・BSS {counts.bss}・MSS {counts.mss}
      </div>
    </div>
  );
}
