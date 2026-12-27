import { HCN_MIN_LEVEL } from '../engine/longNotes';
import type { GeneratorConfig } from '../engine/types';

const HCN_OPTIONS: { id: GeneratorConfig['hcn']; label: string }[] = [
  { id: undefined, label: 'なし' },
  { id: 'some', label: '一部' },
  { id: 'all', label: 'すべて' },
];

/** CN や皿の譜面に、BSS・MSS と HCN を入れるか */
export function LongNotePicker({
  config,
  onChange,
}: {
  config: GeneratorConfig;
  onChange: (next: GeneratorConfig) => void;
}) {
  const hcnReady = config.level >= HCN_MIN_LEVEL;
  const pill = (active: boolean) => ({
    className: `pill ${active ? 'active' : ''}`,
    style: { padding: '4px 10px', fontSize: 12 },
  });
  return (
    <div className="sub-options">
      <span className="panel-sub">BSS・MSS（皿の長押し）:</span>
      {([true, false] as const).map((on) => (
        <button
          key={String(on)}
          {...pill((config.longScratch !== 'off') === on)}
          onClick={() => {
            const next = { ...config };
            if (on) delete next.longScratch;
            else next.longScratch = 'off';
            onChange(next);
          }}
        >
          {on ? 'あり' : 'なし'}
        </button>
      ))}
      <span className="panel-sub" style={{ marginLeft: 10 }}>
        HCN:
      </span>
      {HCN_OPTIONS.map((o) => (
        <button
          key={o.label}
          {...pill(hcnReady ? config.hcn === o.id : o.id === undefined)}
          disabled={!hcnReady}
          title={hcnReady ? undefined : `Lv.${HCN_MIN_LEVEL} から選べます`}
          onClick={() => {
            const next = { ...config };
            if (o.id) next.hcn = o.id;
            else delete next.hcn;
            onChange(next);
          }}
        >
          {o.label}
        </button>
      ))}
      {!hcnReady && <span className="panel-sub">HCN は Lv.{HCN_MIN_LEVEL} から</span>}
    </div>
  );
}
