import type { Dispatch, SetStateAction } from 'react';
import type { TraitTag } from '../../engine/chartTraits';
import { isBmsCn } from '../../engine/cnBms';
import { DRILL_PATTERN_LIST, MIXABLE_MODE_LABELS, TRAINING_PRESETS, getGachiIntervalInfo } from '../../engine/generator';
import { getLevelMeta } from '../../engine/levels';
import type { CnStyle, DrillPatternId, GachiDivision, GeneratorConfig, MixableMode, RensaraStyle, ScratchRhythmMode, ScratchStyle, SoflanType, StairsDivision } from '../../engine/types';
import { InlineNumberInput } from '../InlineNumberInput';
import { RensaraGapField } from '../RensaraGapField';
import { RensaraStylePicker } from '../RensaraStylePicker';
import { ALL_MIX_MODES, MODE_LABELS } from './choices';

interface RecipePanelProps {
  selectedPresetId: string;
  handleSelectPreset: (presetId: string) => void;
  genConfig: GeneratorConfig;
  setSelectedPresetId: Dispatch<SetStateAction<string>>;
  setTargetTags: Dispatch<SetStateAction<TraitTag[]>>;
  setGenConfig: (next: GeneratorConfig | ((prev: GeneratorConfig) => GeneratorConfig)) => void;
  liveRate: number;
  targetTags: TraitTag[];
  changeRensaraStyles: (rensaraStyles: RensaraStyle[] | undefined) => void;
  toggleMixMode: (mode: MixableMode) => void;
}

