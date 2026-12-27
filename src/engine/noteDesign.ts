import type { NoteDesign, NoteThickness } from './types';

/** ノーツの塗り方。色は設定の色を受け取り、ここでは明るさと形だけを変える */

export const NOTE_DESIGNS: { id: NoteDesign; label: string }[] = [
  { id: 'default', label: 'デフォルト' },
  { id: 'simple', label: 'シンプルカラー' },
  { id: 'pastel', label: 'パステル' },
  { id: 'photon', label: 'フォトン' },
  { id: 'light', label: 'ライト' },
];

export const NOTE_THICKNESS: { id: NoteThickness; label: string; scale: number }[] = [
  { id: 'extra-thin', label: '極細', scale: 0.45 },
  { id: 'thin', label: '細', scale: 0.7 },
  { id: 'normal', label: '普通', scale: 1 },
  { id: 'thick', label: '太', scale: 1.4 },
];

export const thicknessScale = (id: NoteThickness): number =>
  NOTE_THICKNESS.find((t) => t.id === id)?.scale ?? 1;

/** amount が正なら白へ、負なら黒へ寄せる（-1〜1） */
export function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1, 7), 16);
  const to = amount > 0 ? 255 : 0;
  const k = Math.min(1, Math.abs(amount));
  const mix = (v: number) => Math.round(v + (to - v) * k);
  return `rgb(${mix(n >> 16)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`;
}

type Stops = readonly (readonly [at: number, amount: number])[];

/** 左から右への明暗 */
const ACROSS: Partial<Record<NoteDesign, Stops>> = {
  default: [[0, -0.22], [0.14, 0.08], [0.27, 0.82], [0.4, 0.2], [0.6, 0], [0.82, -0.24], [1, -0.1]],
  pastel: [[0, 0.52], [0.3, 0.44], [0.62, 0.3], [1, 0.12]],
};
/** 上から下への明暗 */
const DOWN: Partial<Record<NoteDesign, Stops>> = {
  photon: [[0, -0.1], [0.24, 0.1], [0.42, 0.88], [0.58, 0.88], [0.78, 0.1], [1, -0.35]],
};
const DOTS = 6;

const gradients = new Map<string, CanvasGradient>();
const MAX_GRADIENTS = 240;

function gradientOf(
  ctx: CanvasRenderingContext2D, key: string, stops: Stops, color: string, w: number, h: number
): CanvasGradient {
  const id = `${key}|${color}|${w.toFixed(1)}|${h}`;
  let g = gradients.get(id);
  if (!g) {
    if (gradients.size >= MAX_GRADIENTS) gradients.clear();
    g = ctx.createLinearGradient(0, 0, w, h);
    for (const [at, amount] of stops) g.addColorStop(at, shade(color, amount));
    gradients.set(id, g);
  }
  return g;
}

/** 普通のノーツと、CN の始点・終点。y は下端 */
export function drawNoteCap(
  ctx: CanvasRenderingContext2D,
  design: NoteDesign,
  color: string,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  ctx.save();
  ctx.translate(x, y - h);
  if (design === 'simple') {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, w, h);
  } else if (design === 'light') {
    // 濃い縁の内側を、ごく薄い色で埋める
    const edge = Math.max(1, h * 0.17);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = shade(color, 0.72);
    ctx.fillRect(edge, edge, w - edge * 2, h - edge * 2);
  } else if (design === 'photon') {
    ctx.fillStyle = gradientOf(ctx, design, DOWN.photon!, color, 0, h);
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = shade(color, 0.45);
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
  } else {
    ctx.fillStyle = gradientOf(ctx, design, ACROSS[design]!, color, w, 0);
    ctx.fillRect(0, 0, w, h);
    const line = Math.max(1, Math.round(h * 0.12));
    ctx.fillStyle = design === 'pastel' ? 'rgba(0, 0, 0, 0.14)' : 'rgba(0, 0, 0, 0.34)';
    ctx.fillRect(0, h - line, w, line);
    if (design === 'default') {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.fillRect(0, 0, w, 1);
      const size = Math.max(0.8, Math.min(h * 0.2, w * 0.04));
      const gap = Math.min(w * 0.075, size * 2.4);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.62)';
      for (let i = 0; i < DOTS; i++)
        ctx.fillRect(w / 2 + (i - (DOTS - 1) / 2) * gap - size / 2, h / 2 - size / 2, size, size);
    }
  }
  ctx.restore();
}
