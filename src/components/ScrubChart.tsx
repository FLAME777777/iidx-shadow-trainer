import { useId } from 'react';
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';

export interface ChartLine {
  id: string;
  label: string;
  color: string;
  points: readonly { x: number; y: number }[];
  /** 比べるための線は、点線で一段引いて見せる */
  secondary?: boolean;
}

export interface ChartGuide {
  y: number;
  label: string;
}

interface ScrubChartProps {
  lines: readonly ChartLine[];
  guides?: readonly ChartGuide[];
  xMax: number;
  yMax: number;
  /** なぞっている位置。なぞっていなければ null */
  at: number | null;
  onScrub: (x: number | null) => void;
  /** 左右キーで動かす幅 */
  step: number;
  /** なぞった位置の値 */
  readout: ReactNode;
  label: string;
  /** スクリーンリーダー向けの、今の位置の値 */
  valueText: string;
  marks?: readonly { x: number; label: string }[];
  /** 目立たせる範囲。番号などの短い見出しを付ける */
  bands?: readonly { from: number; to: number; label: string; /** 休憩など、目立たせずに区別する範囲 */ quiet?: boolean }[];
  /** 最初の線の下を塗る。from より上と下で色を分ける */
  area?: { from: number; below: string; above: string };
  /** なぞっている位置に出す値 */
  bubble?: string;
}

const TOP = 4;
const BOTTOM = 96;

/** タップ・スワイプ・左右キーでなぞり、その時点の値を読める折れ線グラフ */
export function ScrubChart({ lines, guides = [], xMax, yMax, at, onScrub, step, readout, label, valueText, marks = [], bands = [], area, bubble }: ScrubChartProps) {
  const id = useId();
  const px = (x: number): number => Math.min(100, Math.max(0, (x / Math.max(1, xMax)) * 100));
  const py = (y: number): number => BOTTOM - (Math.min(yMax, Math.max(0, y)) / Math.max(1e-9, yMax)) * (BOTTOM - TOP);
  const scrub = (e: PointerEvent<HTMLDivElement>): void => {
    const box = e.currentTarget.getBoundingClientRect();
    onScrub(Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * xMax);
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    const dir = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (dir === undefined) return;
    e.preventDefault();
    onScrub(Math.min(xMax, Math.max(0, (at ?? 0) + dir * step)));
  };
  return (
    <div className="scrub-chart">
      <div id={id} className="scrub-readout">{readout}</div>
      <div
        className="scrub-plot"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={Math.round(xMax)}
        aria-valuenow={Math.round(at ?? 0)}
        aria-valuetext={valueText}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          scrub(e);
        }}
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse' || e.buttons > 0) scrub(e);
        }}
        onKeyDown={onKeyDown}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {bands.map((b) => (
            <rect key={b.from} x={px(b.from)} width={px(b.to) - px(b.from)} y="0" height="100" className={b.quiet ? 'scrub-band quiet' : 'scrub-band'} />
          ))}
          {area && lines[0].points.length > 0 && ([['below', area.from, 0], ['above', yMax, area.from]] as const).map(([part, top, bottom]) => (
            <g key={part}>
              <clipPath id={`${id}-${part}`}>
                <rect x="0" width="100" y={py(top)} height={Math.max(0, py(bottom) - py(top))} />
              </clipPath>
              <polygon
                fill={area[part]}
                clipPath={`url(#${id}-${part})`}
                points={[`${px(lines[0].points[0].x)},${py(0)}`, ...lines[0].points.map((p) => `${px(p.x).toFixed(2)},${py(p.y).toFixed(2)}`), `${px(lines[0].points[lines[0].points.length - 1].x)},${py(0)}`].join(' ')}
              />
            </g>
          ))}
          {guides.map((g) => (
            <line key={g.label} x1="0" x2="100" y1={py(g.y)} y2={py(g.y)} className="scrub-guide" />
          ))}
          {marks.map((m) => (
            <line key={m.label} x1={px(m.x)} x2={px(m.x)} y1={TOP} y2={BOTTOM} className="scrub-mark" />
          ))}
          {lines.map((l) => (
            <polyline
              key={l.id}
              fill="none"
              stroke={l.color}
              strokeWidth="2"
              strokeDasharray={l.secondary ? '5 4' : undefined}
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              points={l.points.map((p) => `${px(p.x).toFixed(2)},${py(p.y).toFixed(2)}`).join(' ')}
            />
          ))}
          {at !== null && <line x1={px(at)} x2={px(at)} y1="0" y2="100" className="scrub-hair" />}
        </svg>
        {guides.map((g) => (
          <span key={g.label} className="scrub-guide-label" style={{ top: `${py(g.y)}%` }}>{g.label}</span>
        ))}
        {bubble && at !== null && <span className={`scrub-bubble ${px(at) > 80 ? 'left' : ''}`} style={{ left: `${px(at)}%` }}>{bubble}</span>}
        {bands.map((b) => (
          <span key={b.from} className={b.quiet ? 'scrub-band-label quiet' : 'scrub-band-label'} style={{ left: `${px((b.from + b.to) / 2)}%` }}>{b.label}</span>
        ))}
        {marks.map((m) => (
          <span key={m.label} className="scrub-mark-label" style={{ left: `${px(m.x)}%` }}>{m.label}</span>
        ))}
      </div>
      {lines.length > 1 && (
        <div className="scrub-legend">
          {lines.map((l) => (
            <span key={l.id}>
              <i style={{ borderTop: `2px ${l.secondary ? 'dashed' : 'solid'} ${l.color}` }} />
              {l.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
