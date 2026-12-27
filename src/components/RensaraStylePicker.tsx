import { RENSARA_STYLES, rensaraStyleInfo, usedStyles } from '../engine/rensaraPhrase';
import type { GeneratorConfig, RensaraStyle } from '../engine/types';

interface RensaraStylePickerProps {
  config: Pick<GeneratorConfig, 'rensaraStyles'>;
  onChange: (styles: RensaraStyle[] | undefined) => void;
}

/** 連皿の型。2つ以上選ぶと4小節ごとに切り替わる。 */
export function RensaraStylePicker({ config, onChange }: RensaraStylePickerProps) {
  const styles = usedStyles(config);
  const toggle = (style: RensaraStyle) => {
    const next = RENSARA_STYLES.filter((s) => (s === style) !== styles.includes(s));
    if (next.length === 0) return;
    // 体力型だけなら初期値と同じなので、設定に残さない
    onChange(next.length === 1 && next[0] === 'stamina' ? undefined : next);
  };
  return (
    <span className="trait-variant" role="group" aria-label="連皿の型">
      <span className="panel-sub">連皿の型:</span>
      {RENSARA_STYLES.map((style) => {
        const { label, desc } = rensaraStyleInfo(style);
        const active = styles.includes(style);
        return (
          <button
            key={style}
            className={`pill ${active ? 'active' : ''}`}
            aria-pressed={active}
            title={desc}
            onClick={() => toggle(style)}
          >
            {label}
          </button>
        );
      })}
      {styles.length > 1 && <span className="panel-sub">4小節ごとに切り替え</span>}
    </span>
  );
}
