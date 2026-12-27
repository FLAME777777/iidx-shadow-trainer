import { hexToRgba } from './playfieldSkin';
import type { JudgeLiveSnapshot, PlaySettings } from './types';

/** フルコンボの演出。判定ラインから光が立ち上り、ひし形の紋章と文字が出る */
export const FULL_COMBO_MS = 2400;

/** 演出の途中か。終わるまでリザルトを待たせるために使う */
export const showingFullCombo = (
  judge: Pick<JudgeLiveSnapshot, 'fullComboAtPerfMs'>,
  settings: Pick<PlaySettings, 'judgeEnabled' | 'fullComboEffect'>,
  nowPerfMs: number
): boolean =>
  settings.judgeEnabled &&
  settings.fullComboEffect &&
  judge.fullComboAtPerfMs !== null &&
  nowPerfMs - judge.fullComboAtPerfMs < FULL_COMBO_MS;

const RAYS = 14;
const SPARKS = 22;
const VIOLET = '#9a3dff';
const MAGENTA = '#ff3fd0';

const easeOut = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;

export function drawFullCombo(
  ctx: CanvasRenderingContext2D,
  ageMs: number,
  x: number,
  w: number,
  top: number,
  judgeY: number
): void {
  if (ageMs < 0 || ageMs >= FULL_COMBO_MS) return;
  const t = ageMs / FULL_COMBO_MS;
  const fade = Math.min(1, ageMs / 120) * Math.min(1, (1 - t) / 0.28);
  const cx = x + w / 2;
  const span = judgeY - top;
  const cy = judgeY - span * 0.42;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, top, w, span + 6);
  ctx.clip();

  // レーン全体を紫に沈めてから、下から光を立ち上げる
  ctx.fillStyle = `rgba(24, 4, 40, ${0.55 * fade})`;
  ctx.fillRect(x, top, w, span);
  ctx.globalCompositeOperation = 'lighter';
  const rise = span * easeOut(ageMs / 420);
  const column = ctx.createLinearGradient(0, judgeY - rise, 0, judgeY);
  column.addColorStop(0, hexToRgba(VIOLET, 0));
  column.addColorStop(0.7, hexToRgba(MAGENTA, 0.22 * fade));
  column.addColorStop(1, `rgba(255, 220, 255, ${0.6 * fade})`);
  ctx.fillStyle = column;
  ctx.fillRect(x, judgeY - rise, w, rise);

  // 判定ラインの中央から放射する光
  ctx.save();
  ctx.translate(cx, judgeY);
  for (let i = 0; i < RAYS; i++) {
    const angle = -Math.PI * ((i + 0.5) / RAYS) + Math.sin(ageMs / 700 + i) * 0.05;
    const length = span * (0.5 + 0.35 * ((i * 5) % 7) / 6) * easeOut(ageMs / 500);
    const half = 0.018 + 0.014 * ((i * 3) % 4);
    ctx.fillStyle = hexToRgba(i % 3 === 0 ? '#ffffff' : i % 2 ? MAGENTA : VIOLET, 0.13 * fade);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(angle - half) * length, Math.sin(angle - half) * length);
    ctx.lineTo(Math.cos(angle + half) * length, Math.sin(angle + half) * length);
    ctx.fill();
  }
  const flash = w * (0.35 + 0.25 * easeOut(ageMs / 300));
  ctx.scale(1, 0.4);
  const core = ctx.createRadialGradient(0, 0, 0, 0, 0, flash);
  core.addColorStop(0, `rgba(255, 255, 255, ${0.95 * fade})`);
  core.addColorStop(0.3, hexToRgba(MAGENTA, 0.6 * fade));
  core.addColorStop(1, hexToRgba(VIOLET, 0));
  ctx.fillStyle = core;
  ctx.fillRect(-flash, -flash, flash * 2, flash * 2);
  ctx.restore();

  for (let i = 0; i < SPARKS; i++) {
    const life = (t * 1.6 + ((i * 7) % SPARKS) / SPARKS) % 1;
    const sx = x + w * (((i * 13) % SPARKS) / SPARKS + 0.02);
    const size = 1.5 + ((i * 5) % 4) * 0.7;
    ctx.fillStyle = hexToRgba(i % 2 ? '#ffd6ff' : '#c9a2ff', (1 - life) * 0.9 * fade);
    ctx.fillRect(sx, judgeY - span * life * 0.95, size, size * 2.4);
  }

  // 二重のひし形と、内側の山形
  const grow = easeOut(ageMs / 360);
  const r = w * 0.27 * (0.6 + 0.4 * grow);
  ctx.save();
  ctx.translate(cx, cy - r * 0.9);
  const diamond = (size: number, turn: number, width: number, style: string) => {
    ctx.save();
    ctx.rotate(turn);
    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.lineTo(size, 0);
    ctx.lineTo(0, size);
    ctx.lineTo(-size, 0);
    ctx.closePath();
    ctx.lineWidth = width;
    ctx.strokeStyle = style;
    ctx.stroke();
    ctx.restore();
  };
  diamond(r, (1 - grow) * 1.2, 7, hexToRgba(MAGENTA, 0.35 * fade));
  diamond(r, (1 - grow) * 1.2, 2.2, `rgba(255, 226, 255, ${0.95 * fade})`);
  diamond(r * 0.68, -(1 - grow) * 1.2, 2, hexToRgba(VIOLET, 0.95 * fade));
  ctx.lineWidth = 3;
  ctx.strokeStyle = `rgba(255, 255, 255, ${0.9 * fade})`;
  for (const k of [0, 1]) {
    ctx.beginPath();
    ctx.moveTo(-r * 0.3, r * (0.12 + k * 0.2));
    ctx.lineTo(0, r * (-0.18 + k * 0.2));
    ctx.lineTo(r * 0.3, r * (0.12 + k * 0.2));
    ctx.stroke();
  }
  ctx.restore();

  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = fade;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const size = Math.min(44, w * 0.135);
  ctx.font = `900 ${size}px "Segoe UI Black", "Arial Black", "Hiragino Sans", sans-serif`;
  const textY = cy + r * 0.55;
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#2a0640';
  ctx.strokeText('FULL COMBO', cx, textY);
  const fill = ctx.createLinearGradient(0, textY - size / 2, 0, textY + size / 2);
  fill.addColorStop(0, '#ffffff');
  fill.addColorStop(0.5, '#ffc8f6');
  fill.addColorStop(1, '#c06cff');
  ctx.fillStyle = fill;
  ctx.fillText('FULL COMBO', cx, textY);
  ctx.restore();
}