/** 生成の細かい作り方 */
export function RecipePanel({
  selectedPresetId,
  handleSelectPreset,
  genConfig,
  setSelectedPresetId,
  setTargetTags,
  setGenConfig,
  liveRate,
  targetTags,
  changeRensaraStyles,
  toggleMixMode,
}: RecipePanelProps) {
  const gachiInfo = getGachiIntervalInfo(genConfig.bpm, genConfig.gachiDivision, genConfig.level);
  const currentLevelMeta = getLevelMeta(genConfig.level);
  return (
    <details className="recipe-details">
      <summary>詳細設定（プリセット・生成部品を直接選ぶ）</summary>
      <div className="preset-bar">
        <span className="panel-sub" style={{ fontWeight: 700, color: '#38bdf8' }}>
          練習プリセット:
        </span>
        <select
          className="preset-select"
          value={selectedPresetId}
          onChange={(e) => handleSelectPreset(e.target.value)}
        >
          <option value="">-- プリセットを選んでレベルと連動 --</option>
          {TRAINING_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      <div className="mode-pills">
        {MODE_LABELS.map((m) => (
          <button
            key={m.id}
            className={`pill ${genConfig.mode === m.id ? 'active' : ''}`}
            onClick={() => {
              setSelectedPresetId('');
              setTargetTags([]);
              setGenConfig((c) => ({ ...c, mode: m.id }));
            }}
          >
            {m.label}
          </button>
        ))}
      </div>

      {genConfig.mode === 'gachi' && (
        <div
          className="sub-options"
          style={{ flexDirection: 'column', alignItems: 'flex-start' }}
        >
          <div className="inline-row">
            <span className="panel-sub">腕押し間隔:</span>
            {(
              [
                { id: 'auto', label: '自動（4分〜16分・安全下限付き）' },
                { id: 8, label: '8分' },
                { id: 12, label: '12分' },
                { id: 16, label: '16分' },
              ] as { id: GachiDivision; label: string }[]
            ).map((gd) => (
              <button
                key={String(gd.id)}
                className={`pill ${genConfig.gachiDivision === gd.id ? 'active' : ''}`}
                style={{ padding: '4px 10px', fontSize: 12 }}
                onClick={() => setGenConfig((c) => ({ ...c, gachiDivision: gd.id }))}
              >
                {gd.label}
              </button>
            ))}
            <label className="toggle-chip">
              <input
                type="checkbox"
                checked={genConfig.gachiSran}
                onChange={(e) =>
                  setGenConfig((c) => ({ ...c, gachiSran: e.target.checked }))
                }
              />
              縦連混入（腕押し標準）ON
            </label>
          </div>
          <div className="info-hint">
            実効間隔: <strong>{gachiInfo.div}分音符</strong>（
            <strong>{(gachiInfo.intervalMs / liveRate).toFixed(1)} ms</strong> ≒ BPM{' '}
            <strong>{Math.round(gachiInfo.equiv16thBpm * liveRate)}</strong> の16分 ／
            BPM <strong>{Math.round(gachiInfo.equiv8thBpm * liveRate)}</strong> の8分・1打平均{' '}
            <strong>
              {Math.min(
                currentLevelMeta.gachiMaxSimul,
                (genConfig.density * gachiInfo.intervalMs) / 1000
              ).toFixed(1)}
              個
            </strong>
            ）
          </div>
          {gachiInfo.belowMinWarning && (
            <div className="error-text" style={{ marginTop: 2 }}>
              ※ 現在の分割設定は Lv.{genConfig.level} の推奨下限（{gachiInfo.minAllowedMs}ms）より短い間隔です。BPMを下げるか「自動」を推奨します。
            </div>
          )}
        </div>
      )}

      {genConfig.mode === 'drill' && (
        <div
          className="sub-options"
          style={{ flexDirection: 'column', alignItems: 'flex-start' }}
        >
          <div className="inline-row">
            <span className="panel-sub">反復パターン:</span>
            <label className="toggle-chip" style={{ marginLeft: 8 }}>
              <input
                type="checkbox"
                checked={genConfig.drillMirrorAlternate}
                onChange={(e) =>
                  setGenConfig((c) => ({
                    ...c,
                    drillMirrorAlternate: e.target.checked,
                  }))
                }
              />
              2小節ごとに自動で左右反転（両手均等練習）
            </label>
          </div>
          <div className="mix-chip-grid">
            {DRILL_PATTERN_LIST.map((d) => (
              <button
                key={d.id}
                title={d.desc}
                className={`mix-chip ${genConfig.drillPattern === d.id ? 'selected' : ''}`}
                onClick={() =>
                  setGenConfig((c) => ({ ...c, drillPattern: d.id as DrillPatternId }))
                }
              >
                {d.label}
              </button>
            ))}
          </div>
          <div className="info-hint">
            {DRILL_PATTERN_LIST.find((d) => d.id === genConfig.drillPattern)?.desc}
          </div>
        </div>
      )}

      {genConfig.mode === 'cn' && (
        <div
          className="sub-options"
          style={{ flexDirection: 'column', alignItems: 'flex-start' }}
        >
          <div className="inline-row">
            <span className="panel-sub">CNタイプ:</span>
            {(
              [
                { id: 'hold-and-tap', label: '拘束＋鍵盤処理' },
                { id: 'complex-swap', label: '複雑入れ替え' },
                { id: 'mixed', label: '混合（2小節切替）' },
              ] as { id: CnStyle; label: string }[]
            ).map((cs) => (
              <button
                key={cs.id}
                className={`pill ${genConfig.cnStyle === cs.id ? 'active' : ''}`}
                style={{ padding: '4px 10px', fontSize: 12 }}
                onClick={() => setGenConfig((c) => ({ ...c, cnStyle: cs.id }))}
              >
                {cs.label}
              </button>
            ))}
            <span className="panel-sub" style={{ marginLeft: 6 }}>
              最大本数:
            </span>
            {([1, 2, 3] as const).map((cnt) => (
              <button
                key={cnt}
                className={`pill ${genConfig.cnMaxHolds === cnt ? 'active' : ''}`}
                style={{ padding: '4px 9px', fontSize: 12 }}
                onClick={() => setGenConfig((c) => ({ ...c, cnMaxHolds: cnt }))}
              >
                {cnt}本
              </button>
            ))}
          </div>
          <div className="info-hint">
            {isBmsCn(genConfig)
              ? 'BMS の範囲では、3本を選ぶと Lv.8 までは4本、Lv.9 からは5本まで同時に押さえます。'
              : 'Lv.1〜4 は1本、Lv.5〜13 は2本、Lv.14 以上は3本まで同時に押さえます。'}
          </div>
        </div>
      )}

      {genConfig.mode === 'scratch' && (
        <div
          className="sub-options"
          style={{ flexDirection: 'column', alignItems: 'flex-start' }}
        >
          <div className="inline-row">
            <span className="panel-sub">皿タイプ:</span>
            {(
              [
                { id: 'complex', label: '散らした皿（裏皿・2〜3枚皿）' },
                { id: 'rensara', label: '連皿特化' },
              ] as { id: ScratchStyle; label: string }[]
            ).map((st) => (
              <button
                key={st.id}
                className={`pill ${genConfig.scratchStyle === st.id ? 'active' : ''}`}
                style={{ padding: '4px 10px', fontSize: 12 }}
                onClick={() => setGenConfig((c) => ({ ...c, scratchStyle: st.id }))}
              >
                {st.label}
              </button>
            ))}
          </div>
          <div className="inline-row">
            <span className="panel-sub">皿リズム地帯:</span>
            {(
              [
                { id: '16', label: '16分地帯' },
                { id: '12', label: '12分地帯' },
                { id: '24', label: '24分地帯' },
                { id: 'musical-mix', label: 'おまかせ' },
              ] as { id: ScratchRhythmMode; label: string }[]
            ).map((rh) => (
              <button
                key={rh.id}
                className={`pill ${genConfig.scratchRhythm === rh.id ? 'active' : ''}`}
                style={{ padding: '4px 10px', fontSize: 12 }}
                onClick={() => setGenConfig((c) => ({ ...c, scratchRhythm: rh.id }))}
              >
                {rh.label}
              </button>
            ))}
          </div>
          {genConfig.scratchStyle === 'rensara' && targetTags.length === 0 && (
            <RensaraStylePicker config={genConfig} onChange={changeRensaraStyles} />
          )}
          {genConfig.scratchStyle === 'rensara' && (
            <RensaraGapField
              config={genConfig}
              rate={liveRate}
              onChange={(scratchMinGapMs) =>
                setGenConfig((c) => ({ ...c, scratchMinGapMs }))
              }
            />
          )}
        </div>
      )}

      {genConfig.mode === 'stairs' && (
        <div className="sub-options">
          <span className="panel-sub">階段間隔:</span>
          {(
            [
              { id: 12, label: '12分' },
              { id: 16, label: '16分' },
              { id: 24, label: '24分' },
              { id: 32, label: '32分' },
              { id: 'mix', label: '16/24分混合' },
            ] as { id: StairsDivision; label: string }[]
          ).map((div) => (
            <button
              key={String(div.id)}
              className={`pill ${genConfig.stairsDivision === div.id ? 'active' : ''}`}
              style={{ padding: '4px 10px', fontSize: 12 }}
              onClick={() => setGenConfig((c) => ({ ...c, stairsDivision: div.id }))}
            >
              {div.label}
            </button>
          ))}
          <label className="toggle-chip">
            <input
              type="checkbox"
              checked={genConfig.stairsTurn}
              onChange={(e) =>
                setGenConfig((c) => ({ ...c, stairsTurn: e.target.checked }))
              }
            />
            折り返し
          </label>
          <label className="toggle-chip">
            <input
              type="checkbox"
              checked={genConfig.stairsRandomize}
              onChange={(e) =>
                setGenConfig((c) => ({ ...c, stairsRandomize: e.target.checked }))
              }
            />
            ランダム崩し
          </label>
        </div>
      )}

      {genConfig.mode === 'zure' && (
        <div className="sub-options">
          <span className="panel-sub">微ズレ間隔:</span>
          {([24, 32, 48] as const).map((div) => (
            <button
              key={div}
              className={`pill ${genConfig.zureDivision === div ? 'active' : ''}`}
              style={{ padding: '4px 10px', fontSize: 12 }}
              onClick={() => setGenConfig((c) => ({ ...c, zureDivision: div }))}
            >
              {div}分
            </button>
          ))}
          <span className="panel-sub">混入率:</span>
          <InlineNumberInput
            value={Math.round(genConfig.zureRate * 100)}
            min={5}
            max={50}
            step={2}
            width={54}
            unit="%"
            onChange={(v) =>
              setGenConfig((c) => ({ ...c, zureRate: Number((v / 100).toFixed(2)) }))
            }
          />
          <input
            type="range"
            min={0.05}
            max={0.5}
            step={0.02}
            value={genConfig.zureRate}
            onChange={(e) =>
              setGenConfig((c) => ({ ...c, zureRate: Number(e.target.value) }))
            }
          />
        </div>
      )}

      {genConfig.mode === 'soflan' && (
        <div className="sub-options">
          <span className="panel-sub">加速タイプ:</span>
          {(
            [
              { id: 'step-up', label: '段階加速' },
              { id: 'rapid-ramp', label: '急勾配加速' },
              { id: 'sudden-shift', label: '急加減速' },
            ] as { id: SoflanType; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              className={`pill ${genConfig.soflanType === t.id ? 'active' : ''}`}
              style={{ padding: '4px 10px', fontSize: 12 }}
              onClick={() => setGenConfig((c) => ({ ...c, soflanType: t.id }))}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {genConfig.mode === 'axis' && (
        <div className="sub-options">
          <span className="panel-sub">軸本数:</span>
          {([1, 2] as const).map((cnt) => (
            <button
              key={cnt}
              className={`pill ${genConfig.axisCount === cnt ? 'active' : ''}`}
              style={{ padding: '4px 10px', fontSize: 12 }}
              onClick={() => setGenConfig((c) => ({ ...c, axisCount: cnt }))}
            >
              {cnt}本
            </button>
          ))}
          <span className="panel-sub">軸間隔:</span>
          {([8, 16] as const).map((div) => (
            <button
              key={div}
              className={`pill ${genConfig.axisDivision === div ? 'active' : ''}`}
              style={{ padding: '4px 10px', fontSize: 12 }}
              onClick={() => setGenConfig((c) => ({ ...c, axisDivision: div }))}
            >
              {div}分
            </button>
          ))}
          <span className="panel-sub">トリル/デニム率:</span>
          <InlineNumberInput
            value={Math.round(genConfig.axisTrillRate * 100)}
            min={0}
            max={80}
            step={5}
            width={54}
            unit="%"
            onChange={(v) =>
              setGenConfig((c) => ({ ...c, axisTrillRate: Number((v / 100).toFixed(2)) }))
            }
          />
          <input
            type="range"
            min={0}
            max={0.8}
            step={0.05}
            value={genConfig.axisTrillRate}
            onChange={(e) =>
              setGenConfig((c) => ({ ...c, axisTrillRate: Number(e.target.value) }))
            }
          />
        </div>
      )}

      {genConfig.mode === 'mix' && (
        <div
          className="sub-options"
          style={{ flexDirection: 'column', alignItems: 'flex-start' }}
        >
          <div className="inline-row">
            <span className="panel-sub">切替区間:</span>
            {([2, 4, 8] as const).map((blk) => (
              <button
                key={blk}
                className={`pill ${genConfig.mixBlockMeasures === blk ? 'active' : ''}`}
                style={{ padding: '4px 10px', fontSize: 12 }}
                onClick={() => setGenConfig((c) => ({ ...c, mixBlockMeasures: blk }))}
              >
                {blk}小節ごと
              </button>
            ))}
          </div>
          <div className="mix-chip-grid">
            {ALL_MIX_MODES.map((m) => (
              <button
                key={m}
                className={`mix-chip ${genConfig.mixModes.includes(m) ? 'selected' : ''}`}
                onClick={() => toggleMixMode(m)}
              >
                {MIXABLE_MODE_LABELS[m]}
              </button>
            ))}
          </div>
        </div>
      )}
    </details>
  );
}
