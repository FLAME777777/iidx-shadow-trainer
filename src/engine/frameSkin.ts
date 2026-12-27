/** レーンを囲む枠と、下の台座（ターンテーブルと鍵盤）。色・太さ・比率だけを参考にした、このアプリ独自の絵 */

export interface LaneRect {
  x: number;
  w: number;
}

export const RAIL_W = 7;
const KEY_ROW = 0.6;

/** 台座の高さ。この分だけ、レーンが短くなる */
export const frameBaseHeight = (height: number): number =>
  Math.round(Math.max(48, Math.min(116, height * 0.12)));

interface FrameSpec {
  width: number;
  height: number;
  baseTop: number;
  left: number;
  right: number;
  lanes: ReadonlyMap<number, LaneRect>;
}

/** 毎コマ描くと重いので、1枚の絵にして使い回す */
const layers = new Map<string, HTMLCanvasElement>();
const MAX_LAYERS = 4;

export function drawFrame(ctx: CanvasRenderingContext2D, spec: FrameSpec): void {
  const scale = ctx.getTransform()?.a || 1;
  const { width, height, baseTop, left, right, lanes } = spec;
  const key = [width, height, baseTop, left, scale, lanes.get(0)!.x].map((v) => v.toFixed(2)).join('|');
  let layer = layers.get(key);
  if (!layer) {
    if (layers.size >= MAX_LAYERS) layers.clear();
    layer = document.createElement('canvas');
    layer.width = Math.max(1, Math.floor(width * scale));
    layer.height = Math.max(1, Math.floor(height * scale));
    const c = layer.getContext('2d');
    if (!c) return;
    c.scale(scale, scale);
    paintRails(c, left, right, baseTop);
    paintBase(c, spec);
    layers.set(key, layer);
  }
  ctx.drawImage(layer, 0, 0, width, height);
}

/** 押している鍵盤と皿を光らせる */
export function drawFramePressed(
  ctx: CanvasRenderingContext2D,
  spec: FrameSpec,
  activeLanes: readonly boolean[],
  colorOf: (lane: number) => string
): void {
  ctx.save();
  for (const [lane, rect] of spec.lanes) {
    if (!activeLanes[lane]) continue;
    ctx.fillStyle = colorOf(lane);
    ctx.globalAlpha = 0.55;
    if (lane === 0) {
      const t = turntable(spec);
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r * 0.34, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const k = keyRect(spec, lane, rect);
      ctx.fillRect(k.x, k.y, k.w, k.h);
    }
  }
  ctx.restore();
}

function keyRect({ height, baseTop }: FrameSpec, lane: number, rect: LaneRect) {
  const row = (height - baseTop) * KEY_ROW;
  const black = lane % 2 === 0;
  return { x: rect.x + 2.5, y: baseTop + 6, w: rect.w - 5, h: (row - 10) * (black ? 0.62 : 1) };
}

function turntable({ height, baseTop, lanes }: FrameSpec) {
  const rect = lanes.get(0)!;
  const row = (height - baseTop) * KEY_ROW;
  const r = Math.min(rect.w * 0.48, row * 0.62);
  return { x: rect.x + rect.w / 2, y: baseTop + r + 4, r };
}

function paintRails(c: CanvasRenderingContext2D, left: number, right: number, bottom: number): void {
  for (const x of [left - RAIL_W, right]) {
    const metal = c.createLinearGradient(x, 0, x + RAIL_W, 0);
    metal.addColorStop(0, '#2b2d31');
    metal.addColorStop(0.3, '#9a9ea6');
    metal.addColorStop(0.5, '#4a4d54');
    metal.addColorStop(0.72, '#7d8088');
    metal.addColorStop(1, '#1b1c20');
    c.fillStyle = metal;
    c.fillRect(x, 0, RAIL_W, bottom + 4);
    c.fillStyle = 'rgba(4, 4, 7, 0.85)';
    c.fillRect(x + RAIL_W * 0.42, 14, 1.6, Math.max(0, bottom - 28));
  }
}

