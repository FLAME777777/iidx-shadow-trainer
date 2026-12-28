import { BMS_AXIS_LABELS, BMS_RADAR_AXES } from '../engine/bms/bmsRadar';
import type { BmsRadarValues } from '../engine/bms/bmsRadar';

const CX = 170;
const CY = 135;
const RADIUS = 88;
/** 公式の表示上限。BMS はこの線を超えられる */
const IIDX_MAX = 200;

/** BMS の10軸レーダー。上限がないので、最も高い値に合わせて外枠を広げる */
export function BmsRadar({ radar }: { radar: BmsRadarValues }) {
  const full = Math.max(IIDX_MAX, Math.ceil(Math.max(...Object.values(radar)) / 100) * 100);
  const point = (index: number, value: number, radius = RADIUS): [number, number] => {
    const angle = (Math.PI * 2 * index) / BMS_RADAR_AXES.length - Math.PI / 2;
    return [CX + ((radius * value) / full) * Math.cos(angle), CY + ((radius * value) / full) * Math.sin(angle)];
  };
  const polygon = (valueAt: (i: number) => number) =>
    BMS_RADAR_AXES.map((_, i) => point(i, valueAt(i)).map((v) => v.toFixed(1)).join(',')).join(' ');
  const rings = Array.from({ length: full / 100 }, (_, i) => (i + 1) * 100);
  return (
    <svg
      className="bms-radar"
      viewBox="0 0 340 280"
      role="img"
      aria-label={`BMS ノーツレーダー: ${BMS_RADAR_AXES.map((a) => `${BMS_AXIS_LABELS[a]} ${radar[a]}`).join('、')}`}
    >
      {rings.map((v) => (
        <polygon key={v} className={`radar-ring ${v === IIDX_MAX ? 'base' : ''}`} points={polygon(() => v)}>
          <title>{v === IIDX_MAX ? '200（IIDX の表示上限）' : v}</title>
        </polygon>
      ))}
      {BMS_RADAR_AXES.map((axis, i) => {
        const [x, y] = point(i, full);
        return <line key={axis} className="radar-spoke" x1={CX} y1={CY} x2={x} y2={y} />;
      })}
      <polygon className="radar-shape" points={polygon((i) => radar[BMS_RADAR_AXES[i]])} />
      {BMS_RADAR_AXES.map((axis, i) => {
        const [x, y] = point(i, full, RADIUS + 16);
        const side = Math.abs(x - CX) < 1 ? 'middle' : x > CX ? 'start' : 'end';
        return (
          <text key={axis} x={x} y={y + (i === 0 ? -10 : i === 5 ? 6 : -2)} textAnchor={side}>
            <tspan className="radar-name">{BMS_AXIS_LABELS[axis]}</tspan>
            <tspan className={radar[axis] > IIDX_MAX ? 'radar-value over' : 'radar-value'} x={x} dy={12}>
              {radar[axis]}
            </tspan>
          </text>
        );
      })}
    </svg>
  );
}
