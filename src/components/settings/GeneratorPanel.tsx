import type { Dispatch, SetStateAction } from 'react';
import { densestSection } from '../../engine/arrange';
import type { ChartTraits, TraitTag } from '../../engine/chartTraits';
import { laneDensityScale } from '../../engine/keyLanes';
import { DIFFICULTY_LEVELS, configBandLabel, configLevelLabel } from '../../engine/levels';
import { DENSITY_RANGE } from '../../engine/limits';
import { randomSeed } from '../../engine/prng';
import type { ScratchKeyStats } from '../../engine/scratchKeys';
import type { ChartData, DifficultyLevel, GeneratorConfig, MixableMode, PlaySettings, RensaraStyle } from '../../engine/types';
import { ArrangePanel } from '../ArrangePanel';
import { TraitPicker } from '../ChartTraits';
import { InlineNumberInput } from '../InlineNumberInput';
import { KeyLanePicker } from '../KeyLanePicker';
import { LongNotePicker } from '../LongNotePicker';
import { PLACEMENT_OPTIONS } from '../placementOptions';
import { RandomTrainer } from '../RandomTrainer';
import type { ScratchKeysSetting } from '../ScratchKeysPicker';
import { MAX_TARGET_TAGS, MEASURE_PRESETS, RANDOM_PLACEMENTS, RATE_PRESETS } from './choices';
import { RecipePanel } from './RecipePanel';

interface GeneratorPanelProps {
  genConfig: GeneratorConfig;
  setGenConfig: (next: GeneratorConfig | ((prev: GeneratorConfig) => GeneratorConfig)) => void;
  rerollChart: () => void;
  targetTags: TraitTag[];
  wantSlope: boolean;
  traits: ChartTraits;
  settings: PlaySettings;
  scratchStats: ScratchKeyStats;
  changeKeySettings: (patch: Pick<GeneratorConfig, 'keyLanes'> | ScratchKeysSetting) => void;
  changeRensaraStyles: (rensaraStyles: RensaraStyle[] | undefined) => void;
  toggleTargetTag: (tag: TraitTag) => void;
  changeSlope: (slope: boolean) => void;
  chart: ChartData;
  handleSelectCnRange: (cnRange: GeneratorConfig['cnRange']) => void;
  handleSelectLevel: (level: DifficultyLevel) => void;
  setSettings: Dispatch<SetStateAction<PlaySettings>>;
  drawPlacement: (() => number) | null;
  liveRate: number;
  loopStartMeasure: number | null;
  loopEndMeasure: number | null;
  setLoopStartMeasure: Dispatch<SetStateAction<number | null>>;
  setLoopEndMeasure: Dispatch<SetStateAction<number | null>>;
  selectedPresetId: string;
  handleSelectPreset: (presetId: string) => void;
  setSelectedPresetId: Dispatch<SetStateAction<string>>;
  setTargetTags: Dispatch<SetStateAction<TraitTag[]>>;
  toggleMixMode: (mode: MixableMode) => void;
}

