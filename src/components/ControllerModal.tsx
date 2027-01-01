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

const E_ITEMS: {
  target: 'e1' | 'e2' | 'e3' | 'e4';
  label: string;
  desc: string;
}[] = [
  { target: 'e1', label: 'E1 (START相当)', desc: '停止中: 押している間、オプション（E2 と同時で、もう1枚） / プレイ中 連打: SUD+・+皿: 高さ・+E2: FHS（長押しで曲を終わらせる） / 最後のノーツの後: リザルトへ / STAGE FAILED の間: 違う配置でもう一度' },
  { target: 'e2', label: 'E2 (EFFECT相当)', desc: '停止中: 押している間、アシストのオプション / プレイ中: E1またはE4と同時押しで FHS 切替、E1と長押しで曲を終わらせる / 最後のノーツの後: リザルトへ / STAGE FAILED の間: 同じ配置でもう一度' },
  { target: 'e3', label: 'E3 (VEFX相当)', desc: '停止中: 譜面のスタート / 始まる前の空白: 取りやめる' },
  { target: 'e4', label: 'E4 (プレイ中E1)', desc: 'プレイ中: E1と同等 / 停止中: 新譜面生成' },
];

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
                : `「${captureTarget.toUpperCase()}」に割り当てたいボタンを押してください...`}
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
            <h3 className="config-subhead">E1〜E4（INFINITAS準拠操作）</h3>
            <div className="bind-list">
              {E_ITEMS.map((item) => (
                <div key={item.target} className="bind-row">
                  <div>
                    <div>{item.label}</div>
                    <div className="bind-desc">{item.desc}</div>
                  </div>
                  <div className="inline-row">
                    <span className="bind-code">Button {mapping[item.target]}</span>
                    <button
                      className={`btn btn-sm ${captureTarget === item.target ? 'btn-primary' : ''}`}
                      onClick={() => onStartCapture(item.target)}
                    >
                      {captureTarget === item.target ? '入力待ち' : '設定'}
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