import type { BombLevel, ChartNote, JudgeKind, JudgeStyle, NoteColors } from './types';

/**
 * プレイ画面の部品の見た目。色や寸法は、実機と BMS の映像から推定した値。
 * 位置や表示・非表示の判断は renderer.ts が受け持つ。
 */

export const LANE_SKIN = {
  outside: '#050508',
  white: '#0c0d12',
  blue: '#08090d',
  scratch: '#08080c',
  scratchDim: '#060608',
  separator: '#30343c',
  edge: '#4a505a',
  measure: '#4a505a',
  beat: '#1b1e25',
} as const;

const JUDGE_FONT = '"Lato Black", Lato, "Noto Sans JP Black", "Segoe UI Black", "Arial Black", "Hiragino Sans", sans-serif';

export function hexToRgba(hex: string, alpha: number): string {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16);
  const v = Number.isFinite(n) ? n : 0xffffff;
  return `rgba(${v >> 16}, ${(v >> 8) & 255}, ${v & 255}, ${alpha})`;
}

/** ノーツの厚み。レーンの高さの1.5%を、白鍵の縦横比がおよそ 1:2.5〜1:4 に収まる範囲で使う */
export const noteThickness = (height: number, whiteWidth: number): number =>
  Math.round(Math.max(8, whiteWidth * 0.26, Math.min(whiteWidth * 0.4, height * 0.015)));

/** レーンの幅の比（白鍵 : 黒鍵 : 皿） */
export const LANE_WEIGHTS = { white: 1, blue: 0.82, scratch: 1.95 } as const;

export type NoteKind = 'white' | 'blue' | 'scratch';

const pick = <T,>(kind: NoteKind, white: T, blue: T, scratch: T): T =>
  kind === 'scratch' ? scratch : kind === 'blue' ? blue : white;

export const noteColor = (kind: NoteKind, colors: NoteColors): string =>
  pick(kind, colors.whiteKey, colors.blueKey, colors.scratch);

/** 長押しのノーツの色。lit は押している間の光 */
export function longNoteColors(
  note: Pick<ChartNote, 'hell' | 'mss'>,
  kind: NoteKind,
  colors: NoteColors,
  hcnLikeCn = false
): { base: string; lit: string } {
  if (note.mss !== undefined) return { base: colors.mss, lit: colors.cnScratchLit };
  if (note.hell && !hcnLikeCn) {
    const hell = pick(kind, colors.hcnWhite, colors.hcnBlue, colors.hcnScratch);
    return { base: hell, lit: hell };
  }
  return {
    base: pick(kind, colors.cnWhite, colors.cnBlue, colors.cnScratch),
    lit: pick(kind, colors.cnBody, colors.cnBlueLit, colors.cnScratchLit),
  };
}

/** y はノーツの下端。kind は光沢の付け方だけを決める */
export function drawNoteCap(
  ctx: CanvasRenderingContext2D,
  kind: NoteKind,
  color: string,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const top = y - h;
  ctx.fillStyle = color;
  ctx.fillRect(x, top, w, h);
  if (kind === 'white') {
    // 上下に灰色の縁、中ほどから下を少し沈ませて厚みを出す
    ctx.fillStyle = 'rgba(70, 80, 98, 0.16)';
    ctx.fillRect(x, top + h * 0.55, w, h * 0.45);
    ctx.fillStyle = '#a3abb8';
    ctx.fillRect(x, top, w, 1);
    ctx.fillStyle = '#858e9d';
    ctx.fillRect(x, y - 1.5, w, 1.5);
    return;
  }
  ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.fillRect(x, top, w, 1);
  ctx.fillRect(x, y - 1.5, w, 1.5);
  // 中央を横に走る光の帯
  ctx.fillStyle = kind === 'blue' ? 'rgba(232, 248, 255, 0.4)' : 'rgba(255, 226, 234, 0.34)';
  ctx.fillRect(x, top + h * 0.28, w, h * 0.44);
  ctx.fillStyle = kind === 'blue' ? 'rgba(240, 251, 255, 0.85)' : 'rgba(255, 236, 242, 0.8)';
  ctx.fillRect(x, top + h * 0.4, w, Math.max(1, h * 0.2));
}

