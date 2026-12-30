import { RAIL_W, drawFrame, drawFramePressed } from './frameSkin';
import { drawFullCombo, showingFullCombo } from './fullCombo';
import { drawNoteCap } from './noteDesign';
import { drawStartGuide } from './startGuide';
import type { StartGuide } from './startGuide';
import { timeMsToBeatAndBpm } from './generator';
import {
  BOMB_MS,
  LANE_SKIN,
  drawBomb,
  drawCnBody,
  drawHoldGlow,
  drawJudgeLine,
  drawJudgeText,
  drawMssMark,
  hexToRgba,
  judgeText,
  judgeTone,
  layoutJudgeText,
  longNoteColors,
  noteColor,
  noteThickness,
} from './playfieldSkin';
import type { NoteKind } from './playfieldSkin';
import type { LaneGeometry } from './lanePresets';
import type {
  ChartData,
  CoverMediaAsset,
  JudgeKind,
  JudgeLiveSnapshot,
  JudgeSkinAsset,
  PlaySettings,
} from './types';

export function computeEffectiveWhite(settings: PlaySettings): number {
  const sudden = settings.suddenEnabled ? settings.suddenPlus : 0;
  return Math.min(950, Math.max(0, sudden + settings.lift));
}

export function computeHiSpeed(bpm: number, greenNumber: number, effectiveWhite: number): number {
  const denom = Math.max(1, bpm * greenNumber);
  return (174.75 * (1000 - effectiveWhite)) / denom;
}

/** 始まりの BPM で、決めた緑数字になるハイスピード */
export function startHiSpeed(chart: Pick<ChartData, 'bpmTimeline' | 'referenceBpm'>, playbackRate: number, greenNumber: number, effectiveWhite: number): number {
  return computeHiSpeed(Math.max(1, Math.round((chart.bpmTimeline[0]?.bpm ?? chart.referenceBpm) * playbackRate)), greenNumber, effectiveWhite);
}

/** 緑数字。本家と同じく、小数点以下は切り上げる */
export function computeGreenFromHiSpeed(
  bpm: number,
  hiSpeed: number,
  effectiveWhite: number
): number {
  const denom = Math.max(0.01, bpm * hiSpeed);
  // 決めた緑数字から HS を求めて戻したとき、計算の誤差で1つ増えないようにする
  return Math.max(1, Math.ceil((174.75 * (1000 - effectiveWhite)) / denom - 1e-6));
}

const speedRanges = new WeakMap<ChartData['bpmTimeline'], { length: number; min: number; max: number }>();
/** 今のハイスピードのままで、いちばん遅い所（slow）と、いちばん速い所（fast）の緑数字。速さの変わらない譜面では null */
export function greenRange(chart: Pick<ChartData, 'bpmTimeline'>, playbackRate: number, hiSpeed: number, effectiveWhite: number): { slow: number; fast: number } | null {
  const line = chart.bpmTimeline;
  let range = speedRanges.get(line);
  if (!range || range.length !== line.length) {
    const speeds = line.filter((s) => !s.stop && s.bpm > 0).map((s) => s.bpm);
    range = { length: line.length, min: Math.min(...speeds), max: Math.max(...speeds) };
    speedRanges.set(line, range);
  }
  const [slow, fast] = [Math.round(range.min * playbackRate), Math.round(range.max * playbackRate)];
  if (!(fast > slow)) return null;
  return { slow: computeGreenFromHiSpeed(Math.max(1, slow), hiSpeed, effectiveWhite), fast: computeGreenFromHiSpeed(fast, hiSpeed, effectiveWhite) };
}

/** 緑数字の上に小さく添える「いちばん遅い所-いちばん速い所」 */
function drawGreenRange(ctx: CanvasRenderingContext2D, { slow, fast }: { slow: number; fast: number }, x: number, y: number): void {
  ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#4ade80';
  ctx.fillText(`${slow}-${fast}`, x, y);
}

