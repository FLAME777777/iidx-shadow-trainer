import {
  RADAR_AXES,
  RADAR_REFERENCE,
  TRAIT_GROUPS,
  TRAIT_LABELS,
  traitLabel,
} from '../engine/chartTraits';
import type { ChartTraits, RadarAxis, RadarValues, TraitTag } from '../engine/chartTraits';
import { isBmsCn } from '../engine/cnBms';
import { notesFloor, radarExcess, radarLimits, traitsOfConfig } from '../engine/radarLimits';
import { laneLimitReason, missingTraits } from '../engine/traitGenerator';
import type { ScratchKeyStats } from '../engine/scratchKeys';
import type { GeneratorConfig, PlaySide, RensaraStyle } from '../engine/types';
import { RensaraStylePicker } from './RensaraStylePicker';
import { ScratchKeysPicker } from './ScratchKeysPicker';
import type { ScratchKeysSetting } from './ScratchKeysPicker';

type Tagged = Pick<ChartTraits, 'tags' | 'slope' | 'microJack'>;

/** 曲名の下に並べる最大数。残りは title で読める。 */
const MAX_SHOWN = 4;

export function formatTags(traits: Tagged, max = MAX_SHOWN): string {
  return traits.tags.slice(0, max).map((t) => traitLabel(t, traits)).join('・') || '目立つ傾向なし';
}

export function TraitTagList({ traits }: { traits: Tagged }) {
  const { tags } = traits;
  if (tags.length === 0) return <span className="trait-none">目立つ傾向なし</span>;
  return (
    <span className="trait-tags" title={tags.map((t) => traitLabel(t, traits)).join('・')}>
      {tags.slice(0, MAX_SHOWN).map((t) => (
        <span key={t} className="trait-tag">
          {traitLabel(t, traits)}
        </span>
      ))}
    </span>
  );
}

const AXIS_HELP: Record<RadarAxis, string> = {
  NOTES: '1秒あたりのノーツ数',
  PEAK: '最も密な1秒間と4秒間の、1秒あたりのノーツ数の平均',
  SCRATCH: '1秒あたりの皿の枚数',
  CHARGE: 'CN の本数と、押さえている間に叩く量',
  CHORD: '同時に押すノーツの多さ（皿を含む）',
  SOFRAN: '速度変化の直後に叩く量',
};
const FULL_SCALE = 200;
const RADIUS = 62;
const CX = 130;
const CY = 96;

function point(index: number, value: number, radius = RADIUS): [number, number] {
  const angle = (Math.PI * 2 * index) / RADAR_AXES.length - Math.PI / 2;
  const r = (radius * Math.min(FULL_SCALE, value)) / FULL_SCALE;
  return [CX + r * Math.cos(angle), CY + r * Math.sin(angle)];
}

const ring = (value: number) =>
  RADAR_AXES.map((_, i) => point(i, value).map((v) => v.toFixed(1)).join(',')).join(' ');

export function NotesRadar({ radar, limits }: { radar: RadarValues; limits: RadarValues | null }) {
  const shape = RADAR_AXES.map((axis, i) => point(i, radar[axis]));
  return (
    <svg
      className="notes-radar"
      viewBox="0 0 260 194"
      role="img"
      aria-label={`ノーツレーダー: ${RADAR_AXES.map((a) => `${a} ${radar[a]}`).join('、')}`}
    >
      {[50, 100, 150, FULL_SCALE].map((v) => (
        <polygon key={v} className={`radar-ring ${v === 100 ? 'base' : ''}`} points={ring(v)} />
      ))}
      {RADAR_AXES.map((axis, i) => {
        const [x, y] = point(i, FULL_SCALE);
        return <line key={axis} className="radar-spoke" x1={CX} y1={CY} x2={x} y2={y} />;
      })}
      {limits && (
        <polygon className="radar-limit" points={RADAR_AXES.map((axis, i) => point(i, limits[axis]).join(',')).join(' ')}>
          <title>このレベルと傾向で想定する上限</title>
        </polygon>
      )}
      <polygon className="radar-shape" points={shape.map((p) => p.join(',')).join(' ')} />
      {shape.map(([x, y], i) => (
        <circle key={RADAR_AXES[i]} className="radar-dot" cx={x} cy={y} r={3} />
      ))}
      {RADAR_AXES.map((axis, i) => {
        const [x, y] = point(i, FULL_SCALE, RADIUS + 14);
        const side = Math.abs(x - CX) < 1 ? 'middle' : x > CX ? 'start' : 'end';
        return (
          <text key={axis} x={x} y={i === 0 ? y - 10 : y - 1} textAnchor={side}>
            <title>{`${AXIS_HELP[axis]}（100 = 基準量 ${RADAR_REFERENCE[axis]}）`}</title>
            <tspan className="radar-name">{axis}</tspan>
            <tspan className="radar-value" x={x} dy={12}>
              {radar[axis]}
            </tspan>
          </text>
        );
      })}
    </svg>
  );
}