/** 鍛える傾向・レベル・長さなど、生成の設定 */
export function GeneratorPanel({
  genConfig,
  setGenConfig,
  rerollChart,
  targetTags,
  wantSlope,
  traits,
  settings,
  scratchStats,
  changeKeySettings,
  changeRensaraStyles,
  toggleTargetTag,
  changeSlope,
  chart,
  handleSelectCnRange,
  handleSelectLevel,
  setSettings,
  drawPlacement,
  liveRate,
  loopStartMeasure,
  loopEndMeasure,
  setLoopStartMeasure,
  setLoopEndMeasure,
  selectedPresetId,
  handleSelectPreset,
  setSelectedPresetId,
  setTargetTags,
  toggleMixMode,
}: GeneratorPanelProps) {
  const currentBand = configBandLabel(genConfig);
  const activePlacementInfo = PLACEMENT_OPTIONS.find((p) => p.id === settings.placement);
  return (
    <div className="panel">
      <div className="panel-header">
        <h2 className="panel-title">鍛えたい傾向 × 16段階練習強度（参考帯域）</h2>
        <div className="inline-row">
          <span className="panel-sub">Seed:</span>
          <input
            type="number"
            className="num-input"
            value={genConfig.seed}
            onChange={(e) =>
              setGenConfig((c) => ({ ...c, seed: Number(e.target.value) || 0 }))
            }
          />
          <button
            className="btn btn-primary"
            onClick={rerollChart}
          >
            新譜面生成
          </button>
        </div>
      </div>

      <TraitPicker
        targets={targetTags}
        wantSlope={wantSlope}
        traits={traits}
        config={genConfig}
        side={settings.side}
        scratchStats={scratchStats}
        onScratchKeysChange={changeKeySettings}
        onRensaraStylesChange={changeRensaraStyles}
        maxTargets={MAX_TARGET_TAGS}
        onToggle={toggleTargetTag}
        onSlopeChange={changeSlope}
      />

      <KeyLanePicker
        config={genConfig}
        side={settings.side}
        onLanesChange={(keyLanes) => changeKeySettings({ keyLanes })}
        onEvenChange={(even) =>
          setGenConfig((c) => ({ ...c, evenKeys: even ? true : undefined }))
        }
      />

      {(genConfig.cnEnabled ||
        genConfig.rensaraOverlay ||
        [genConfig.mode, ...(genConfig.mode === 'mix' ? genConfig.mixModes : [])].some(
          (m) => m === 'cn' || m === 'scratch'
        )) && (
        <LongNotePicker config={genConfig} notes={chart.notes} onChange={setGenConfig} />
      )}

      {[genConfig.mode, ...(genConfig.mode === 'mix' ? genConfig.mixModes : [])].includes('sran') && (
        <div className="sub-options">
          <span className="inline-row" style={{ gap: 6 }}>
            <span className="panel-sub">縦連の長さ:</span>
            {([undefined, 'long'] as const).map((jackRun) => (
              <button
                key={jackRun ?? 'normal'}
                className={`pill ${genConfig.jackRun === jackRun ? 'active' : ''}`}
                style={{ padding: '4px 10px', fontSize: 12 }}
                onClick={() => {
                  const next = { ...genConfig, jackRun };
                  if (!jackRun) delete next.jackRun;
                  setGenConfig(next);
                }}
              >
                {jackRun ? '長い縦連も出す（8連まで）' : '4連まで'}
              </button>
            ))}
          </span>
        </div>
      )}

      <div className="info-hint" style={{ marginBottom: 6, color: '#cbd5e1' }}>
        選択中: <strong>{configLevelLabel(genConfig)}（{currentBand} 前後の実譜面を参考にした独自の強度）</strong>
      </div>

      {genConfig.mode === 'cn' && (
        <div className="inline-row" style={{ gap: 6, marginBottom: 6 }} role="group" aria-label="CN のレベルの範囲">
          <span className="panel-sub">CN のレベルの範囲:</span>
          {([undefined, 'bms'] as const).map((range) => (
            <button
              key={range ?? 'iidx'}
              className={`pill ${genConfig.cnRange === range ? 'active' : ''}`}
              aria-pressed={genConfig.cnRange === range}
              style={{ padding: '4px 10px', fontSize: 12 }}
              onClick={() => handleSelectCnRange(range)}
            >
              {range ? 'BMS（LN ◆10〜25）' : 'IIDX（☆5〜12）'}
            </button>
          ))}
        </div>
      )}

      <div className="level-strip-16">
        {DIFFICULTY_LEVELS.map((meta) => (
          <button
            key={meta.level}
            title={`${meta.shortLabel}（参考: ${configBandLabel(genConfig, meta.level)}）`}
            className={`level-btn-rich tier-${meta.tier} ${
              genConfig.level === meta.level ? 'active' : ''
            }`}
            onClick={() => handleSelectLevel(meta.level)}
          >
            <span className="lv-num">{meta.shortLabel}</span>
            <span className="lv-tag">{configBandLabel(genConfig, meta.level)}</span>
          </button>
        ))}
      </div>

      <div
        className="sub-options"
        style={{
          marginTop: 0,
          marginBottom: 12,
          paddingTop: 8,
          flexDirection: 'column',
          alignItems: 'flex-start',
          gap: 8,
        }}
      >
        <div className="inline-row">
          <span className="panel-sub">配置オプション:</span>
          {PLACEMENT_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              title={opt.desc}
              className={`pill ${settings.placement === opt.id ? 'active' : ''}`}
              style={{ padding: '3px 8px', fontSize: 11 }}
              onClick={() =>
                setSettings((s) => ({
                  ...s,
                  placement: opt.id,
                  placementSeed: RANDOM_PLACEMENTS.includes(opt.id)
                    ? randomSeed()
                    : s.placementSeed,
                }))
              }
            >
              {opt.label}
            </button>
          ))}
        </div>
        {drawPlacement && <div className="panel-sub">大会の挑戦中です。並びは自動で決まり、やり直すたびに次の配置になります。</div>}
        {settings.placement === 'random' && !drawPlacement && <RandomTrainer config={chart.config} seed={settings.placementSeed} onSeed={(seed) => setSettings((s) => ({ ...s, placementSeed: seed }))} />}
        <div className="inline-row">
          <span className="panel-sub">速度倍率:</span>
          {RATE_PRESETS.map((r) => (
            <button
              key={r}
              className={`pill ${Math.abs(settings.playbackRate - r) < 0.01 ? 'active' : ''}`}
              style={{ padding: '3px 7px', fontSize: 11 }}
              onClick={() => setSettings((s) => ({ ...s, playbackRate: r }))}
            >
              {r.toFixed(2)}x
            </button>
          ))}
          <span className="info-hint" style={{ marginLeft: 6 }}>
            {activePlacementInfo?.desc}
          </span>
        </div>
      </div>

      <div className="controls-grid">
        {genConfig.mode !== 'soflan' ? (
          <div className="field">
            <div className="field-head">
              <span>基準BPM（実効 {Math.round(genConfig.bpm * liveRate)}）</span>
              <InlineNumberInput
                value={genConfig.bpm}
                min={60}
                max={360}
                step={1}
                onChange={(v) => setGenConfig((c) => ({ ...c, bpm: v }))}
              />
            </div>
            <input
              type="range"
              min={80}
              max={340}
              step={1}
              value={Math.max(80, Math.min(340, genConfig.bpm))}
              onChange={(e) =>
                setGenConfig((c) => ({ ...c, bpm: Number(e.target.value) }))
              }
            />
          </div>
        ) : (
          <div className="field">
            <div className="field-head">
              <span>ソフラン BPM範囲（最小 → 最大）</span>
              <span className="field-val">
                {genConfig.soflanMinBpm} → {genConfig.soflanMaxBpm}
              </span>
            </div>
            <div className="inline-row">
              <InlineNumberInput
                value={genConfig.soflanMinBpm}
                min={60}
                max={300}
                step={1}
                width={74}
                onChange={(v) => setGenConfig((c) => ({ ...c, soflanMinBpm: v }))}
              />
              <span className="panel-sub">→</span>
              <InlineNumberInput
                value={genConfig.soflanMaxBpm}
                min={60}
                max={340}
                step={1}
                width={74}
                onChange={(v) => setGenConfig((c) => ({ ...c, soflanMaxBpm: v }))}
              />
            </div>
          </div>
        )}

        {genConfig.mode === 'chord' ? (
          <div className="field">
            <div className="field-head">
              <span>平均同時押し数（8分主体）</span>
              <InlineNumberInput
                value={genConfig.chordAvgCount}
                min={2.0}
                max={6.0}
                step={0.1}
                decimals={1}
                unit="個"
                onChange={(v) => setGenConfig((c) => ({ ...c, chordAvgCount: v }))}
              />
            </div>
            <input
              type="range"
              min={2.0}
              max={6.0}
              step={0.1}
              value={genConfig.chordAvgCount}
              onChange={(e) =>
                setGenConfig((c) => ({ ...c, chordAvgCount: Number(e.target.value) }))
              }
            />
          </div>
        ) : (
          <div className="field">
            <div className="field-head">
              <span>
                目標平均密度（緩急ウェーブ付き）
                {genConfig.keyLanes &&
                  `※鍵盤の数に合わせ約${Math.round(laneDensityScale(genConfig) * 100)}%に調整`}
              </span>
              <InlineNumberInput
                value={genConfig.density}
                min={DENSITY_RANGE.min}
                max={DENSITY_RANGE.max}
                step={0.5}
                decimals={1}
                unit="n/s"
                onChange={(v) => setGenConfig((c) => ({ ...c, density: v }))}
              />
            </div>
            <input
              type="range"
              min={DENSITY_RANGE.min}
              max={DENSITY_RANGE.max}
              step={0.5}
              value={genConfig.density}
              onChange={(e) =>
                setGenConfig((c) => ({ ...c, density: Number(e.target.value) }))
              }
            />
          </div>
        )}

        <div className="field" style={{ gridColumn: '1 / -1' }}>
          <div className="field-head">
            <span>生成小節数（上限1024 ／ 無限対応）</span>
            <span className="field-val">
              {genConfig.infinite ? '無限モード ON' : `${genConfig.measures} 小節`}
            </span>
          </div>
          <div className="inline-row">
            <label className="toggle-chip">
              <input
                type="checkbox"
                checked={genConfig.infinite}
                onChange={(e) =>
                  setGenConfig((c) => ({ ...c, infinite: e.target.checked }))
                }
              />
              無限モード
            </label>
            <InlineNumberInput
              value={genConfig.measures}
              min={4}
              max={1024}
              step={1}
              width={76}
              unit="小節"
              disabled={genConfig.infinite}
              onChange={(v) => setGenConfig((c) => ({ ...c, measures: v }))}
            />
            {MEASURE_PRESETS.map((m) => (
              <button
                key={m}
                className="btn"
                disabled={genConfig.infinite}
                style={{ padding: '4px 8px', fontSize: 11 }}
                onClick={() => setGenConfig((c) => ({ ...c, measures: m }))}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
      </div>

      <ArrangePanel
        config={genConfig}
        side={settings.side}
        section={
          loopStartMeasure !== null && loopEndMeasure !== null
            ? { start: loopStartMeasure, end: loopEndMeasure }
            : null
        }
        onChange={(arrange) => setGenConfig((c) => ({ ...c, arrange }))}
        onSelectSection={() => {
          const section = densestSection(chart.measureStats);
          setLoopStartMeasure(section?.start ?? null);
          setLoopEndMeasure(section?.end ?? null);
        }}
        onClearSection={() => {
          setLoopStartMeasure(null);
          setLoopEndMeasure(null);
        }}
        onReplace={() =>
          setSettings((s) => ({
            ...s,
            placement: RANDOM_PLACEMENTS.includes(s.placement) ? s.placement : 'random',
            placementSeed: randomSeed(),
          }))
        }
      />

      <RecipePanel
        selectedPresetId={selectedPresetId}
        handleSelectPreset={handleSelectPreset}
        genConfig={genConfig}
        setSelectedPresetId={setSelectedPresetId}
        setTargetTags={setTargetTags}
        setGenConfig={setGenConfig}
        liveRate={liveRate}
        targetTags={targetTags}
        changeRensaraStyles={changeRensaraStyles}
        toggleMixMode={toggleMixMode}
      />
    </div>
  );
}