/** MSS の始点と中間点に重ねる「m」の印。フォントの読み込みを避けるため、線で描く */
export function drawMssMark(ctx: CanvasRenderingContext2D, cx: number, y: number, h: number): void {
  const w = h * 0.95;
  const top = y - h * 0.95;
  const bottom = y - h * 0.05;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - w, bottom);
  ctx.lineTo(cx - w, top + h * 0.3);
  ctx.quadraticCurveTo(cx - w / 2, top - h * 0.25, cx, top + h * 0.3);
  ctx.lineTo(cx, bottom);
  ctx.moveTo(cx, top + h * 0.3);
  ctx.quadraticCurveTo(cx + w / 2, top - h * 0.25, cx + w, top + h * 0.3);
  ctx.lineTo(cx + w, bottom);
  ctx.strokeStyle = '#06303c';
  ctx.lineWidth = Math.max(4, h * 0.5);
  ctx.stroke();
  ctx.strokeStyle = '#14e0ff';
  ctx.lineWidth = Math.max(2, h * 0.24);
  ctx.stroke();
  ctx.restore();
}

/** 回していない間の、皿の帯の地の色。縁だけに色を付け、帯そのものは暗く保つ */
const SCRATCH_BODY = 'rgba(44, 40, 46, 0.72)';

/** CN の帯。押している間は帯全体を glow の色で光らせる */
export function drawCnBody(
  ctx: CanvasRenderingContext2D,
  color: string,
  glow: string | null,
  x: number,
  top: number,
  w: number,
  bottom: number,
  isScratch = false
): void {
  const inset = Math.max(2, w * 0.07);
  const bx = x + inset;
  const bw = Math.max(2, w - inset * 2);
  const h = bottom - top;
  if (glow === null) {
    ctx.fillStyle = isScratch ? SCRATCH_BODY : hexToRgba(color, 0.3);
    ctx.fillRect(bx, top, bw, h);
    if (isScratch) {
      ctx.fillStyle = hexToRgba(color, 0.1);
      ctx.fillRect(bx, top, bw, h);
    }
    const edge = isScratch ? 2.5 : 1.5;
    ctx.fillStyle = hexToRgba(color, isScratch ? 0.9 : 0.8);
    ctx.fillRect(bx, top, edge, h);
    ctx.fillRect(bx + bw - edge, top, edge, h);
    return;
  }
  ctx.fillStyle = hexToRgba(glow, 0.3);
  ctx.fillRect(x - 1, top, w + 2, h);
  ctx.fillStyle = hexToRgba(glow, 0.9);
  ctx.fillRect(bx, top, bw, h);
  ctx.fillStyle = 'rgba(255, 246, 190, 0.45)';
  ctx.fillRect(x + w * 0.3, top, w * 0.4, h);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
  ctx.fillRect(x + w * 0.42, top, w * 0.16, h);
}

/** 全幅の太い判定ライン。下端がノーツを押す位置になる */
export function drawJudgeLine(
  ctx: CanvasRenderingContext2D,
  color: string,
  x: number,
  y: number,
  w: number,
  noteH: number
): void {
  const h = Math.max(5, Math.round(noteH * 0.6));
  const glow = ctx.createLinearGradient(0, y - h * 3.5, 0, y - h);
  glow.addColorStop(0, hexToRgba(color, 0));
  glow.addColorStop(1, hexToRgba(color, 0.26));
  ctx.fillStyle = glow;
  ctx.fillRect(x, y - h * 3.5, w, h * 2.5);
  ctx.fillStyle = color;
  ctx.fillRect(x, y - h, w, h);
  ctx.fillStyle = 'rgba(255, 214, 214, 0.72)';
  ctx.fillRect(x, y - h * 0.62, w, Math.max(1, h * 0.24));
}

