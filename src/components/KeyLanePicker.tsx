import { ALL_KEYS, normalizeKeyLanes, usedKeys } from '../engine/keyLanes';
import type { GeneratorConfig, PlaySide } from '../engine/types';

type KeySettings = Pick<GeneratorConfig, 'keyLanes' | 'evenKeys'>;

type Shortcut = { label: string; lanes: readonly number[] };

/** 皿のある側を3鍵、反対側を4鍵にする。1P と 2P で左右が入れ替わる */
const SHORTCUTS: Record<PlaySide, readonly Shortcut[]> = {
  '1P': [
    { label: '全部', lanes: ALL_KEYS },
    { label: '左側（1〜3）', lanes: [1, 2, 3] },
    { label: '右側（4〜7）', lanes: [4, 5, 6, 7] },
  ],
  '2P': [
    { label: '全部', lanes: ALL_KEYS },
    { label: '左側（1〜4）', lanes: [1, 2, 3, 4] },
    { label: '右側（5〜7）', lanes: [5, 6, 7] },
  ],
};

interface KeyLanePickerProps {
  config: KeySettings;
  side: PlaySide;
  onLanesChange: (lanes: number[] | undefined) => void;
  onEvenChange: (even: boolean) => void;
}

export function KeyLanePicker({ config, side, onLanesChange, onEvenChange }: KeyLanePickerProps) {
  const lanes = usedKeys(config);
  const select = (next: readonly number[]) => onLanesChange(normalizeKeyLanes(next));
  return (
    <div className="key-lane-picker">
      <div className="trait-picker-title">
        使う鍵盤 <span className="panel-sub">（選んだ鍵盤だけに譜面が流れます。皿はそのまま）</span>
      </div>
      <div className="key-lane-row">
        <div className="key-lane-keys" role="group" aria-label="使う鍵盤">
          {ALL_KEYS.map((k) => {
            const active = lanes.includes(k);
            return (
              <button
                key={k}
                className={`key-lane ${k % 2 === 0 ? 'blue' : 'white'} ${active ? 'active' : ''}`}
                aria-pressed={active}
                aria-label={`${k}鍵`}
                disabled={active && lanes.length === 1}
                onClick={() => select(active ? lanes.filter((l) => l !== k) : [...lanes, k])}
              >
                {k}
              </button>
            );
          })}
        </div>
        <div className="mode-pills" role="group" aria-label="鍵盤のまとめ選択">
          {SHORTCUTS[side].map((s) => {
            const active = s.lanes.join() === lanes.join();
            return (
              <button
                key={s.label}
                className={`pill ${active ? 'active' : ''}`}
                aria-pressed={active}
                onClick={() => select(s.lanes)}
              >
                {s.label}
              </button>
            );
          })}
        </div>
        <label className="key-lane-even" title="少ない鍵盤を優先して置きます。階段やトリルなど、形の決まった配置では差が残ります">
          <input
            type="checkbox"
            checked={config.evenKeys === true}
            onChange={(e) => onEvenChange(e.target.checked)}
          />
          鍵盤ごとの量をそろえる
        </label>
      </div>
    </div>
  );
}
