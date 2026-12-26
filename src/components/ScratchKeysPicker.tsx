import { DEFAULT_SCRATCH_OVERLAP, scratchKeyGroup } from '../engine/scratchKeys';
import type { ScratchKeyStats } from '../engine/scratchKeys';
import type { GeneratorConfig, PlaySide } from '../engine/types';

export type ScratchKeysSetting = Pick<GeneratorConfig, 'scratchKeys' | 'scratchOverlap'>;

const OVERLAPS = [
  { value: 0.3, label: '少なめ' },
  { value: DEFAULT_SCRATCH_OVERLAP, label: 'ふつう' },
  { value: 1, label: 'すべて' },
];

interface ScratchKeysPickerProps {
  config: Pick<GeneratorConfig, 'keyLanes' | 'scratchKeys' | 'scratchOverlap'>;
  side: PlaySide;
  stats: ScratchKeyStats;
  onChange: (next: ScratchKeysSetting) => void;
}

/** 皿と同時に来る鍵盤の選択。皿の取り方には触れない。 */
export function ScratchKeysPicker({ config, side, stats, onChange }: ScratchKeysPickerProps) {
  const { scratchKeys, scratchOverlap = DEFAULT_SCRATCH_OVERLAP } = config;
  const near = side === '1P' ? 'left' : 'right';
  const far = side === '1P' ? 'right' : 'left';
  const lanes = (key: 'left' | 'right') => scratchKeyGroup({ ...config, scratchKeys: key }).join('・');
  const choices = [
    { key: undefined, label: 'おまかせ' },
    { key: near, label: `皿に近い側（${lanes(near)}）` },
    { key: far, label: `皿から遠い側（${lanes(far)}）` },
    { key: 'chord', label: '同時押し（2鍵以上）' },
  ] as const;
  return (
    <>
      <span className="trait-variant" role="group" aria-label="皿と同時に来る鍵盤">
        <span className="panel-sub">皿と同時の鍵盤:</span>
        {choices.map(({ key, label }) => (
          <button
            key={label}
            className={`pill ${scratchKeys === key ? 'active' : ''}`}
            aria-pressed={scratchKeys === key}
            onClick={() =>
              onChange(key ? { scratchKeys: key, scratchOverlap } : { scratchKeys: undefined, scratchOverlap: undefined })
            }
          >
            {label}
          </button>
        ))}
      </span>
      {scratchKeys && (
        <span className="trait-variant" role="group" aria-label="鍵盤を重ねる皿の量">
          <span className="panel-sub">鍵盤を重ねる皿:</span>
          {OVERLAPS.map(({ value, label }) => (
            <button
              key={value}
              className={`pill ${scratchOverlap === value ? 'active' : ''}`}
              aria-pressed={scratchOverlap === value}
              onClick={() => onChange({ scratchKeys, scratchOverlap: value })}
            >
              {label}
            </button>
          ))}
          {stats.scratches > 0 && (
            <span className="panel-sub">この譜面では皿の{Math.round(stats.overlap * 100)}%</span>
          )}
        </span>
      )}
    </>
  );
}
