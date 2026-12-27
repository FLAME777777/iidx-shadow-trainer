import { COLOR_PALETTES } from '../engine/share';
import type { ColorPalettePreset, NoteColors, PlaySettings } from '../engine/types';

const PRESETS: { id: Exclude<ColorPalettePreset, 'custom'>; label: string }[] = [
  { id: 'default', label: '本家デフォルト' },
  { id: 'colorblind-okabe', label: '色覚配慮 (Okabe-Ito)' },
  { id: 'high-contrast', label: '高コントラスト' },
];

const GROUPS: { title: string; items: [keyof NoteColors, string][] }[] = [
  {
    title: '通常ノーツ',
    items: [
      ['whiteKey', '白鍵 (1,3,5,7)'],
      ['blueKey', '黒鍵 (2,4,6)'],
      ['scratch', '皿'],
      ['judgeLine', '判定ライン'],
    ],
  },
  {
    title: 'CN・BSS（押す前の色）',
    items: [
      ['cnWhite', '白鍵 CN'],
      ['cnBlue', '黒鍵 CN'],
      ['cnScratch', 'BSS（皿）'],
      ['mss', 'MSS（皿）'],
    ],
  },
  {
    title: 'CN・BSS・MSS（押している間の光）',
    items: [
      ['cnBody', '白鍵 CN'],
      ['cnBlueLit', '黒鍵 CN'],
      ['cnScratchLit', 'BSS・MSS（皿）'],
    ],
  },
  {
    title: 'HCN（押している間は同じ色で光る）',
    items: [
      ['hcnWhite', '白鍵 HCN'],
      ['hcnBlue', '黒鍵 HCN'],
      ['hcnScratch', 'HBSS（皿）'],
    ],
  },
  {
    title: 'キービーム',
    items: [
      ['beamScratch', '皿'],
      ['beamWhite', '白鍵'],
      ['beamBlue', '黒鍵'],
    ],
  },
];

export function NoteColorPanel({
  settings,
  onChange,
}: {
  settings: Pick<PlaySettings, 'colors' | 'colorPreset' | 'hcnLikeCn'>;
  onChange: (patch: Partial<Pick<PlaySettings, 'colors' | 'colorPreset' | 'hcnLikeCn'>>) => void;
}) {
  return (
    <>
      <div className="inline-row" style={{ marginBottom: 10 }}>
        {PRESETS.map((p) => (
          <button
            key={p.id}
            className={`pill ${settings.colorPreset === p.id ? 'active' : ''}`}
            style={{ padding: '4px 10px', fontSize: 12 }}
            onClick={() => onChange({ colorPreset: p.id, colors: { ...COLOR_PALETTES[p.id] } })}
          >
            {p.label}
          </button>
        ))}
      </div>
      {GROUPS.map((group) => (
        <div key={group.title} style={{ marginBottom: 10 }}>
          <div className="panel-sub" style={{ marginBottom: 4 }}>
            {group.title}
          </div>
          {group.items[0][0] === 'hcnWhite' && (
            <div className="inline-row" style={{ marginBottom: 6 }}>
              {[false, true].map((like) => (
                <button
                  key={String(like)}
                  className={`pill ${settings.hcnLikeCn === like ? 'active' : ''}`}
                  style={{ padding: '4px 10px', fontSize: 12 }}
                  onClick={() => onChange({ hcnLikeCn: like })}
                >
                  {like ? 'CN と同じ色にする' : 'HCN 専用の色'}
                </button>
              ))}
            </div>
          )}
          <div className="color-grid">
            {group.items.map(([key, label]) => (
              <label key={key} className="color-item">
                <span>{label}</span>
                <input
                  type="color"
                  value={settings.colors[key]}
                  onChange={(e) =>
                    onChange({
                      colorPreset: 'custom',
                      colors: { ...settings.colors, [key]: e.target.value },
                    })
                  }
                />
              </label>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