export const BOMB_MS = 240;
const SPARKS = 6;
const SPARK_MS = 260;
const BOMB_STRENGTH: Record<BombLevel, number> = { off: 0, weak: 0.5, strong: 1 };

/** 叩いた所の閃光。次のノーツを隠さないよう、縦には広げない。age は 0〜1 */
export function drawBomb(
  ctx: CanvasRenderingContext2D,
  level: BombLevel,
  age: number,
  cx: number,
  y: number,
  laneW: number,
  dim = 1
): void {
  const strength = BOMB_STRENGTH[level] * dim;
  if (strength <= 0 || age < 0 || age >= 1) return;
  const fade = (1 - age) ** 1.1 * strength;
  const r = Math.min(56, Math.max(24, laneW * 0.95)) * (level === 'weak' ? 0.8 : 1);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.translate(cx, y);

  ctx.save();
  ctx.scale(1, 0.5);
  const core = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  core.addColorStop(0, `rgba(255, 255, 255, ${0.95 * fade})`);
  core.addColorStop(0.35, `rgba(190, 240, 255, ${0.6 * fade})`);
  core.addColorStop(1, 'rgba(90, 200, 255, 0)');
  ctx.fillStyle = core;
  ctx.fillRect(-r, -r, r * 2, r * 2);
  ctx.strokeStyle = `rgba(200, 244, 255, ${0.75 * fade})`;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, r * (0.4 + 0.75 * age), 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  const flare = r * (1.1 + 0.4 * age);
  ctx.fillStyle = `rgba(235, 250, 255, ${0.7 * fade})`;
  ctx.beginPath();
  ctx.moveTo(-flare, 0);
  ctx.lineTo(0, -2.5);
  ctx.lineTo(flare, 0);
  ctx.lineTo(0, 2.5);
  ctx.fill();
  ctx.restore();
}

