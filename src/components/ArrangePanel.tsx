import { THIN_SHARES, isReduced } from '../engine/arrange';
import { normalizeKeyLanes, usedKeys } from '../engine/keyLanes';
import type { ArrangeConfig, GeneratorConfig, PlaySide } from '../engine/types';
import { SHORTCUTS } from './keyShortcuts';

const THIN_STEPS = [1, 2, 3, undefined] as const;
const SYMMETRIES = [
  { value: undefined, label: 'なし' },
  { value: 'on', label: '左右対称' },
  { value: 'alternate', label: '4小節ごとに切り替え' },
] as const;

interface ArrangePanelProps {
  config: Pick<GeneratorConfig, 'keyLanes' | 'arrange' | 'infinite'>;
  side: PlaySide;
  /** くり返し中の区間（1始まりの小節番号） */
  section: { start: number; end: number } | null;
  onChange: (next: ArrangeConfig | undefined) => void;
  onSelectSection: () => void;
  onClearSection: () => void;
  onReplace: () => void;
}

/** できあがった譜面を、練習用に減らしたり形を変えたりする。 */
export function ArrangePanel({
  config,
  side,
  section,
  onChange,
  onSelectSection,
  onClearSection,
  onReplace,
}: ArrangePanelProps) {
  const { arrange = {} } = config;
  const keys = usedKeys(config);
  const patch = (next: ArrangeConfig) => {
    const entries = Object.entries({ ...arrange, ...next }).filter(([, v]) => v !== undefined);
    onChange(entries.length > 0 ? (Object.fromEntries(entries) as ArrangeConfig) : undefined);
  };
  const shift = (arrange.shift ?? 0) % keys.length;
  const keep = (arrange.keepLanes ?? keys).filter((k) => keys.includes(k)).join() || keys.join();
  const keepChoices = [
    ...SHORTCUTS[side],
    { label: '白鍵だけ', lanes: [1, 3, 5, 7] },
    { label: '青鍵だけ', lanes: [2, 4, 6] },
  ].map(({ label, lanes }) => ({ label, lanes: lanes.filter((l) => keys.includes(l)) }));

  return (
    <details className="recipe-details arrange-panel">
      <summary>
        分解・変形（できた譜面を練習用に変える）
        {config.arrange && <span className="arrange-badge">使用中</span>}
      </summary>
      {!config.infinite && (
        <div className="trait-variant" role="group" aria-label="練習する区間">
          <span className="panel-sub">練習する区間:</span>
          <button className="pill" onClick={onSelectSection}>
            最も密度の高い4小節をくり返す
          </button>
          {section && (
            <>
              <button className="pill" onClick={onClearSection}>
                くり返しをやめる
              </button>
              <span className="panel-sub">
                #{section.start}〜#{section.end} をくり返し中
              </span>
            </>
          )}
        </div>
      )}
      <div className="trait-variant" role="group" aria-label="鍵盤の量">
        <span className="panel-sub">鍵盤の量:</span>
        {THIN_STEPS.map((step) => (
          <button
            key={step ?? 'full'}
            className={`pill ${arrange.thin === step ? 'active' : ''}`}
            aria-pressed={arrange.thin === step}
            onClick={() => patch({ thin: step })}
          >
            {step ? `段階${step}（約${Math.round(THIN_SHARES[step] * 100)}%）` : '元の量'}
          </button>
        ))}
      </div>
      <div className="trait-variant" role="group" aria-label="残す鍵盤">
        <span className="panel-sub">残す鍵盤:</span>
        {keepChoices.map(({ label, lanes }, i) => (
          <button
            key={label}
            className={`pill ${lanes.join() === keep ? 'active' : ''}`}
            aria-pressed={lanes.join() === keep}
            disabled={lanes.length === 0}
            onClick={() => patch({ keepLanes: i === 0 ? undefined : normalizeKeyLanes(lanes) })}
          >
            {label}
          </button>
        ))}
      </div>
      {keys.length > 1 && (
        <div className="trait-variant" role="group" aria-label="右へずらす鍵盤の数">
          <span className="panel-sub">右へずらす:</span>
          {keys.map((k, i) => (
            <button
              key={k}
              className={`pill ${shift === i ? 'active' : ''}`}
              aria-pressed={shift === i}
              onClick={() => patch({ shift: i || undefined })}
            >
              {i === 0 ? 'なし' : i}
            </button>
          ))}
        </div>
      )}
      {keys.length > 1 && (
        <div className="trait-variant" role="group" aria-label="同時押しの形">
          <span className="panel-sub">同時押しの形:</span>
          {SYMMETRIES.map(({ value, label }) => (
            <button
              key={label}
              className={`pill ${arrange.symmetry === value ? 'active' : ''}`}
              aria-pressed={arrange.symmetry === value}
              title={value && 'CN を押さえている間は、元の形のままです'}
              onClick={() => patch({ symmetry: value })}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="trait-variant">
        <button className="pill" onClick={onReplace}>
          リズムはそのまま、配置だけ引き直す
        </button>
        <button className="pill" disabled={!config.arrange} onClick={() => onChange(undefined)}>
          分解・変形を解除
        </button>
      </div>
      {isReduced(config) && (
        <div className="info-hint">
          鍵盤を減らした譜面の成績は、元の譜面と比べられないため、履歴と分析には入りません。
        </div>
      )}
    </details>
  );
}
