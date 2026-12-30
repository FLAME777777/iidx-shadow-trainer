import { drawNoteCap } from './noteDesign';
import { noteColor } from './playfieldSkin';
import type { NoteKind } from './playfieldSkin';
import type { ChartData, PlaySettings } from './types';

/** 始まりの前に、最初に来るノーツのレーンを知らせる「ここからスタート」。寸法と周期は本家の映像（T2-04）から */
export interface StartGuide {
  lanes: number[];
  alpha: number;
}

const TEXT = [...'ここからスタート'];
/** レーンの高さ 720px のときの寸法 */
const SIZE = { arrow: 24, note: 28, text: 57, pitch: 26.3, font: 22, total: 272 };
/** ゆっくり明滅する。0.5秒で明るくなり、0.5秒保って、また暗くなる */
const CYCLE_MS = 1550;
const RAMP_MS = 520;
const DIM = 0.15;
/** 文字の色。ノーツの色とは別で、暗いレーンの上でも読める明るさ */
const TEXT_COLORS: Partial<Record<NoteKind, string>> = { scratch: '#ff6b76', white: '#fafafa', blue: '#1cb0ff' };

export function startGuide(chart: Pick<ChartData, 'notes'>, startMs: number, nowPerfMs: number): StartGuide | null {
  const first = chart.notes.find((n) => n.timeMs >= startMs - 1);
  if (!first) return null;
  const lanes = chart.notes.filter((n) => Math.abs(n.timeMs - first.timeMs) < 1).map((n) => n.l);
  const at = nowPerfMs % CYCLE_MS;
  const light = Math.min(1, Math.min(at, CYCLE_MS - at) / RAMP_MS);
  return { lanes, alpha: DIM + (1 - DIM) * light };
}

export function drawStartGuide(
  ctx: CanvasRenderingContext2D,
  guide: StartGuide,
  rects: ReadonlyMap<number, { x: number; w: number }>,
  { colors, noteDesign }: Pick<PlaySettings, 'colors' | 'noteDesign'>,
  area: { top: number; bottom: number; laneHeight: number; noteH: number }
): void {
  const k = Math.min(area.laneHeight / 720, (area.bottom - area.top) / SIZE.total);
  if (k <= 0) return;
  ctx.save();
  ctx.globalAlpha = guide.alpha;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = `700 ${SIZE.font * k}px "Hiragino Sans", "Yu Gothic UI", Meiryo, sans-serif`;
  for (const lane of guide.lanes) {
    const rect = rects.get(lane);
    if (!rect) continue;
    const kind: NoteKind = lane === 0 ? 'scratch' : lane % 2 === 0 ? 'blue' : 'white';
    const x = rect.x + rect.w / 2;
    const y = (at: number) => area.top + at * k;
    ctx.fillStyle = '#ffc45c';
    ctx.beginPath();
    for (const [dx, dy] of [[-5, 2], [5, 2], [5, 12], [12, 12], [0, SIZE.arrow], [-12, 12], [-5, 12]]) ctx.lineTo(x + dx * k, y(dy));
    ctx.fill();
    const h = Math.min(area.noteH * 2, (SIZE.text - SIZE.note - 4) * k);
    drawNoteCap(ctx, noteDesign, noteColor(kind, colors), rect.x + 0.5, y(SIZE.note) + h, rect.w - 1, h);
    ctx.fillStyle = TEXT_COLORS[kind]!;
    TEXT.forEach((c, i) => {
      // 縦書きなので、長音は立てる
      if (c !== 'ー') return ctx.fillText(c, x, y(SIZE.text + i * SIZE.pitch));
      ctx.save();
      ctx.translate(x, y(SIZE.text + i * SIZE.pitch + SIZE.font / 2));
      ctx.rotate(Math.PI / 2);
      ctx.textBaseline = 'middle';
      const { actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } = ctx.measureText(c);
      ctx.fillText(c, 0, (up - down) / 2);
      ctx.restore();
    });
  }
  ctx.restore();
}