function drawCoverMedia(
  ctx: CanvasRenderingContext2D,
  asset: CoverMediaAsset | null,
  x: number,
  y: number,
  w: number,
  h: number
): boolean {
  if (!asset || w <= 2 || h <= 2) return false;

  let srcW = 0;
  let srcH = 0;
  if (asset.kind === 'image') {
    const img = asset.element as HTMLImageElement;
    if (!img.complete || img.naturalWidth === 0) return false;
    srcW = img.naturalWidth;
    srcH = img.naturalHeight;
  } else {
    const video = asset.element as HTMLVideoElement;
    if (video.readyState < 2 || video.videoWidth === 0) return false;
    srcW = video.videoWidth;
    srcH = video.videoHeight;
  }

  const scale = Math.max(w / srcW, h / srcH);
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  const drawX = x + (w - drawW) / 2;
  const drawY = y + (h - drawH) / 2;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.drawImage(asset.element, drawX, drawY, drawW, drawH);
  ctx.fillStyle = 'rgba(9, 11, 16, 0.25)';
  ctx.fillRect(x, y, w, h);
  ctx.restore();
  return true;
}

/** 判定文字は、次の判定が来なければこの時間で消える（終わりの部分で薄くなる） */
const JUDGE_TEXT_MS = 450;
const JUDGE_TEXT_HOLD_MS = 320;
const FAST_COLOR = '#30b8ff';
const SLOW_COLOR = '#ff3030';

/** レーンカバーに数字を書ける高さ（px） */
const NUMBER_ROOM = 26;
/** 白数字と緑数字を、レーンカバーの上に書けるか */
export const numbersOnCover = (settings: PlaySettings, laneHeight: number): boolean =>
  Math.max(settings.suddenEnabled ? settings.suddenPlus : 0, settings.lift) * (laneHeight / 1000) >= NUMBER_ROOM;

