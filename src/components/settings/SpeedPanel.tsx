import type { Dispatch, SetStateAction } from 'react';
import { RATE_MAX, RATE_MIN, STEP_UP_MAX } from '../../engine/limits';
import type { PlaySettings } from '../../engine/types';
import { Live } from '../../liveStore';
import type { LiveStore } from '../../liveStore';
import { InlineNumberInput } from '../InlineNumberInput';

interface SpeedPanelProps {
  greenStore: LiveStore<number>;
  settings: PlaySettings;
  setFhsMode: (nextFhs: boolean) => void;
  setSettings: Dispatch<SetStateAction<PlaySettings>>;
  handleTargetGreenChange: (nextTargetGreen: number) => void;
  updateWhiteCover: (patch: Partial<Pick<PlaySettings, 'suddenPlus' | 'suddenEnabled' | 'lift'>>) => void;
}

/** 緑数字・白数字・ハイスピード・再生倍率の設定 */
export function SpeedPanel({
  greenStore,
  settings,
  setFhsMode,
  setSettings,
  handleTargetGreenChange,
  updateWhiteCover,
}: SpeedPanelProps) {
  return (
    <div className="panel">
      <div className="panel-header">
        <h2 className="panel-title">緑数字・白数字・HS・再生倍率・集中モード</h2>
        <span className="panel-sub">FHS OFF→ON で現在緑数字(<Live store={greenStore}>{(green) => green}</Live>)固定</span>
      </div>
      <div className="inline-row" style={{ marginBottom: 12 }}>
        <label className="toggle-chip">
          <input
            type="checkbox"
            checked={settings.fhs}
            onChange={(e) => setFhsMode(e.target.checked)}
          />
          FHS
        </label>
        <span className="panel-sub">FHS鍵盤刻み:</span>
        {([0.5, 0.25] as const).map((step) => (
          <button
            key={step}
            className={`pill ${settings.hsStep === step ? 'active' : ''}`}
            style={{ padding: '3px 9px', fontSize: 12 }}
            onClick={() => setSettings((s) => ({ ...s, hsStep: step }))}
          >
            ±{step.toFixed(2)}
          </button>
        ))}
        <label className="toggle-chip" style={{ marginLeft: 8 }}>
          <input
            type="checkbox"
            checked={settings.theaterAutoOnPlay}
            onChange={(e) =>
              setSettings((s) => ({ ...s, theaterAutoOnPlay: e.target.checked }))
            }
          />
          再生中だけ自動で集中モード
        </label>
        <label className="toggle-chip" style={{ marginLeft: 8 }} title="切ると、E1（START）を押している間だけ出ます">
          <input type="checkbox" checked={settings.numbersAlways} onChange={(e) => setSettings((s) => ({ ...s, numbersAlways: e.target.checked }))} />
          白数字・緑数字をいつも出す
        </label>
      </div>

      <div className="controls-grid">
        <div className="field">
          <div className="field-head">
            <span>目標緑数字 (GREEN)</span>
            <InlineNumberInput
              value={settings.greenNumber}
              min={100}
              max={800}
              step={1}
              onChange={(v) => handleTargetGreenChange(v)}
            />
          </div>
          <input
            type="range"
            min={100}
            max={800}
            step={1}
            value={settings.greenNumber}
            onChange={(e) => handleTargetGreenChange(Number(e.target.value))}
          />
        </div>
        <div className="field">
          <div className="field-head">
            <span>再生倍率（{RATE_MIN.toFixed(2)}x〜{RATE_MAX.toFixed(2)}x）</span>
            <InlineNumberInput
              value={settings.playbackRate}
              min={RATE_MIN}
              max={RATE_MAX}
              step={0.05}
              decimals={2}
              unit="x"
              onChange={(v) => setSettings((s) => ({ ...s, playbackRate: v }))}
            />
          </div>
          <input
            type="range"
            min={RATE_MIN}
            max={RATE_MAX}
            step={0.05}
            value={settings.playbackRate}
            onChange={(e) =>
              setSettings((s) => ({ ...s, playbackRate: Number(e.target.value) }))
            }
          />
        </div>
        <div className="field">
          <div className="field-head">
            <label className="toggle-chip">
              <input
                type="checkbox"
                checked={settings.suddenEnabled}
                onChange={(e) =>
                  updateWhiteCover({ suddenEnabled: e.target.checked })
                }
              />
              SUDDEN+
            </label>
            <InlineNumberInput
              value={settings.suddenPlus}
              min={0}
              max={850}
              step={5}
              onChange={(v) => updateWhiteCover({ suddenPlus: v })}
            />
          </div>
          <input
            type="range"
            min={0}
            max={850}
            step={5}
            value={settings.suddenPlus}
            onChange={(e) =>
              updateWhiteCover({ suddenPlus: Number(e.target.value) })
            }
          />
        </div>
        <div className="field">
          <div className="field-head">
            <span>LIFT</span>
            <InlineNumberInput
              value={settings.lift}
              min={0}
              max={500}
              step={5}
              onChange={(v) => updateWhiteCover({ lift: v })}
            />
          </div>
          <input
            type="range"
            min={0}
            max={500}
            step={5}
            value={settings.lift}
            onChange={(e) => updateWhiteCover({ lift: Number(e.target.value) })}
          />
        </div>
        <div className="field">
          <div className="field-head">
            <span>キービームの長さ</span>
            <InlineNumberInput
              value={settings.keyBeamLength}
              min={0}
              max={100}
              step={5}
              unit="%"
              onChange={(v) => setSettings((s) => ({ ...s, keyBeamLength: v }))}
            />
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={settings.keyBeamLength}
            onChange={(e) =>
              setSettings((s) => ({ ...s, keyBeamLength: Number(e.target.value) }))
            }
          />
        </div>
        <div className="field">
          <div className="field-head">
            <span>スタート準備時間（ワンテンポ）</span>
            <InlineNumberInput
              value={settings.startDelaySec}
              min={0}
              max={4}
              step={0.5}
              decimals={1}
              unit="秒"
              onChange={(v) => setSettings((s) => ({ ...s, startDelaySec: v }))}
            />
          </div>
          <input
            type="range"
            min={0}
            max={4}
            step={0.5}
            value={settings.startDelaySec}
            onChange={(e) =>
              setSettings((s) => ({ ...s, startDelaySec: Number(e.target.value) }))
            }
          />
        </div>
      </div>

      <div className="sub-options">
        <label className="toggle-chip">
          <input
            type="checkbox"
            checked={settings.autoStepUpEnabled}
            onChange={(e) =>
              setSettings((s) => ({ ...s, autoStepUpEnabled: e.target.checked }))
            }
          />
          自動ステップアップ（限界突破ドリル）
        </label>
        {([8, 16] as const).map((m) => (
          <button
            key={m}
            className={`pill ${settings.autoStepUpMeasures === m ? 'active' : ''}`}
            style={{ padding: '3px 9px', fontSize: 12 }}
            onClick={() => setSettings((s) => ({ ...s, autoStepUpMeasures: m }))}
          >
            {m}小節ごと
          </button>
        ))}
        <span className="panel-sub">加速幅: +</span>
        <InlineNumberInput
          value={settings.autoStepUpDelta}
          min={0.02}
          max={0.15}
          step={0.01}
          decimals={2}
          width={58}
          unit="x"
          onChange={(v) => setSettings((s) => ({ ...s, autoStepUpDelta: v }))}
        />
        <span className="panel-sub">（上限 {STEP_UP_MAX.toFixed(2)}x）</span>
      </div>
    </div>
  );
}