function paintBase(c: CanvasRenderingContext2D, spec: FrameSpec): void {
  const { width, height, baseTop, left, right } = spec;
  const h = height - baseTop;
  const rowBottom = baseTop + h * KEY_ROW;
  c.save();
  c.beginPath();
  c.rect(0, baseTop, width, h);
  c.clip();
  c.fillStyle = '#07060b';
  c.fillRect(0, baseTop, width, h);

  // 紫のひし形と斜線の模様
  const cell = Math.max(18, h * 0.42);
  c.lineWidth = 1;
  for (let row = -1; row < 4; row++)
    for (let col = -1; col * cell * 1.5 < width + cell; col++) {
      const cx = col * cell * 1.5 + (row % 2 ? cell * 0.75 : 0);
      const cy = rowBottom - cell * 0.3 + row * cell * 0.45;
      const tone = (((col * 7 + row * 13) % 5) + 5) % 5;
      c.beginPath();
      c.moveTo(cx, cy - cell * 0.38);
      c.lineTo(cx + cell * 0.7, cy);
      c.lineTo(cx, cy + cell * 0.38);
      c.lineTo(cx - cell * 0.7, cy);
      c.closePath();
      if (tone < 2) {
        c.fillStyle = tone === 0 ? 'rgba(110, 53, 190, 0.32)' : 'rgba(62, 34, 118, 0.42)';
        c.fill();
      }
      c.strokeStyle = tone === 3 ? 'rgba(190, 120, 255, 0.55)' : 'rgba(110, 62, 190, 0.34)';
      c.stroke();
    }

  // 鍵盤の段を載せる金属の板
  const plate = c.createLinearGradient(0, baseTop, 0, rowBottom);
  plate.addColorStop(0, '#8d9098');
  plate.addColorStop(0.08, '#4b4e55');
  plate.addColorStop(1, '#212328');
  c.fillStyle = plate;
  c.fillRect(left - RAIL_W, baseTop, right - left + RAIL_W * 2, rowBottom - baseTop);
  c.fillStyle = 'rgba(176, 108, 255, 0.75)';
  c.fillRect(left - RAIL_W, rowBottom - 1.5, right - left + RAIL_W * 2, 1.5);

  for (const [lane, rect] of spec.lanes) {
    if (lane === 0) continue;
    const k = keyRect(spec, lane, rect);
    c.fillStyle = '#0a0a0d';
    c.fillRect(k.x - 1.5, k.y - 1.5, k.w + 3, k.h + 3);
    const face = c.createLinearGradient(0, k.y, 0, k.y + k.h);
    if (lane % 2 === 1) {
      face.addColorStop(0, '#ffffff');
      face.addColorStop(0.55, '#c9ccd2');
      face.addColorStop(0.6, '#9da1aa');
      face.addColorStop(1, '#b9bcc4');
    } else {
      face.addColorStop(0, '#6b6e76');
      face.addColorStop(0.55, '#3a3c42');
      face.addColorStop(1, '#1d1e22');
    }
    c.fillStyle = face;
    c.fillRect(k.x, k.y, k.w, k.h);
  }

  const t = turntable(spec);
  const rim = c.createLinearGradient(t.x - t.r, t.y - t.r, t.x + t.r, t.y + t.r);
  rim.addColorStop(0, '#f2f4f8');
  rim.addColorStop(0.5, '#6d7079');
  rim.addColorStop(1, '#c3c6ce');
  const disc = (r: number, fill: string | CanvasGradient) => {
    c.beginPath();
    c.arc(t.x, t.y, r, 0, Math.PI * 2);
    c.fillStyle = fill;
    c.fill();
  };
  disc(t.r, rim);
  disc(t.r * 0.87, '#0b0b0f');
  const sheen = c.createLinearGradient(t.x - t.r, t.y - t.r, t.x + t.r, t.y + t.r);
  sheen.addColorStop(0.2, 'rgba(255, 255, 255, 0.02)');
  sheen.addColorStop(0.45, 'rgba(255, 255, 255, 0.26)');
  sheen.addColorStop(0.7, 'rgba(255, 255, 255, 0.02)');
  disc(t.r * 0.8, sheen);
  disc(t.r * 0.34, '#2c2f38');
  disc(t.r * 0.26, '#5b2fc0');
  c.restore();
}