export function renderPlayfield(
  ctx: CanvasRenderingContext2D,
  width: number,
  fullHeight: number,
  chart: ChartData,
  settings: PlaySettings,
  currentHiSpeed: number,
  currentTimeMs: number,
  playbackRate: number,
  countdownMs: number,
  activeLanes: boolean[] | undefined,
  suddenMedia: CoverMediaAsset | null,
  liftMedia: CoverMediaAsset | null,
  judgeState: JudgeLiveSnapshot | null,
  judgeSkins: Partial<Record<JudgeKind, JudgeSkinAsset>> | null,
  nowPerfMs: number,
  fullComboAtPerfMs: number | null,
  geometry: LaneGeometry,
  aid: { numbers: boolean; guide: StartGuide | null } = { numbers: settings.numbersAlways, guide: null }
): { currentBeat: number; currentBpm: number; effectiveGreen: number } {
  const colors = settings.colors;

  ctx.fillStyle = LANE_SKIN.outside;
  ctx.fillRect(0, 0, width, fullHeight);
  // 流れる速さはレーンの高さに対する割合で決まるので、レーンの形を変えても緑数字は変わらない
  const height = fullHeight * geometry.bottom;

  const is2P = settings.side === '2P';
  const gutterLeft = width * (is2P ? geometry.inner : geometry.outer);
  const playWidth = width * (1 - geometry.inner - geometry.outer);

  const laneOrder = is2P ? [1, 2, 3, 4, 5, 6, 7, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const laneUnitWeight = (lane: number): number => {
    if (lane === 0) return geometry.keys.scratch;
    return lane % 2 === 1 ? geometry.keys.white : geometry.keys.blue;
  };
  const totalUnits = laneOrder.reduce((sum, l) => sum + laneUnitWeight(l), 0);
  const unitW = playWidth / totalUnits;

  const laneRects = new Map<number, { x: number; w: number }>();
  let cursorX = gutterLeft;
  for (const lane of laneOrder) {
    const w = unitW * laneUnitWeight(lane);
    laneRects.set(lane, { x: cursorX, w });
    cursorX += w;
  }

  for (const lane of laneOrder) {
    const rect = laneRects.get(lane)!;
    if (lane === 0) {
      ctx.fillStyle = settings.scratchVisualMode === 'dim' ? LANE_SKIN.scratchDim : LANE_SKIN.scratch;
    } else {
      ctx.fillStyle = lane % 2 === 0 ? LANE_SKIN.blue : LANE_SKIN.white;
    }
    ctx.fillRect(rect.x, 0, rect.w, height);

    ctx.strokeStyle = LANE_SKIN.separator;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(rect.x + 0.5, 0);
    ctx.lineTo(rect.x + 0.5, height);
    ctx.stroke();
  }
  ctx.strokeStyle = LANE_SKIN.edge;
  ctx.strokeRect(gutterLeft + 0.5, 0, playWidth - 1, height);

  const { beat: currentBeat, bpm: rawBpm } = timeMsToBeatAndBpm(
    chart.bpmTimeline,
    currentTimeMs
  );
  const effectiveBpm = Math.max(1, Math.round(rawBpm * playbackRate));

  const effectiveWhite = computeEffectiveWhite(settings);
  const liftPx = height * (Math.min(500, settings.lift) / 1000);
  const suddenPx = settings.suddenEnabled ? height * (Math.min(850, settings.suddenPlus) / 1000) : 0;
  const judgeY = height - liftPx;
  const visibleHeight = Math.max(20, height * ((1000 - effectiveWhite) / 1000));

  const safeHs = Math.max(0.25, currentHiSpeed);
  const visibleBeats = Math.max(0.15, (291.25 * (1000 - effectiveWhite)) / (60_000 * safeHs));
  const effectiveGreen = computeGreenFromHiSpeed(effectiveBpm, safeHs, effectiveWhite);
  const range = greenRange(chart, playbackRate, safeHs, effectiveWhite);

  const beatToY = (targetBeat: number): number =>
    judgeY - ((targetBeat - currentBeat) / visibleBeats) * visibleHeight;

  const beamColor = (lane: number) =>
    lane === 0 ? colors.beamScratch : lane % 2 === 0 ? colors.beamBlue : colors.beamWhite;
  if (activeLanes && settings.keyBeamLength > 0) {
    const beamH = Math.max(12, (judgeY - suddenPx) * (settings.keyBeamLength / 100));
    for (const lane of laneOrder) {
      if (!activeLanes[lane]) continue;
      const rect = laneRects.get(lane);
      if (!rect) continue;
      const grad = ctx.createLinearGradient(0, judgeY - beamH, 0, judgeY);
      const baseHex = beamColor(lane);
      const alpha =
        lane === 0 && settings.scratchVisualMode === 'dim'
          ? 0.18
          : lane !== 0 && settings.scratchVisualMode === 'scratch-only'
            ? 0.12
            : 0.85;
      grad.addColorStop(0, hexToRgba(baseHex, 0));
      grad.addColorStop(0.3, hexToRgba(baseHex, alpha * 0.22));
      grad.addColorStop(0.62, hexToRgba(baseHex, alpha * 0.62));
      grad.addColorStop(0.88, hexToRgba(baseHex, alpha));
      grad.addColorStop(1, `rgba(214, 250, 255, ${alpha})`);
      ctx.fillStyle = grad;
      ctx.fillRect(rect.x + 1, judgeY - beamH, rect.w - 2, beamH);
    }
  }

  const minVisibleBeat = currentBeat - visibleBeats * 0.25;
  const maxVisibleBeat = currentBeat + visibleBeats * 1.25;

  const firstMeasure = Math.max(0, Math.floor((minVisibleBeat - chart.leadInBeats) / 4));
  const lastMeasure = Math.min(
    chart.totalMeasures,
    Math.ceil((maxVisibleBeat - chart.leadInBeats) / 4)
  );

  ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = is2P ? 'left' : 'right';
  ctx.textBaseline = 'middle';
  const measureNumX = is2P ? gutterLeft + playWidth + RAIL_W + 4 : gutterLeft - RAIL_W - 4;

  if (chart.barLines) {
    ctx.strokeStyle = LANE_SKIN.measure;
    ctx.lineWidth = 1;
    ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
    chart.barLines.forEach((beat, i) => {
      if (beat < minVisibleBeat || beat > maxVisibleBeat) return;
      const y = beatToY(beat);
      if (y < suddenPx - 20 || y > judgeY + 20) return;
      ctx.beginPath();
      ctx.moveTo(gutterLeft, y);
      ctx.lineTo(gutterLeft + playWidth, y);
      ctx.stroke();
      ctx.fillText(String(i + 1), measureNumX, y);
    });
  }

  for (let m = chart.barLines ? lastMeasure + 1 : firstMeasure; m <= lastMeasure; m++) {
    const mBeat = chart.leadInBeats + m * 4;
    const y = beatToY(mBeat);
    if (y >= suddenPx - 20 && y <= judgeY + 20) {
      ctx.strokeStyle = LANE_SKIN.measure;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(gutterLeft, y);
      ctx.lineTo(gutterLeft + playWidth, y);
      ctx.stroke();

      if (m < chart.totalMeasures) {
        ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
        ctx.fillText(String(m + 1), measureNumX, y);
      }
    }

    if (m < chart.totalMeasures) {
      ctx.strokeStyle = LANE_SKIN.beat;
      for (let b = 1; b <= 3; b++) {
        const by = beatToY(mBeat + b);
        if (by >= suddenPx && by <= judgeY) {
          ctx.beginPath();
          ctx.moveTo(gutterLeft, by);
          ctx.lineTo(gutterLeft + playWidth, by);
          ctx.stroke();
        }
      }
    }
  }

  if (chart.bpmTimeline.length > 1) {
    for (let i = 1; i < chart.bpmTimeline.length; i++) {
      const seg = chart.bpmTimeline[i];
      if (seg.stop || seg.bpm === chart.bpmTimeline[i - 1].bpm) continue;
      if (seg.beat < minVisibleBeat || seg.beat > maxVisibleBeat) continue;
      const y = beatToY(seg.beat);
      if (y < suddenPx || y > judgeY) continue;
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.65)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(gutterLeft, y);
      ctx.lineTo(gutterLeft + playWidth, y);
      ctx.stroke();

      ctx.fillStyle = '#4ade80';
      ctx.font = '700 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`BPM ${Math.round(seg.bpm * playbackRate)}`, gutterLeft + playWidth - 6, y - 7);
    }
  }

  /** 判定ラインと判定文字は、ノーツの太さの設定によらない */
  const baseNoteH = noteThickness(fullHeight, unitW * geometry.keys.white);
  const dpr = globalThis.devicePixelRatio || 1;
  const noteH = Math.max(2, Math.round(settings.noteHeightPx * geometry.px * fullHeight * dpr)) / dpr;
  drawJudgeLine(ctx, colors.judgeLine, gutterLeft, judgeY, playWidth, baseNoteH);
  const padX = 0.5;
  /** 長押し中のレーンと、その光の色 */
  const holdingLanes = new Map<number, string>();

  for (const note of chart.notes) {
    const endBeat = note.end ?? note.t;
    if (endBeat < minVisibleBeat) continue;
    if (note.t > maxVisibleBeat) break;

    // 正常に終点まで離し切った CN のみ消去。通常ノーツと失敗CNは判定ライン到達まで消さない。
    if (note.type === 1 && settings.judgeEnabled && judgeState?.completedCnIds.has(note.id)) {
      continue;
    }

    const rect = laneRects.get(note.l);
    if (!rect) continue;

    const isScratch = note.l === 0;
    const isBlueKey = !isScratch && note.l % 2 === 0;
    const noteAlpha =
      isScratch && settings.scratchVisualMode === 'dim'
        ? 0.26
        : !isScratch && settings.scratchVisualMode === 'scratch-only'
          ? 0.14
          : 1.0;

    const x = rect.x + padX;
    const w = Math.max(4, rect.w - padX * 2);
    const yStart = beatToY(note.t);
    const kind: NoteKind = isScratch ? 'scratch' : isBlueKey ? 'blue' : 'white';

    ctx.save();
    if (noteAlpha < 1) ctx.globalAlpha = noteAlpha;

    if (note.type === 1 && note.end !== undefined) {
      // 途中離し・始点失敗のときは、暗くして残す
      const { base, lit } = longNoteColors(note, kind, colors, settings.hcnLikeCn);
      const isMulti = note.mss !== undefined;
      const isHolding = Boolean(settings.judgeEnabled && judgeState?.holdingNoteIds.has(note.id));
      if (isHolding) holdingLanes.set(note.l, lit);
      const isFailed = Boolean(settings.judgeEnabled && judgeState?.failedCnIds.has(note.id));
      const yEnd = beatToY(note.end);
      const clampedBottom = isHolding ? judgeY : Math.min(yStart, judgeY);
      const clampedTop = Math.max(yEnd, 0);

      const failedBodyFill = isScratch
        ? 'rgba(44, 42, 48, 0.6)'
        : isBlueKey
          ? 'rgba(38, 56, 88, 0.36)'
          : 'rgba(92, 98, 110, 0.30)';
      const failedBorder = isScratch
        ? isMulti ? 'rgba(150, 154, 164, 0.5)' : 'rgba(128, 58, 66, 0.6)'
        : isBlueKey
          ? 'rgba(62, 88, 130, 0.52)'
          : 'rgba(125, 134, 148, 0.46)';
      const failedCapColor = isScratch ? (isMulti ? '#5a5e68' : '#5e2c34') : isBlueKey ? '#2d4368' : '#535b68';

      const drawCap = (y: number, marked: boolean) => {
        if (isFailed) {
          ctx.fillStyle = failedCapColor;
          ctx.fillRect(x, y - noteH, w, noteH);
        } else {
          drawNoteCap(ctx, settings.cnDesign, base, x, y, w, noteH);
        }
        if (marked) drawMssMark(ctx, x + w / 2, y - noteH / 2 + baseNoteH / 2, baseNoteH);
      };

      if (clampedBottom > clampedTop) {
        if (isFailed) {
          ctx.fillStyle = failedBodyFill;
          ctx.fillRect(x + 3, clampedTop, Math.max(2, w - 6), clampedBottom - clampedTop);
          ctx.strokeStyle = failedBorder;
          ctx.lineWidth = 1.2;
          ctx.strokeRect(x + 3.5, clampedTop, Math.max(2, w - 7), clampedBottom - clampedTop);
        } else {
          drawCnBody(ctx, base, isHolding ? lit : null, x, clampedTop, w, clampedBottom, isScratch);
        }
      }

      if (!isHolding && yStart <= judgeY + 4) {
        drawCap(yStart, isMulti);
      }
      if (yEnd <= judgeY + 4) {
        drawCap(yEnd, false);
      }
    } else {
      if (yStart >= -noteH && yStart <= judgeY + 6) {
        drawNoteCap(ctx, settings.noteDesign, noteColor(kind, colors), x, yStart, w, noteH);
      }
    }
    ctx.restore();
  }

  // 判定文字・コンボ・FAST/SLOW。定位置に出し、跳ねさせない
  const inFullCombo = showingFullCombo({ fullComboAtPerfMs }, settings, nowPerfMs);
  // 演出の文字と重なるので、その間は判定文字を出さない
  const fb = settings.judgeEnabled && countdownMs <= 0 && !inFullCombo ? judgeState?.lastFeedback : null;
  const ageMs = fb ? Math.max(0, nowPerfMs - fb.shownAtPerfMs) : Infinity;
  if (fb && ageMs < JUDGE_TEXT_MS) {
    const centerX = gutterLeft + playWidth / 2;
    const playSpan = Math.max(60, judgeY - suddenPx);
    const judgeTextY = judgeY - playSpan * (settings.judgePositionPct / 100);
    const { label, combo } = judgeText(fb.judge, fb.combo);
    const text = combo ? `${label} ${combo}` : label;
    const tone = judgeTone(fb.judge, settings.judgeStyle, nowPerfMs);

    ctx.save();
    ctx.globalAlpha = Math.min(1, (JUDGE_TEXT_MS - ageMs) / (JUDGE_TEXT_MS - JUDGE_TEXT_HOLD_MS)) * 0.94;
    ctx.textAlign = 'center';
    const layout = layoutJudgeText(ctx, text, playWidth, baseNoteH);

    const skin = settings.judgeStyle === 'custom-image' ? judgeSkins?.[fb.judge]?.image : undefined;
    if (skin && skin.complete && skin.naturalWidth > 0 && skin.naturalHeight > 0) {
      const scale = Math.min(
        (playWidth * 0.6) / skin.naturalWidth,
        (layout.capHeight * 1.3) / skin.naturalHeight
      );
      const w = skin.naturalWidth * scale;
      const h = skin.naturalHeight * scale;
      ctx.font = layout.font;
      const gap = combo ? 10 : 0;
      const left = centerX - (w + gap + (combo ? ctx.measureText(combo).width : 0)) / 2;
      ctx.drawImage(skin, left, judgeTextY - h / 2, w, h);
      if (combo) {
        ctx.textAlign = 'left';
        drawJudgeText(ctx, combo, tone, layout, left + w + gap, judgeTextY);
      }
    } else {
      drawJudgeText(ctx, text, tone, layout, centerX, judgeTextY);
    }

    const msText =
      settings.showEarlyLateMs && Number.isFinite(fb.deltaMs)
        ? `${fb.deltaMs >= 0 ? '+' : ''}${fb.deltaMs.toFixed(0)}ms`
        : '';
    const sideText = fb.isFast ? 'FAST' : fb.isSlow ? 'SLOW' : '';
    if (settings.showFastSlow && (sideText || (msText && fb.judge === 'PGREAT'))) {
      const size = Math.round(Math.max(12, Math.min(18, playWidth * 0.05)));
      ctx.font = `900 ${size}px "Segoe UI", "Hiragino Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
      const line = [sideText, msText].filter(Boolean).join(' ');
      const y = judgeTextY - layout.capHeight / 2 - 8;
      ctx.strokeText(line, centerX, y);
      ctx.fillStyle = fb.isFast ? FAST_COLOR : fb.isSlow ? SLOW_COLOR : 'rgba(203, 213, 225, 0.8)';
      ctx.fillText(line, centerX, y);
    }
    ctx.restore();
  }

  if (settings.suddenEnabled && suddenPx > 0) {
    const drewMedia = drawCoverMedia(ctx, suddenMedia, gutterLeft, 0, playWidth, suddenPx);
    if (!drewMedia) {
      const wallGrad = ctx.createLinearGradient(0, 0, 0, suddenPx);
      wallGrad.addColorStop(0, '#141923');
      wallGrad.addColorStop(1, '#1e2636');
      ctx.fillStyle = wallGrad;
      ctx.fillRect(gutterLeft, 0, playWidth, suddenPx);
    }

    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(gutterLeft, suddenPx - 3, playWidth, 3);

    if (aid.numbers && suddenPx >= NUMBER_ROOM) {
      const textY = suddenPx - 14;
      const centerX = gutterLeft + playWidth / 2;
      ctx.fillStyle = 'rgba(9, 11, 16, 0.58)';
      // 併記する分の高さがなければ、今の緑数字だけにする
      const above = suddenPx >= 40 ? range : null;
      const extra = above ? 13 : 0;
      ctx.fillRect(gutterLeft, suddenPx - 25 - extra, playWidth, 22 + extra);

      ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textBaseline = 'middle';

      ctx.textAlign = 'right';
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(`SUD+ ${settings.suddenPlus}`, centerX - 8, textY);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#4ade80';
      ctx.fillText(String(effectiveGreen), centerX + 10, textY);
      if (above) drawGreenRange(ctx, above, centerX + 10, textY - 14);
    }
  }

  if (liftPx > 0) {
    const drewMedia = drawCoverMedia(ctx, liftMedia, gutterLeft, judgeY + 1, playWidth, liftPx);
    if (!drewMedia) {
      const liftGrad = ctx.createLinearGradient(0, judgeY, 0, height);
      liftGrad.addColorStop(0, '#1c2230');
      liftGrad.addColorStop(1, '#10141c');
      ctx.fillStyle = liftGrad;
      ctx.fillRect(gutterLeft, judgeY + 1, playWidth, liftPx);
    }

    if (aid.numbers && liftPx >= NUMBER_ROOM) {
      const textY = judgeY + 18;
      const below = liftPx >= 42 ? range : null;
      const centerX = gutterLeft + playWidth / 2;
      ctx.fillStyle = 'rgba(9, 11, 16, 0.58)';
      ctx.fillRect(gutterLeft, judgeY + 4, playWidth, below ? 36 : 24);

      ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textBaseline = 'middle';

      ctx.textAlign = 'right';
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(`LIFT ${settings.lift}`, centerX - 8, textY);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#4ade80';
      ctx.fillText(String(effectiveGreen), centerX + 10, textY);
      if (below) drawGreenRange(ctx, below, centerX + 10, textY + 14);
    }
  }

  if (aid.guide) drawStartGuide(ctx, aid.guide, laneRects, settings, { top: suddenPx, bottom: judgeY, laneHeight: height, noteH });

  if (settings.judgeEnabled && judgeState && countdownMs <= 0 && settings.bombLevel !== 'off') {
    const bombY = judgeY - noteH / 2;
    const visible = (lane: number) =>
      lane === 0 ? settings.scratchVisualMode !== 'dim' : settings.scratchVisualMode !== 'scratch-only';
    ctx.save();
    ctx.beginPath();
    ctx.rect(gutterLeft, 0, playWidth, height);
    ctx.clip();
    for (const lane of laneOrder) {
      const rect = laneRects.get(lane)!;
      const hit = judgeState.laneHits[lane];
      if (!visible(lane)) continue;
      const lit = holdingLanes.get(lane);
      if (lit) drawHoldGlow(ctx, settings.bombLevel, lit, rect.x + rect.w / 2, bombY, rect.w, nowPerfMs);
      if (!hit) continue;
      const age = Math.max(0, nowPerfMs - hit.atPerfMs) / BOMB_MS;
      drawBomb(ctx, settings.bombLevel, age, rect.x + rect.w / 2, bombY, rect.w);
    }
    ctx.restore();
  }

  if (settings.frameEnabled) {
    const frame = {
      width, height: fullHeight, baseTop: height, left: gutterLeft, right: gutterLeft + playWidth, lanes: laneRects,
    };
    drawFrame(ctx, frame);
    if (activeLanes) drawFramePressed(ctx, frame, activeLanes, beamColor);
  }

  if (inFullCombo && fullComboAtPerfMs !== null) {
    drawFullCombo(ctx, nowPerfMs - fullComboAtPerfMs, gutterLeft, playWidth, suddenPx, judgeY);
  }

  if (countdownMs > 0) {
    const centerX = gutterLeft + playWidth / 2;
    const centerY = suddenPx + (judgeY - suddenPx) * 0.5;
    const boxW = Math.min(180, playWidth * 0.78);
    const boxH = 74;

    ctx.fillStyle = 'rgba(9, 11, 16, 0.82)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
    ctx.lineWidth = 1.5;
    ctx.fillRect(centerX - boxW / 2, centerY - boxH / 2, boxW, boxH);
    ctx.strokeRect(centerX - boxW / 2, centerY - boxH / 2, boxW, boxH);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText('READY', centerX, centerY - 16);

    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 28px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`${(countdownMs / 1000).toFixed(1)}s`, centerX, centerY + 14);
  }

  return { currentBeat, currentBpm: effectiveBpm, effectiveGreen };
}