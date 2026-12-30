import type { Dispatch, RefObject, SetStateAction } from 'react';
import type { HandclapEngine } from '../../engine/audio';
import type { KeySoundPreset, PlaySettings, ScratchSoundPreset } from '../../engine/types';
import { BmsSoundSettings } from '../BmsSoundSettings';
import { FilePick } from '../FilePick';
import { SoundDevicePicker } from '../SoundDevicePicker';
import { InlineNumberInput } from '../InlineNumberInput';

interface SoundPanelProps {
  settings: PlaySettings;
  setSettings: Dispatch<SetStateAction<PlaySettings>>;
  customKeyFileName: string | null;
  handleImportAudio: (kind: 'key' | 'scratch', file: File) => Promise<void>;
  audioRef: RefObject<HandclapEngine | null>;
  handleDeleteCustomAudio: (kind: 'key' | 'scratch') => Promise<void>;
  customScratchFileName: string | null;
  audioError: string | null;
}

/** 手拍子と皿の音の設定 */
export function SoundPanel({
  settings,
  setSettings,
  customKeyFileName,
  handleImportAudio,
  audioRef,
  handleDeleteCustomAudio,
  customScratchFileName,
  audioError,
}: SoundPanelProps) {
  return (
    <div className="panel">
      <div className="panel-header">
        <h2 className="panel-title">サウンド設定（カスタム音源は保存される）</h2>
      </div>
      <SoundDevicePicker />
      <div className="sound-row">
        <label className="toggle-chip">
          <input
            type="checkbox"
            checked={settings.keySoundEnabled}
            onChange={(e) =>
              setSettings((s) => ({ ...s, keySoundEnabled: e.target.checked }))
            }
          />
          ノーツ音
        </label>
        <div className="inline-row">
          <select
            className="select-input"
            value={settings.keySoundPreset}
            onChange={(e) =>
              setSettings((s) => ({
                ...s,
                keySoundPreset: e.target.value as KeySoundPreset,
              }))
            }
          >
            <option value="light-click">軽めクリック</option>
            <option value="crisp-clap">ハンドクラップ</option>
            <option value="wood-tick">木音ティック</option>
            {customKeyFileName && (
              <option value="custom">カスタム: {customKeyFileName}</option>
            )}
          </select>
          <FilePick focusable label="読込" accept="audio/*" onPick={([file]) => void handleImportAudio('key', file)} />
          <button
            className="btn btn-sm"
            onClick={() => audioRef.current?.playPreview('key')}
          >
            試聴
          </button>
          {customKeyFileName && (
            <button
              className="btn btn-sm btn-danger"
              onClick={() => void handleDeleteCustomAudio('key')}
            >
              削除
            </button>
          )}
        </div>
      </div>

      <div className="sound-row">
        <label className="toggle-chip">
          <input
            type="checkbox"
            checked={settings.scratchSoundEnabled}
            onChange={(e) =>
              setSettings((s) => ({ ...s, scratchSoundEnabled: e.target.checked }))
            }
          />
          皿音
        </label>
        <div className="inline-row">
          <select
            className="select-input"
            value={settings.scratchSoundPreset}
            onChange={(e) =>
              setSettings((s) => ({
                ...s,
                scratchSoundPreset: e.target.value as ScratchSoundPreset,
              }))
            }
          >
            <option value="deep-perc">低めパーカッション</option>
            <option value="vinyl-zip">スクラッチ風ジップ</option>
            <option value="low-thud">低音アタック</option>
            {customScratchFileName && (
              <option value="custom">カスタム: {customScratchFileName}</option>
            )}
          </select>
          <FilePick focusable label="読込" accept="audio/*" onPick={([file]) => void handleImportAudio('scratch', file)} />
          <button
            className="btn btn-sm"
            onClick={() => audioRef.current?.playPreview('scratch')}
          >
            試聴
          </button>
          {customScratchFileName && (
            <button
              className="btn btn-sm btn-danger"
              onClick={() => void handleDeleteCustomAudio('scratch')}
            >
              削除
            </button>
          )}
        </div>
      </div>

      <h3 className="analysis-sub">BMS の音</h3>
      <BmsSoundSettings settings={settings} onChange={(patch) => setSettings((s) => ({ ...s, ...patch }))} />

      {audioError && <div className="error-text">{audioError}</div>}

      <div className="controls-grid" style={{ marginTop: 12 }}>
        <div className="field">
          <div className="field-head">
            <span>全体音量</span>
            <InlineNumberInput
              value={Math.round(settings.handclapVolume * 100)}
              min={0}
              max={100}
              step={5}
              unit="%"
              onChange={(v) =>
                setSettings((s) => ({
                  ...s,
                  handclapVolume: Number((v / 100).toFixed(2)),
                }))
              }
            />
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={settings.handclapVolume}
            onChange={(e) =>
              setSettings((s) => ({ ...s, handclapVolume: Number(e.target.value) }))
            }
          />
        </div>
        <div className="field">
          <div className="field-head">
            <span>音声オフセット補正（再生音ズレ）</span>
            <InlineNumberInput
              value={settings.audioOffsetMs}
              min={-100}
              max={100}
              step={1}
              unit="ms"
              onChange={(v) => setSettings((s) => ({ ...s, audioOffsetMs: v }))}
            />
          </div>
          <input
            type="range"
            min={-100}
            max={100}
            step={1}
            value={settings.audioOffsetMs}
            onChange={(e) =>
              setSettings((s) => ({ ...s, audioOffsetMs: Number(e.target.value) }))
            }
          />
        </div>
      </div>
    </div>
  );
}