interface TraitPickerProps {
  targets: readonly TraitTag[];
  /** 階段を坂に絞るか。階段を選んでいるときだけ意味を持つ */
  wantSlope: boolean;
  traits: ChartTraits;
  config: Pick<GeneratorConfig, 'level' | 'mode' | 'mixModes' | 'cnRange' | 'cnEnabled' | 'keyLanes' | 'scratchKeys' | 'scratchOverlap' | 'arrange' | 'rensaraStyles'>;
  side: PlaySide;
  scratchStats: ScratchKeyStats;
  maxTargets: number;
  onToggle: (tag: TraitTag) => void;
  onSlopeChange: (slope: boolean) => void;
  onScratchKeysChange: (next: ScratchKeysSetting) => void;
  onRensaraStylesChange: (styles: RensaraStyle[] | undefined) => void;
}

export function TraitPicker({
  targets,
  wantSlope,
  traits,
  config,
  side,
  scratchStats,
  maxTargets,
  onToggle,
  onSlopeChange,
  onScratchKeysChange,
  onRensaraStylesChange,
}: TraitPickerProps) {
  const missing = missingTraits(traits, targets, wantSlope);
  const aims = targets.length > 0 ? targets : traitsOfConfig(config);
  // BMS の範囲には、上限も下限も設けない
  const isBms = isBmsCn(config);
  const excess = isBms ? [] : radarExcess(traits.radar, aims, config.level);
  const floor = isBms ? 0 : notesFloor(aims, config.level);
  const showScratchKeys =
    targets.includes('scratch') || targets.includes('rensara') || config.scratchKeys !== undefined;
  const reasons = missing.map((t) => laneLimitReason(t, config)).filter((r) => r !== null);
  return (
    <div className="trait-picker">
      <div>
        <div className="trait-picker-title">
          鍛えたい傾向 <span className="panel-sub">（{maxTargets}つまで組み合わせ可）</span>
        </div>
        {TRAIT_GROUPS.map((group) => (
          <div key={group.label} className="trait-group" role="group" aria-label={group.label}>
            <span className="trait-group-label">{group.label}</span>
            <div className="mode-pills">
              {group.tags.map((t) => {
                const active = targets.includes(t);
                return (
                  <button
                    key={t}
                    className={`pill ${active ? 'active' : ''}`}
                    aria-pressed={active}
                    disabled={!active && targets.length >= maxTargets}
                    onClick={() => onToggle(t)}
                  >
                    {TRAIT_LABELS[t]}
                  </button>
                );
              })}
              {group.tags.includes('stairs') && targets.includes('stairs') && (
                <span className="trait-variant" role="group" aria-label="階段の種類">
                  <span className="panel-sub">階段の種類:</span>
                  {[false, true].map((slope) => (
                    <button
                      key={String(slope)}
                      className={`pill ${wantSlope === slope ? 'active' : ''}`}
                      aria-pressed={wantSlope === slope}
                      title={slope ? '高速の階段。密度が高いので、低いレベルでは作れないことがあります' : undefined}
                      onClick={() => onSlopeChange(slope)}
                    >
                      {slope ? '坂' : 'おまかせ'}
                    </button>
                  ))}
                </span>
              )}
              {group.tags.includes('rensara') && targets.includes('rensara') && (
                <RensaraStylePicker config={config} onChange={onRensaraStylesChange} />
              )}
              {group.tags.includes('scratch') && showScratchKeys && (
                <ScratchKeysPicker
                  config={config}
                  side={side}
                  stats={scratchStats}
                  onChange={onScratchKeysChange}
                />
              )}
            </div>
          </div>
        ))}
        <div className="trait-result">
          <span className="panel-sub">この譜面の傾向:</span> <TraitTagList traits={traits} />
        </div>
        {missing.length > 0 && (
          <div className="error-text" role="status">
            「{missing.map((t) => traitLabel(t, { slope: wantSlope })).join('・')}」は、今のレベル・使う鍵盤・配置・倍率では十分に出ていません。
            {reasons.map((r) => `${r}。`).join('')}
            {config.arrange && '分解・変形を使うと、傾向は弱まることがあります。'}
          </div>
        )}
      </div>
      <div className="radar-block">
        <NotesRadar radar={traits.radar} limits={isBms ? null : radarLimits(aims, config.level)} />
        <div className={excess.length > 0 || traits.radar.NOTES < floor ? 'error-text' : 'panel-sub'} role="status">
          {excess.map((e) => `${e.axis} ${e.value} は、Lv.${config.level} の上限の目安 ${e.limit} を超えています。`).join('')}
          {traits.radar.NOTES < floor && `NOTES ${traits.radar.NOTES} は、Lv.${config.level} の下限の目安 ${floor} より薄めです。`}
          {isBms && 'BMS の範囲では、レーダーの上限を設けていません'}
          {!isBms && excess.length === 0 && traits.radar.NOTES >= floor && `Lv.${config.level} の想定内（点線は上限の目安）`}
        </div>
      </div>
    </div>
  );
}
