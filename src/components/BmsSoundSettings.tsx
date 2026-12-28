import type { PlaySettings } from '../engine/types';

interface BmsSoundSettingsProps {
  settings: PlaySettings;
  onChange: (patch: Partial<PlaySettings>) => void;
}

const VOLUMES = [
  ['bmsBgmVolume', '曲（BGM）'],
  ['bmsKeyVolume', 'キー音'],
] as const;

/** BMS の曲とキー音の鳴らし方 */
export function BmsSoundSettings({ settings, onChange }: BmsSoundSettingsProps) {
  return (
    <div className="bms-sound">
      <label className="toggle-chip">
        <input type="checkbox" checked={settings.bmsSoundEnabled} onChange={(e) => onChange({ bmsSoundEnabled: e.target.checked })} />
        BMS の曲とキー音を鳴らす
      </label>
      {settings.bmsSoundEnabled && (
        <>
          <div className="inline-row" role="group" aria-label="キー音の鳴らし方">
            {(['press', 'auto'] as const).map((mode) => (
              <button key={mode} className={`pill ${settings.bmsKeyMode === mode ? 'active' : ''}`} aria-pressed={settings.bmsKeyMode === mode} onClick={() => onChange({ bmsKeyMode: mode })}>
                {mode === 'press' ? '叩いたときに鳴らす' : '譜面どおりに自動で鳴らす'}
              </button>
            ))}
          </div>
          {VOLUMES.map(([key, label]) => (
            <label key={key} className="bms-volume">
              <span>{label} {Math.round(settings[key] * 100)}%</span>
              <input type="range" min={0} max={1} step={0.05} value={settings[key]} onChange={(e) => onChange({ [key]: Number(e.target.value) })} />
            </label>
          ))}
        </>
      )}
    </div>
  );
}
