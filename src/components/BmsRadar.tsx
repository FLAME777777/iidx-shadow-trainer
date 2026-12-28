import { BMS_AXIS_LABELS, BMS_RADAR_AXES } from '../engine/bms/bmsRadar';
import type { BmsRadarAxis, BmsRadarValues } from '../engine/bms/bmsRadar';

const CX = 170;
const CY = 135;
const RADIUS = 88;
/** 公式の表示上限。BMS はこの線を超えられる */
const IIDX_MAX = 200;

interface BmsRadarProps {
  radar: Partial<BmsRadarValues>;
  axes?: readonly BmsRadarAxis[];
  labels?: Record<BmsRadarAxis, string>;
  /** 重ねて見せる、自分の力。比べる基準のない軸は null */
  capacity?: Partial<Record<BmsRadarAxis, number | null>> | null;
}

/** ノーツレーダー。上限がないので、最も高い値に合わせて外枠を広げる */
export function BmsRadar({ radar, axes = BMS_RADAR_AXES, labels = BMS_AXIS_LABELS, capacity = null }: BmsRadarProps) {
  const valueOf = (axis: BmsRadarAxis) => Math.round(radar[axis] ?? 0);
  const own = axes.map((a) => capacity?.[a] ?? null);
  const full = Math.max(IIDX_MAX, Math.ceil(Math.max(...axes.map(valueOf), ...own.map((v) => v ?? 0)) / 100) * 100);
  const point = (index: number, value: number, radius = RADIUS): [number, number] => {
    const angle = (Math.PI * 2 * index) / axes.length - Math.PI / 2;
    return [CX + ((radius * value) / full) * Math.cos(angle), CY + ((radius * value) / full) * Math.sin(angle)];
  };
  const polygon = (valueAt: (i: number) => number) =>
    axes.map((_, i) => point(i, valueAt(i)).map((v) => v.toFixed(1)).join(',')).join(' ');
  const rings = Array.from({ length: full / 100 }, (_, i) => (i + 1) * 100);
  return (
    <svg
      className="bms-radar"
      viewBox="0 0 340 280"
      role="img"
      aria-label={`ノーツレーダー: ${axes.map((a, i) => `${labels[a]} ${valueOf(a)}${own[i] === null ? '' : `（自分 ${Math.round(own[i])}）`}`).join('、')}`}
    >
      {rings.map((v) => (
        <polygon key={v} className={`radar-ring ${v === IIDX_MAX ? 'base' : ''}`} points={polygon(() => v)}>
          <title>{v === IIDX_MAX ? '200（IIDX の表示上限）' : v}</title>
        </polygon>
      ))}
      {axes.map((axis, i) => {
        const [x, y] = point(i, full);
        return <line key={axis} className="radar-spoke" x1={CX} y1={CY} x2={x} y2={y} />;
      })}
      <polygon className="radar-shape" points={polygon((i) => valueOf(axes[i]))} />
      {own.map((v, i) => {
        const j = (i + 1) % own.length;
        const next = own[j];
        if (v === null) return null;
        const [x, y] = point(i, v);
        const to = next === null ? null : point(j, next);
        return (
          <g key={`own-${axes[i]}`}>
            {to && <line className="radar-own" x1={x} y1={y} x2={to[0]} y2={to[1]} />}
            <circle className="radar-own-dot" cx={x} cy={y} r={3.5} />
          </g>
        );
      })}
      {axes.map((axis, i) => {
        const [x, y] = point(i, full, RADIUS + 16);
        const side = Math.abs(x - CX) < 1 ? 'middle' : x > CX ? 'start' : 'end';
        return (
          <text key={axis} x={x} y={y + (i === 0 ? -10 : i * 2 === axes.length ? 6 : -2)} textAnchor={side}>
            <tspan className="radar-name">{labels[axis]}</tspan>
            <tspan className={valueOf(axis) > IIDX_MAX ? 'radar-value over' : 'radar-value'} x={x} dy={12}>
              {valueOf(axis)}
            </tspan>
          </text>
        );
      })}
    </svg>
  );
}
