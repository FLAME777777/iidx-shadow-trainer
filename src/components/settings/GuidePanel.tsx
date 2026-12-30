import type { Dispatch, SetStateAction } from 'react';
import type { PlaySettings } from '../../engine/types';
import { InlineNumberInput } from '../InlineNumberInput';

interface GuidePanelProps {
  settings: PlaySettings;
  setSettings: Dispatch<SetStateAction<PlaySettings>>;
}

/** 拍の音の設定 */
export function GuidePanel({
  settings,
  setSettings,
}: GuidePanelProps) {
  return (
    <div className="panel">
      <div className="panel-header">
        <h2 className="panel-title">拍ガイド音（メトロノーム・ソフラン/倍率追従）</h2>
        <label className="toggle-chip">
          <input
            type="checkbox"
            checked={settings.metronomeEnabled}
            onChange={(e) =>
              setSettings((s) => ({ ...s, metronomeEnabled: e.target.checked }))
            }
          />
          拍ガイド ON
        </label>
      </div>
      <div className="controls-grid">
        <div className="field">
          <div className="field-head">
            <span>4分 表拍（小節頭アクセント付）</span>
            <InlineNumberInput
              value={Math.round(settings.metronomeQuarterVolume * 100)}
              min={0}
              max={100}
              step={5}
              unit="%"
              disabled={!settings.metronomeEnabled}
              onChange={(v) =>
                setSettings((s) => ({
                  ...s,
                  metronomeQuarterVolume: Number((v / 100).toFixed(2)),
                }))
              }
            />
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            disabled={!settings.metronomeEnabled}
            value={settings.metronomeQuarterVolume}
            onChange={(e) =>
              setSettings((s) => ({
                ...s,
                metronomeQuarterVolume: Number(e.target.value),
              }))
            }
          />
        </div>
        <div className="field">
          <div className="field-head">
            <span>8分 裏拍（表と表の間）</span>
            <InlineNumberInput
              value={Math.round(settings.metronomeEighthVolume * 100)}
              min={0}
              max={100}
              step={5}
              unit="%"
              disabled={!settings.metronomeEnabled}
              onChange={(v) =>
                setSettings((s) => ({
                  ...s,
                  metronomeEighthVolume: Number((v / 100).toFixed(2)),
                }))
              }
            />
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            disabled={!settings.metronomeEnabled}
            value={settings.metronomeEighthVolume}
            onChange={(e) =>
              setSettings((s) => ({
                ...s,
                metronomeEighthVolume: Number(e.target.value),
              }))
            }
          />
        </div>
        <div className="field" style={{ gridColumn: '1 / -1' }}>
          <div className="field-head">
            <span>16分 裏拍（細かいガイド音）</span>
            <InlineNumberInput
              value={Math.round(settings.metronomeOffbeatVolume * 100)}
              min={0}
              max={100}
              step={5}
              unit="%"
              disabled={!settings.metronomeEnabled}
              onChange={(v) =>
                setSettings((s) => ({
                  ...s,
                  metronomeOffbeatVolume: Number((v / 100).toFixed(2)),
                }))
              }
            />
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            disabled={!settings.metronomeEnabled}
            value={settings.metronomeOffbeatVolume}
            onChange={(e) =>
              setSettings((s) => ({
                ...s,
                metronomeOffbeatVolume: Number(e.target.value),
              }))
            }
          />
        </div>
      </div>
    </div>
  );
}
