import { BUTTON_GUIDE, BUTTON_NAMES } from '../app/keyGuide';
import type { Button } from '../app/keyGuide';
import type { CaptureTarget, ControllerMapping } from '../engine/types';
import type { GamepadDebugSnapshot } from '../engine/gamepad';
import type { KeyboardMapping } from '../engine/keyboard';
import type { PlaySide } from '../engine/types';
import { KeyboardPanel } from './KeyboardPanel';

interface ControllerModalProps {
  mapping: ControllerMapping;
  snapshot: GamepadDebugSnapshot;
  captureTarget: CaptureTarget;
  keyboard: KeyboardMapping;
  side: PlaySide;
  onUpdateKeyboard: (next: KeyboardMapping) => void;
  onStartCapture: (target: Exclude<CaptureTarget, null>) => void;
  onCancelCapture: () => void;
  onUpdateMapping: (next: ControllerMapping) => void;
  onResetDefault: () => void;
  onClose: () => void;
}

const KEY_ITEMS: { target: Exclude<CaptureTarget, null>; label: string; idx: number }[] = [
  { target: 'key1', label: '1鍵 (白)', idx: 0 },
  { target: 'key2', label: '2鍵 (青)', idx: 1 },
  { target: 'key3', label: '3鍵 (白)', idx: 2 },
  { target: 'key4', label: '4鍵 (青)', idx: 3 },
  { target: 'key5', label: '5鍵 (白)', idx: 4 },
  { target: 'key6', label: '6鍵 (青)', idx: 5 },
  { target: 'key7', label: '7鍵 (白)', idx: 6 },
];

const BUTTONS: readonly Button[] = ['e1', 'e2', 'e3', 'e4'];

export function ControllerModal({
  mapping,
  snapshot,
  captureTarget,
  keyboard,
  side,
  onUpdateKeyboard,
  onStartCapture,
  onCancelCapture,
  onUpdateMapping,
  onResetDefault,
  onClose,
}: ControllerModalProps) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 className="panel-title">コントローラー・キーボード設定</h2>
            <div className="panel-sub" style={{ marginTop: 4 }}>
              接続状態:{' '}
              {snapshot.name ? (
                <span className="status-ok">{snapshot.name}</span>
              ) : (
                <span className="status-wait">
                  未検出（USB接続後、コントローラーのどれか1つボタンを押してください）
                </span>
              )}
            </div>
          </div>
          <button className="btn btn-sm" onClick={onClose}>
            閉じる
          </button>
        </div>

        {/* リアルタイム入力モニター */}
        <div className="monitor-box">
          <div>
            <span className="panel-sub">押下中のボタン番号: </span>
            <span className="mono-accent">
              {snapshot.pressedButtons.length > 0 ? snapshot.pressedButtons.join(', ') : 'なし'}
            </span>
          </div>
          <div>
            <span className="panel-sub">アナログ軸値: </span>
            <span className="mono-accent">
              {snapshot.axes.length > 0
                ? snapshot.axes.map((v, i) => `Axis${i}:${v.toFixed(2)}`).join(' / ')
                : 'なし'}
            </span>
          </div>
        </div>

        {captureTarget && (
          <div className="capture-banner">
            <span>
              {captureTarget === 'scratchAxis'
                ? 'スクラッチ（ターンテーブル）を回してください...'
                : `「${captureTarget in BUTTON_NAMES ? BUTTON_NAMES[captureTarget as Button] : `${captureTarget.slice(3)}鍵`}」に割り当てたいボタンを押してください...`}
            </span>
            <button className="btn btn-sm" onClick={onCancelCapture}>
              キャンセル
            </button>
          </div>
        )}

        <div className="config-columns">
          {/* 鍵盤 1〜7 + 皿 */}
          <div>
            <h3 className="config-subhead">鍵盤 ＆ ターンテーブル</h3>
            <div className="bind-list">
              {KEY_ITEMS.map((item) => (
                <div key={item.target} className="bind-row">
                  <span>{item.label}</span>
                  <div className="inline-row">
                    <span className="bind-code">Button {mapping.keys[item.idx]}</span>
                    <button
                      className={`btn btn-sm ${captureTarget === item.target ? 'btn-primary' : ''}`}
                      onClick={() => onStartCapture(item.target)}
                    >
                      {captureTarget === item.target ? '入力待ち' : '設定'}
                    </button>
                  </div>
                </div>
              ))}

              <div className="bind-row">
                <span>ターンテーブル (皿)</span>
                <div className="inline-row">
                  <span className="bind-code">Axis {mapping.scratchAxis}</span>
                  <button
                    className={`btn btn-sm ${captureTarget === 'scratchAxis' ? 'btn-primary' : ''}`}
                    onClick={() => onStartCapture('scratchAxis')}
                  >
                    {captureTarget === 'scratchAxis' ? '回転待ち' : '回して設定'}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* E1〜E4 + 皿感度 */}
          <div>
            <h3 className="config-subhead">START・SELECT とほかのボタン</h3>
            <div className="bind-list">
              {BUTTONS.map((button) => (
                <div key={button} className="bind-row">
                  <div>
                    <div>{BUTTON_NAMES[button]}（{button.toUpperCase()}）</div>
                    {BUTTON_GUIDE[button].map((g) => <div key={g.when} className="bind-desc"><b>{g.when}</b>　{g.text}</div>)}
                  </div>
                  <div className="inline-row">
                    <span className="bind-code">Button {mapping[button]}</span>
                    <button
                      className={`btn btn-sm ${captureTarget === button ? 'btn-primary' : ''}`}
                      onClick={() => onStartCapture(button)}
                    >
                      {captureTarget === button ? '入力待ち' : '設定'}
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="field" style={{ marginTop: 14 }}>
              <div className="field-head">
                <span>皿の SUD+/LIFT 調整感度</span>
                <span className="field-val">{mapping.scratchSensitivity}</span>
              </div>
              <input
                type="range"
                min={60}
                max={400}
                step={10}
                value={mapping.scratchSensitivity}
                onChange={(e) =>
                  onUpdateMapping({ ...mapping, scratchSensitivity: Number(e.target.value) })
                }
              />
            </div>

            <label className="toggle-chip" style={{ marginTop: 10 }}>
              <input
                type="checkbox"
                checked={mapping.scratchInvert}
                onChange={(e) =>
                  onUpdateMapping({ ...mapping, scratchInvert: e.target.checked })
                }
              />
              皿の増減方向を反転する
            </label>
          </div>
        </div>

        <KeyboardPanel mapping={keyboard} side={side} connected={snapshot.name !== null} onChange={onUpdateKeyboard} />

        <div className="modal-footer">
          <span />
          <div className="inline-row">
            <button className="btn btn-sm" onClick={onResetDefault}>
              標準割り当てに戻す
            </button>
            <button className="btn btn-primary btn-sm" onClick={onClose}>
              完了
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}