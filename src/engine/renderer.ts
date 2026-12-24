import { timeMsToBeatAndBpm } from './generator';
import type {
  ChartData,
  CoverMediaAsset,
  JudgeKind,
  JudgeLiveSnapshot,
  JudgeSkinAsset,
  JudgeStyle,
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

export function computeGreenFromHiSpeed(
  bpm: number,
  hiSpeed: number,
  effectiveWhite: number
): number {
  const denom = Math.max(0.01, bpm * hiSpeed);
  return Math.max(1, Math.round((174.75 * (1000 - effectiveWhite)) / denom));
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 255;
  const g = parseInt(clean.slice(2, 4), 16) || 255;
  const b = parseInt(clean.slice(4, 6), 16) || 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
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

/**
 * 本家 IIDX 準拠の低刺激な判定文字カラー：
 * - PGREAT: ピカグレ点滅（#bceaff / #fff4c4 / #f0e8ff）のRGB平均 #e3eceb（固定色時）
 * - GREAT / GOOD / BAD / POOR: 視界の邪魔にならない暖色系のなだらかなトーン差
 */
function resolveJudgeTextColor(
  judge: JudgeKind,
  style: JudgeStyle,
  nowPerfMs: number
): string {
  if (style === 'monochrome') {
    if (judge === 'PGREAT') return '#eef2f6';
    if (judge === 'GREAT') return '#cbd5e1';
    if (judge === 'GOOD') return '#b0bccb';
    return '#94a3b8';
  }
  if (style === 'arcade-flash' && judge === 'PGREAT') {
    const phase = Math.floor(nowPerfMs / 34) % 3;
    return phase === 0 ? '#bceaff' : phase === 1 ? '#fff4c4' : '#f0e8ff';
  }
  if (judge === 'PGREAT') return '#e3eceb';
  if (judge === 'GREAT') return '#e0bd5a';
  if (judge === 'GOOD') return '#d8a04c';
  if (judge === 'BAD') return '#cf8346';
  return '#c46a4a';
}

export function renderPlayfield(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  chart: ChartData,
  settings: PlaySettings,
  currentHiSpeed: number,
  currentTimeMs: number,
  playbackRate = 1.0,
  countdownMs = 0,
  activeLanes?: boolean[],
  suddenMedia: CoverMediaAsset | null = null,
  liftMedia: CoverMediaAsset | null = null,
  judgeState: JudgeLiveSnapshot | null = null,
  judgeSkins: Partial<Record<JudgeKind, JudgeSkinAsset>> | null = null,
  nowPerfMs = 0
): { currentBeat: number; currentBpm: number; effectiveGreen: number } {
  const colors = settings.colors;

  ctx.fillStyle = '#090b10';
  ctx.fillRect(0, 0, width, height);

  const is2P = settings.side === '2P';
  const gutterLeft = is2P ? 12 : 40;
  const gutterRight = is2P ? 40 : 12;
  const playWidth = Math.max(120, width - gutterLeft - gutterRight);

  const laneOrder = is2P ? [1, 2, 3, 4, 5, 6, 7, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const laneUnitWeight = (lane: number): number => {
    if (lane === 0) return 2.0;
    return lane % 2 === 1 ? 1.22 : 1.0;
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
      ctx.fillStyle = settings.scratchVisualMode === 'dim' ? '#0b0a0d' : '#130b0e';
    } else if (lane % 2 === 0) {
      ctx.fillStyle = '#0d111a';
    } else {
      ctx.fillStyle = '#101319';
    }
    ctx.fillRect(rect.x, 0, rect.w, height);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(rect.x + 0.5, 0);
    ctx.lineTo(rect.x + 0.5, height);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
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

  const beatToY = (targetBeat: number): number =>
    judgeY - ((targetBeat - currentBeat) / visibleBeats) * visibleHeight;

  if (activeLanes && settings.keyBeamLength > 0) {
    const beamH = Math.max(12, (judgeY - suddenPx) * (settings.keyBeamLength / 100));
    for (const lane of laneOrder) {
      if (!activeLanes[lane]) continue;
      const rect = laneRects.get(lane);
      if (!rect) continue;
      const grad = ctx.createLinearGradient(0, judgeY - beamH, 0, judgeY);
      const baseHex =
        lane === 0 ? colors.scratch : lane % 2 === 0 ? colors.blueKey : colors.whiteKey;
      const alpha =
        lane === 0 && settings.scratchVisualMode === 'dim'
          ? 0.18
          : lane !== 0 && settings.scratchVisualMode === 'scratch-only'
            ? 0.12
            : 0.44;
      grad.addColorStop(0, hexToRgba(baseHex, 0));
      grad.addColorStop(1, hexToRgba(baseHex, alpha));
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
  const measureNumX = is2P ? gutterLeft + playWidth + 8 : gutterLeft - 8;

  for (let m = firstMeasure; m <= lastMeasure; m++) {
    const mBeat = chart.leadInBeats + m * 4;
    const y = beatToY(mBeat);
    if (y >= suddenPx - 20 && y <= judgeY + 20) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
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
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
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

  const glowH = 26;
  const glowGrad = ctx.createLinearGradient(0, judgeY - glowH, 0, judgeY);
  glowGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
  glowGrad.addColorStop(1, 'rgba(255, 255, 255, 0.16)');
  ctx.fillStyle = glowGrad;
  ctx.fillRect(gutterLeft, judgeY - glowH, playWidth, glowH);

  const noteH = 8;
  const padX = 2;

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
    const fillColor = isScratch
      ? colors.scratch
      : isBlueKey
        ? colors.blueKey
        : colors.whiteKey;

    ctx.save();
    if (noteAlpha < 1) ctx.globalAlpha = noteAlpha;

    if (note.type === 1 && note.end !== undefined) {
      // CN は鍵盤の色（白鍵＝白 / 黒鍵＝青 / 皿＝赤）で描画。途中離し・始点失敗時は暗色化して残す。
      const isHolding = Boolean(settings.judgeEnabled && judgeState?.holdingNoteIds.has(note.id));
      const isFailed = Boolean(settings.judgeEnabled && judgeState?.failedCnIds.has(note.id));
      const yEnd = beatToY(note.end);
      const clampedBottom = isHolding ? judgeY : Math.min(yStart, judgeY);
      const clampedTop = Math.max(yEnd, 0);

      const failedBodyFill = isScratch
        ? 'rgba(92, 42, 48, 0.36)'
        : isBlueKey
          ? 'rgba(38, 56, 88, 0.36)'
          : 'rgba(92, 98, 110, 0.30)';
      const failedBorder = isScratch
        ? 'rgba(128, 58, 66, 0.50)'
        : isBlueKey
          ? 'rgba(62, 88, 130, 0.52)'
          : 'rgba(125, 134, 148, 0.46)';
      const failedCapColor = isScratch ? '#5e2c34' : isBlueKey ? '#2d4368' : '#535b68';

      if (clampedBottom > clampedTop) {
        if (isFailed) {
          ctx.fillStyle = failedBodyFill;
          ctx.fillRect(x + 3, clampedTop, Math.max(2, w - 6), clampedBottom - clampedTop);
          ctx.strokeStyle = failedBorder;
          ctx.lineWidth = 1.2;
          ctx.strokeRect(x + 3.5, clampedTop, Math.max(2, w - 7), clampedBottom - clampedTop);
        } else {
          ctx.fillStyle = hexToRgba(fillColor, isHolding ? 0.64 : 0.36);
          ctx.fillRect(x + 3, clampedTop, Math.max(2, w - 6), clampedBottom - clampedTop);
          ctx.strokeStyle = hexToRgba(fillColor, isHolding ? 1.0 : 0.88);
          ctx.lineWidth = isHolding ? 2 : 1.5;
          ctx.strokeRect(x + 3.5, clampedTop, Math.max(2, w - 7), clampedBottom - clampedTop);
        }
      }

      if (!isHolding && yStart <= judgeY + 4) {
        ctx.fillStyle = isFailed ? failedCapColor : fillColor;
        ctx.fillRect(x, yStart - noteH, w, noteH);
        if (!isFailed) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
          ctx.fillRect(x, yStart - noteH, w, 2);
        }
      }
      if (yEnd <= judgeY + 4) {
        ctx.fillStyle = isFailed ? failedCapColor : fillColor;
        ctx.fillRect(x, yEnd - noteH, w, noteH);
        if (!isFailed) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
          ctx.fillRect(x, yEnd - noteH, w, 2);
        }
      }
    } else {
      if (yStart >= -noteH && yStart <= judgeY + 6) {
        ctx.fillStyle = fillColor;
        ctx.fillRect(x, yStart - noteH, w, noteH);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.fillRect(x, yStart - noteH, w, 2);
      }
    }
    ctx.restore();
  }

  ctx.fillStyle = colors.judgeLine;
  ctx.fillRect(gutterLeft, judgeY - 2, playWidth, 3);

  // 判定文字・コンボ・FAST/SLOW（本家準拠の控えめな発色と不透明度でノーツ視認性を優先）
  if (settings.judgeEnabled && judgeState?.lastFeedback && countdownMs <= 0) {
    const fb = judgeState.lastFeedback;
    const ageMs = Math.max(0, nowPerfMs - fb.shownAtPerfMs);
    const lifetimeMs = 520;
    if (ageMs < lifetimeMs) {
      const fadeRatio = ageMs > 340 ? Math.max(0, 1 - (ageMs - 340) / (lifetimeMs - 340)) : 1;
      const alpha = fadeRatio * 0.86;
      const centerX = gutterLeft + playWidth / 2;
      const playSpan = Math.max(60, judgeY - suddenPx);
      const judgeTextY = judgeY - playSpan * (settings.judgePositionPct / 100);
      const popScale = ageMs < 55 ? 1 + (1 - ageMs / 55) * 0.08 : 1;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      if (settings.showFastSlow && (fb.isFast || fb.isSlow)) {
        const fsColor = fb.isFast ? '#7cc4e8' : '#e08b88';
        const fsTag = fb.isFast ? 'FAST' : 'SLOW';
        const msStr =
          settings.showEarlyLateMs && Number.isFinite(fb.deltaMs)
            ? ` ${fb.deltaMs >= 0 ? '+' : ''}${fb.deltaMs.toFixed(0)}ms`
            : '';
        ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = 'rgba(9, 11, 16, 0.72)';
        ctx.strokeText(`${fsTag}${msStr}`, centerX, judgeTextY - 21);
        ctx.fillStyle = fsColor;
        ctx.fillText(`${fsTag}${msStr}`, centerX, judgeTextY - 21);
      } else if (
        settings.showFastSlow &&
        settings.showEarlyLateMs &&
        fb.judge === 'PGREAT' &&
        Number.isFinite(fb.deltaMs)
      ) {
        const msStr = `${fb.deltaMs >= 0 ? '+' : ''}${fb.deltaMs.toFixed(0)}ms`;
        ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
        ctx.fillText(msStr, centerX, judgeTextY - 20);
      }

      const skin = settings.judgeStyle === 'custom-image' ? judgeSkins?.[fb.judge] : undefined;
      const canDrawSkin =
        skin && skin.image.complete && skin.image.naturalWidth > 0 && skin.image.naturalHeight > 0;

      if (canDrawSkin && skin) {
        const maxW = Math.min(playWidth * 0.62, 180) * popScale;
        const maxH = 34 * popScale;
        const scale = Math.min(maxW / skin.image.naturalWidth, maxH / skin.image.naturalHeight);
        const drawW = skin.image.naturalWidth * scale;
        const drawH = skin.image.naturalHeight * scale;
        const comboText = fb.combo >= 1 ? ` ${fb.combo}` : '';
        const imgX = comboText ? centerX - drawW * 0.65 : centerX - drawW / 2;
        ctx.drawImage(skin.image, imgX, judgeTextY - drawH / 2, drawW, drawH);

        if (comboText) {
          ctx.font = `800 ${Math.round(19 * popScale)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
          ctx.textAlign = 'left';
          ctx.lineWidth = 3.5;
          ctx.strokeStyle = 'rgba(9, 11, 16, 0.78)';
          ctx.strokeText(String(fb.combo), imgX + drawW + 6, judgeTextY + 1);
          ctx.fillStyle = resolveJudgeTextColor(fb.judge, 'fixed-color', nowPerfMs);
          ctx.fillText(String(fb.combo), imgX + drawW + 6, judgeTextY + 1);
        }
      } else {
        const label = fb.judge === 'PGREAT' ? 'GREAT' : fb.judge;
        const comboStr =
          fb.judge === 'PGREAT' || fb.judge === 'GREAT' || fb.judge === 'GOOD'
            ? fb.combo > 0
              ? ` ${fb.combo}`
              : ''
            : '';
        const text = `${label}${comboStr}`;
        ctx.font = `800 ${Math.round(21 * popScale)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = 'rgba(9, 11, 16, 0.78)';
        ctx.strokeText(text, centerX, judgeTextY);
        ctx.fillStyle = resolveJudgeTextColor(fb.judge, settings.judgeStyle, nowPerfMs);
        ctx.fillText(text, centerX, judgeTextY);
      }

      ctx.restore();
    }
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

    if (suddenPx >= 26) {
      const textY = suddenPx - 14;
      const centerX = gutterLeft + playWidth / 2;
      ctx.fillStyle = 'rgba(9, 11, 16, 0.58)';
      ctx.fillRect(gutterLeft, suddenPx - 25, playWidth, 22);

      ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textBaseline = 'middle';

      ctx.textAlign = 'right';
      ctx.fillStyle = '#f8fafc';
      ctx.fillText(`SUD+ ${settings.suddenPlus}`, centerX - 8, textY);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#4ade80';
      ctx.fillText(String(effectiveGreen), centerX + 10, textY);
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

    if (liftPx >= 26) {
      const textY = judgeY + 18;
      const centerX = gutterLeft + playWidth / 2;
      ctx.fillStyle = 'rgba(9, 11, 16, 0.58)';
      ctx.fillRect(gutterLeft, judgeY + 4, playWidth, 24);

      ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textBaseline = 'middle';

      ctx.textAlign = 'right';
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(`LIFT ${settings.lift}`, centerX - 8, textY);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#4ade80';
      ctx.fillText(String(effectiveGreen), centerX + 10, textY);
    }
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