/** 長押しの間、判定ラインの上で明滅し、火花を出し続ける */
export function drawHoldGlow(
  ctx: CanvasRenderingContext2D,
  level: BombLevel,
  color: string,
  cx: number,
  y: number,
  laneW: number,
  nowPerfMs: number
): void {
  const strength = BOMB_STRENGTH[level] * (0.82 + 0.18 * Math.sin(nowPerfMs / 24));
  if (strength <= 0) return;
  const r = Math.min(48, Math.max(18, laneW * 0.8));
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.translate(cx, y);
  ctx.scale(1, 0.5);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, `rgba(255, 255, 255, ${0.8 * strength})`);
  g.addColorStop(0.45, hexToRgba(color, 0.5 * strength));
  g.addColorStop(1, hexToRgba(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(-r, -r, r * 2, r * 2);
  ctx.scale(1, 2);
  for (let i = 0; i < SPARKS; i++) {
    // 火花ごとに時期をずらし、出るたびに横の位置を変える
    const life = nowPerfMs / SPARK_MS + i / SPARKS;
    const age = life % 1;
    const spread = (((Math.floor(life) * 7 + i * 13) % 17) / 16 - 0.5) * laneW * 0.8;
    const size = 3.2 * (1 - age) + 0.8;
    ctx.fillStyle = `rgba(255, 252, 230, ${(1 - age) * strength})`;
    ctx.fillRect(spread * (0.6 + 0.6 * age) - size / 2, -age * r * 0.9 - size / 2, size, size);
  }
  ctx.restore();
}

/** 上から順の [明るい所, 地の色, 沈む所]。金属の光沢に見えるよう、まん中で明暗を切り替える */
type Tone = readonly [string, string, string];

const PGREAT_FLASH: readonly Tone[] = [
  ['#e2fcff', '#40e8ff', '#1596c4'],
  ['#f2ffe8', '#90ff60', '#3fa82c'],
  ['#ffe6ee', '#ff6098', '#c22a63'],
  ['#ffffff', '#f4f8ff', '#a9b6c8'],
];
const FLASH_STEP_MS = 34;

const TONES: Record<JudgeKind, Tone> = {
  // 点滅させないときの PGREAT
  PGREAT: ['#ffffff', '#a6f2ff', '#48b8d8'],
  GREAT: ['#fff6b8', '#ffe030', '#ffa000'],
  GOOD: ['#ffdca6', '#ffb040', '#ff9020'],
  BAD: ['#f0929e', '#d84050', '#a02838'],
  POOR: ['#ea7a7a', '#c82020', '#8c1010'],
};
const MONO_TONES: Record<JudgeKind, Tone> = {
  PGREAT: ['#ffffff', '#eef2f6', '#b9c4d2'],
  GREAT: ['#f1f5f9', '#cbd5e1', '#94a3b8'],
  GOOD: ['#dbe3ec', '#b0bccb', '#8291a5'],
  BAD: ['#b6c2d1', '#94a3b8', '#6b7a90'],
  POOR: ['#b6c2d1', '#94a3b8', '#6b7a90'],
};

export function judgeTone(judge: JudgeKind, style: JudgeStyle, nowPerfMs: number): Tone {
  if (style === 'monochrome') return MONO_TONES[judge];
  if (style === 'arcade-flash' && judge === 'PGREAT') {
    return PGREAT_FLASH[Math.floor(nowPerfMs / FLASH_STEP_MS) % PGREAT_FLASH.length];
  }
  return TONES[judge];
}

/** PGREAT も画面の文字は GREAT。コンボ数は、つながった判定にだけ付ける */
export function judgeText(judge: JudgeKind, combo: number): { label: string; combo: string } {
  const connected = judge === 'PGREAT' || judge === 'GREAT' || judge === 'GOOD';
  return { label: judge === 'PGREAT' ? 'GREAT' : judge, combo: connected && combo > 0 ? String(combo) : '' };
}

/** 「GREAT 1000」がレーン全体の幅のこの割合になる大きさにする */
const BLOCK_WIDTH = 0.86;
const BLOCK_MAX = 0.95;
/** 大文字の高さ ÷ 文字の大きさ */
const CAP = 0.72;

export interface JudgeTextLayout {
  font: string;
  /** 縦に伸ばす割合。幅を保ったまま、高さをノーツの厚みの約3倍に近づける */
  stretch: number;
  capHeight: number;
}

/** 判定が変わっても大きさが変わらないよう、桁数が増えて入りきらないときだけ縮める */
export function layoutJudgeText(
  ctx: CanvasRenderingContext2D,
  text: string,
  playWidth: number,
  noteH: number
): JudgeTextLayout {
  const at = (size: number) => `900 ${size}px ${JUDGE_FONT}`;
  ctx.font = at(100);
  const widest = Math.max(
    ctx.measureText('GREAT 1000').width / BLOCK_WIDTH,
    ctx.measureText(text).width / BLOCK_MAX
  );
  const size = Math.max(14, Math.floor((100 * playWidth) / Math.max(1, widest)));
  const stretch = Math.max(1, Math.min(1.4, (noteH * 3) / (size * CAP)));
  return { font: at(size), stretch, capHeight: size * CAP * stretch };
}

/** 縁取りと金属光沢の付いた文字。(x, y) は textAlign に沿った、文字の縦の中心 */
export function drawJudgeText(
  ctx: CanvasRenderingContext2D,
  text: string,
  tone: Tone,
  layout: JudgeTextLayout,
  x: number,
  y: number
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, layout.stretch);
  ctx.font = layout.font;
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  const half = layout.capHeight / layout.stretch / 2;
  const [light, base, deep] = tone;
  const fill = ctx.createLinearGradient(0, -half, 0, half);
  fill.addColorStop(0, light);
  fill.addColorStop(0.46, base);
  fill.addColorStop(0.54, deep);
  fill.addColorStop(1, base);
  ctx.lineWidth = Math.max(3, half * 0.34);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.92)';
  ctx.strokeText(text, 0, half);
  ctx.fillStyle = fill;
  ctx.fillText(text, 0, half);
  ctx.restore();
}
