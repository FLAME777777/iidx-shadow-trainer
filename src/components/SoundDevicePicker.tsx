import { useSyncExternalStore } from 'react';
import { soundDevice } from '../platform/sound';
import type { SoundDevice, SoundMode } from '../platform/sound';

const MODES: [SoundMode, string, string][] = [
  ['shared', '共有', 'ほかのアプリの音と一緒に鳴ります。'],
  ['exclusive', '排他', '叩いてから鳴るまでが短くなります。使っている間は、ほかのアプリの音が出ません。'],
];

/** 音の出し方を選ぶ。選べない端末では出さない */
export function SoundDevicePicker() {
  const device = soundDevice();
  return device && <Picker device={device} />;
}

function Picker({ device }: { device: SoundDevice }) {
  const { wanted, mode, name, pressMs, error } = useSyncExternalStore(device.subscribe, device.state);
  return (
    <div className="bms-sound">
      <div className="inline-row" role="group" aria-label="音の出し方">
        {MODES.map(([key, label]) => (
          <button key={key} className={`pill ${wanted === key ? 'active' : ''}`} aria-pressed={wanted === key} onClick={() => device.setMode(key)}>
            {label}
          </button>
        ))}
      </div>
      <p className="hint-text">{MODES.find(([key]) => key === wanted)![2]}</p>
      <p className="hint-text">
        出力先: {name || 'なし'}
        {pressMs !== null && `／叩いてから鳴るまで 約${pressMs.toFixed(0)}ms`}
      </p>
      {error === null && mode !== wanted && <p className="error-text">この機器では排他を使えなかったので、共有で鳴らしています。</p>}
      {error !== null && <p className="error-text">音を出せません。出力先をつなぐと、自動で鳴るようになります。（{error}）</p>}
    </div>
  );
}
