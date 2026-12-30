import { useEffect, useState } from 'react';
import { DEFAULT_KEYBOARD, bindKey, canBind, codeName } from '../engine/keyboard';
import type { KeyboardMapping } from '../engine/keyboard';
import type { PlaySide } from '../engine/types';
import { input } from '../platform/input';
import type { KeyPress } from '../platform/input';

const LABELS = ['1鍵', '2鍵', '3鍵', '4鍵', '5鍵', '6鍵', '7鍵', '皿', '皿（逆回転）'];

interface KeyboardPanelProps {
  mapping: KeyboardMapping;
  side: PlaySide;
  connected: boolean;
  onChange: (next: KeyboardMapping) => void;
}

/** キーボードの割り当て。今のプレイサイドの分を出す */
export function KeyboardPanel({ mapping, side, connected, onChange }: KeyboardPanelProps) {
  const [waiting, setWaiting] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    if (waiting === null) return;
    const onKeyDown = (e: KeyPress) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.code === 'Escape') return setWaiting(null);
      if (!canBind(e.code)) return setMessage(`${codeName(e.code)} は、再生や設定の操作に使うので割り当てられません`);
      setMessage(null);
      setWaiting(null);
      onChange(bindKey(mapping, side, waiting, e.code));
    };
    // 画面の操作より先に受け取る
    return input.listenKeys({ down: onKeyDown, first: true });
  }, [waiting, mapping, side, onChange]);
  const { keys, scratch } = mapping.sides[side];
  return (
    <div>
      <h3 className="config-subhead">キーボード（{side} 側）</h3>
      <p className="panel-sub">
        {connected && !mapping.always ? 'コントローラーをつないでいる間は、キーボードの鍵盤は休みます。' : '今、キーボードで遊べます。'}
        プレイサイドを変えると、もう片方の割り当てになります。
      </p>
      <div className="key-binds">
        {[...keys, ...scratch].map((code, i) => (
          <button key={LABELS[i]} className={`btn btn-sm ${waiting === i ? 'btn-primary' : ''}`} onClick={() => setWaiting(waiting === i ? null : i)}>
            <small>{LABELS[i]}</small>
            <strong>{waiting === i ? '押してください' : codeName(code)}</strong>
          </button>
        ))}
      </div>
      {message && <p className="error-text" role="alert">{message}</p>}
      <div className="inline-row">
        <label className="toggle-chip">
          <input type="checkbox" checked={mapping.always} onChange={(e) => onChange({ ...mapping, always: e.target.checked })} />
          コントローラーをつないでいる間も、キーボードを使う
        </label>
        <button className="btn btn-sm" onClick={() => onChange(DEFAULT_KEYBOARD)}>キーボードを標準に戻す</button>
      </div>
      <p className="panel-sub">
        Space: 再生・停止 ／ Enter 2回: SUD+ の入り切り ／ Enter＋鍵盤: ハイスピード ／ Enter＋上下: カバーの高さ ／ Enter＋BackSpace: FHS。
        <br />止まっているときの設定　Tab: 開く・閉じる（長押しは押している間だけ） ／ BackSpace: 開いている間はカテゴリを送る ／ 「基本」では鍵盤のキーで変える。
        <br />画面の移動（選曲・難しさ・始める前・リザルト）　次へ: 白鍵のキーか Enter ／ 戻る: 黒鍵のキーか Esc・BackSpace ／ 選ぶ: 上下。始める前の画面では、Enter は E1 の代わりなので、Space か白鍵のキーで始めます。リザルトでは、白鍵のキーで始める前の画面、黒鍵のキーで難しさを選ぶ画面に戻ります。
        <br />Shift を続けて押すと Windows の「固定キー機能」の確認が出ます。Windows の設定で切るか、皿を別のキーにしてください。
        キーボードによっては、同時に押せる数に限りがあります。
      </p>
    </div>
  );
}
