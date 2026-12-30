import type { Dispatch, SetStateAction } from 'react';
import { JUDGE_OFFSET_MAX, JUDGE_OFFSET_MIN } from '../../engine/limits';
import type { PlaySettings, TimingDiagnosticsSnapshot } from '../../engine/types';
import { Live } from '../../liveStore';
import type { LiveStore } from '../../liveStore';
import { input } from '../../platform/input';
import { InlineNumberInput } from '../InlineNumberInput';

interface SyncPanelProps {
  handleOpenCalibration: () => void;
  settings: PlaySettings;
  setSettings: Dispatch<SetStateAction<PlaySettings>>;
  diagnosticsStore: LiveStore<TimingDiagnosticsSnapshot>;
}

/** 音と判定のずれの補正 */
export function SyncPanel({
  handleOpenCalibration,
  settings,
  setSettings,
  diagnosticsStore,
}: SyncPanelProps) {
  return (
    <div className="panel">
      <div className="panel-header">
        <h2 className="panel-title">同期・出力遅延補正 ＆ オフセット校正</h2>
        <button className="btn btn-sm btn-primary" onClick={handleOpenCalibration}>
          オフセット校正ウィザードを開く
        </button>
      </div>

      <div className="inline-row" style={{ marginBottom: 10 }}>
        <label className="toggle-chip">
          <input
            type="checkbox"
            checked={settings.autoLatencyCompensation}
            onChange={(e) =>
              setSettings((s) => ({
                ...s,
                autoLatencyCompensation: e.target.checked,
              }))
            }
          />
          音声出力遅延の自動補正（ClockMap / getOutputTimestamp）
        </label>
      </div>

      <div className="field">
        <div className="field-head">
          <span>判定オフセット（打鍵タイミング補正：＋遅め / −早め）</span>
          <InlineNumberInput
            value={settings.judgeOffsetMs}
            min={JUDGE_OFFSET_MIN}
            max={JUDGE_OFFSET_MAX}
            step={1}
            unit="ms"
            onChange={(v) => setSettings((s) => ({ ...s, judgeOffsetMs: v }))}
          />
        </div>
        <input
          type="range"
          min={JUDGE_OFFSET_MIN}
          max={JUDGE_OFFSET_MAX}
          step={1}
          value={settings.judgeOffsetMs}
          onChange={(e) =>
            setSettings((s) => ({ ...s, judgeOffsetMs: Number(e.target.value) }))
          }
        />
      </div>

      <Live store={diagnosticsStore}>{(timingDiagnostics) => (
      <div className="diag-box">
        <div>
          <span className="panel-sub">同期クロック状態：</span>
          <span className="mono-accent">
            {timingDiagnostics.clockMode === 'outputTimestamp'
              ? `getOutputTimestamp 稼働中（推定遅延 ${timingDiagnostics.outputLatencyMs.toFixed(1)} ms）`
              : timingDiagnostics.clockMode === 'latencyFallback'
                ? `outputLatency フォールバック（推定遅延 ${timingDiagnostics.outputLatencyMs.toFixed(1)} ms）`
                : '再生開始後に自動計測されます'}
          </span>
        </div>
        <div>
          <span className="panel-sub">表示更新・入力記録：</span>
          <span className="mono-accent">
            約 {timingDiagnostics.estimatedHz} Hz（{timingDiagnostics.medianFrameMs.toFixed(1)} ms/frame） ／ 記録打鍵 {timingDiagnostics.recordedPressCount} 回
          </span>
        </div>
        {timingDiagnostics.isLowRefreshWarning && !input.exact && (
          <div className="status-wait">
            ※ 60Hz帯環境では Gamepad API の入力取得間隔が約 16.7ms（PGREAT判定幅と同程度）に量子化されます。可能であれば 120Hz 以上のモニター表示を推奨します。
          </div>
        )}
      </div>
      )}</Live>
    </div>
  );
}
