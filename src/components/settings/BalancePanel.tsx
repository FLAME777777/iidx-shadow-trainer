import { resolveEffectiveJackGuardMs } from '../../engine/generator';
import type { GeneratorConfig, JackMode, ReliefLevel } from '../../engine/types';
import { InlineNumberInput } from '../InlineNumberInput';

interface BalancePanelProps {
  genConfig: GeneratorConfig;
  setGenConfig: (next: GeneratorConfig | ((prev: GeneratorConfig) => GeneratorConfig)) => void;
}

/** 左右の偏り・難所・縦連など、生成の細かい設定 */
export function BalancePanel({
  genConfig,
  setGenConfig,
}: BalancePanelProps) {
  return (
    <div className="panel">
      <div className="panel-header">
        <h2 className="panel-title">左右バランス・難所緩和・縦連制御・生成詳細パラメータ</h2>
      </div>
      <div
        className="sub-options"
        style={{ marginTop: 0, paddingTop: 0, borderTop: 'none', marginBottom: 10 }}
      >
        <span className="panel-sub">難所密度バランス:</span>
        {(
          [
            { id: 'standard', label: '標準（自動緩和）' },
            { id: 'hard', label: 'ハード（弱め）' },
            { id: 'none', label: 'リミッター解除' },
          ] as { id: ReliefLevel; label: string }[]
        ).map((lv) => (
          <button
            key={lv.id}
            className={`pill ${genConfig.reliefLevel === lv.id ? 'active' : ''}`}
            style={{ padding: '4px 10px', fontSize: 12 }}
            onClick={() => setGenConfig((c) => ({ ...c, reliefLevel: lv.id }))}
          >
            {lv.label}
          </button>
        ))}
      </div>

      <div
        className="sub-options"
        style={{ marginTop: 0, paddingTop: 8, marginBottom: 12 }}
      >
        <span className="panel-sub">縦連制御:</span>
        {(
          [
            { id: 'standard', label: '標準 (Lv連動)' },
            { id: 'strict', label: '打てる縦連のみ (≥75ms)' },
            { id: 'wild', label: '理不尽許容 (wild)' },
          ] as { id: JackMode; label: string }[]
        ).map((jm) => (
          <button
            key={jm.id}
            className={`pill ${genConfig.jackMode === jm.id ? 'active' : ''}`}
            style={{ padding: '4px 10px', fontSize: 12 }}
            onClick={() => setGenConfig((c) => ({ ...c, jackMode: jm.id }))}
          >
            {jm.label}
          </button>
        ))}
      </div>

      <div className="controls-grid">
        <div className="field">
          <div className="field-head">
            <span>
              左右バランス（
              {genConfig.evenKeys
                ? '「量をそろえる」が優先'
                : genConfig.handBalance === 0
                ? '均等'
                : genConfig.handBalance < 0
                  ? '左寄り'
                  : '右寄り'}
              ）
            </span>
            <InlineNumberInput
              value={Math.round(genConfig.handBalance * 100)}
              min={-100}
              max={100}
              step={10}
              unit="%"
              onChange={(v) =>
                setGenConfig((c) => ({
                  ...c,
                  handBalance: Number((v / 100).toFixed(2)),
                }))
              }
            />
          </div>
          <input
            type="range"
            min={-1}
            max={1}
            step={0.1}
            value={genConfig.handBalance}
            disabled={genConfig.evenKeys}
            onChange={(e) =>
              setGenConfig((c) => ({ ...c, handBalance: Number(e.target.value) }))
            }
          />
        </div>
        <div className="field">
          <div className="field-head">
            <span>
              S乱ガード（実効{' '}
              {resolveEffectiveJackGuardMs(genConfig.sranGuardMs, genConfig.jackMode)}
              ms）
            </span>
            <InlineNumberInput
              value={genConfig.sranGuardMs}
              min={20}
              max={120}
              step={1}
              unit="ms"
              onChange={(v) => setGenConfig((c) => ({ ...c, sranGuardMs: v }))}
            />
          </div>
          <input
            type="range"
            min={20}
            max={120}
            step={1}
            value={genConfig.sranGuardMs}
            onChange={(e) =>
              setGenConfig((c) => ({ ...c, sranGuardMs: Number(e.target.value) }))
            }
          />
        </div>
        <div className="field">
          <div className="field-head">
            <span>スクラッチ混入率</span>
            <InlineNumberInput
              value={Math.round(genConfig.scratchRate * 100)}
              min={0}
              max={65}
              step={2}
              unit="%"
              onChange={(v) =>
                setGenConfig((c) => ({
                  ...c,
                  scratchRate: Number((v / 100).toFixed(2)),
                }))
              }
            />
          </div>
          <input
            type="range"
            min={0}
            max={0.65}
            step={0.02}
            value={genConfig.scratchRate}
            onChange={(e) =>
              setGenConfig((c) => ({ ...c, scratchRate: Number(e.target.value) }))
            }
          />
        </div>
        <div className="field">
          <div className="field-head">
            <label className="toggle-chip">
              <input
                type="checkbox"
                checked={genConfig.cnEnabled}
                onChange={(e) =>
                  setGenConfig((c) => ({ ...c, cnEnabled: e.target.checked }))
                }
              />
              他モードへCN混入
            </label>
            <InlineNumberInput
              value={Math.round(genConfig.cnRate * 100)}
              min={2}
              max={25}
              step={1}
              unit="%"
              disabled={!genConfig.cnEnabled}
              onChange={(v) =>
                setGenConfig((c) => ({ ...c, cnRate: Number((v / 100).toFixed(2)) }))
              }
            />
          </div>
          <input
            type="range"
            min={0.02}
            max={0.25}
            step={0.01}
            disabled={!genConfig.cnEnabled}
            value={genConfig.cnRate}
            onChange={(e) =>
              setGenConfig((c) => ({ ...c, cnRate: Number(e.target.value) }))
            }
          />
        </div>
      </div>
    </div>
  );
}
