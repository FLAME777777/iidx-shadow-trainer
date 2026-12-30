import type { Dispatch, SetStateAction } from 'react';
import { LANE_PCT, LANE_PRESETS, clampLanePct } from '../../engine/lanePresets';
import type { PlaySettings } from '../../engine/types';
import { InlineNumberInput } from '../InlineNumberInput';

interface LanePanelProps {
  settings: PlaySettings;
  setSettings: Dispatch<SetStateAction<PlaySettings>>;
  /** 再生中 */
  locked: boolean;
}

/** レーンの大きさ */
export function LanePanel({ settings, setSettings, locked }: LanePanelProps) {
  const current = LANE_PRESETS.find((p) => p.id === settings.lanePreset)!;
  return (
    <div className="panel">
      <div className="panel-header">
        <h2 className="panel-title">レーンの大きさ</h2>
        {locked && <span className="panel-sub">再生中は変えられません</span>}
      </div>
      <div className="mode-pills" role="group" aria-label="レーンの大きさ">
        {LANE_PRESETS.map(({ id, label }) => (
          <button
            key={id}
            className={`pill ${settings.lanePreset === id ? 'active' : ''}`}
            aria-pressed={settings.lanePreset === id}
            disabled={locked}
            onClick={() => setSettings((s) => ({ ...s, lanePreset: id }))}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="inline-row">
        <span className="panel-sub">{current.note}</span>
        {settings.lanePreset === 'custom' && !locked && (
          <>
            <span>画面の幅の</span>
            <InlineNumberInput
              value={settings.laneWidthPct}
              min={LANE_PCT.min}
              max={LANE_PCT.max}
              step={0.1}
              decimals={1}
              onChange={(v) => setSettings((s) => ({ ...s, laneWidthPct: clampLanePct(v) }))}
            />
            <span>%</span>
          </>
        )}
      </div>
    </div>
  );
}
