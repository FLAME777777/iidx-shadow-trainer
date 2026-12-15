import { beatToMs } from './generator';
import type { ChartData, PlaySettings } from './types';

export function computeEffectiveWhite(settings: PlaySettings): number {
  const sudden = settings.suddenEnabled ? settings.suddenPlus : 0;
  return Math.min(950, Math.max(0, sudden + settings.lift));
}

export function computeHiSpeed(bpm: number, greenNumber: number, effectiveWhite: number): number {
  const denom = Math.max(1, bpm * greenNumber);
  return (174.75 * (1000 - effectiveWhite)) / denom;
}

export function renderPlayfield(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  chart: ChartData,
  settings: PlaySettings,
  currentTimeMs: number,
  countdownMs = 0
): void {
  // 1. 漆黒背景
  ctx.fillStyle = '#090b10';
  ctx.fillRect(0, 0, width, height);

  const is2P = settings.side === '2P';
  const gutterLeft = is2P ? 12 : 40;
  const gutterRight = is2P ? 40 : 12;
  const playWidth = Math.max(120, width - gutterLeft - gutterRight);

  // 1P: [皿, 1..7] / 2P: [1..7, 皿]
  const laneOrder = is2P ? [1, 2, 3, 4, 5, 6, 7, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const scratchRatio = 1.65;
  const totalUnits = 7 + scratchRatio;
  const unitW = playWidth / totalUnits;

  const laneRects = new Map<number, { x: number; w: number }>();
  let cursorX = gutterLeft;
  for (const lane of laneOrder) {
    const w = lane === 0 ? unitW * scratchRatio : unitW;
    laneRects.set(lane, { x: cursorX, w });
    cursorX += w;
  }

  // 2. レーン背景と極細仕切り線
  for (const lane of laneOrder) {
    const rect = laneRects.get(lane)!;
    if (lane === 0) {
      ctx.fillStyle = '#130b0e';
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

  // 3. 緑数字・白数字・LIFT/SUDDEN+の座標変換
  const effectiveWhite = computeEffectiveWhite(settings);
  const liftPx = height * (Math.min(500, settings.lift) / 1000);
  const suddenPx = settings.suddenEnabled ? height * (Math.min(850, settings.suddenPlus) / 1000) : 0;
  const judgeY = height - liftPx;
  const visibleHeight = Math.max(20, height * ((1000 - effectiveWhite) / 1000));
  const visibleTimeMs = Math.max(60, settings.greenNumber * (5 / 3));

  const timeToY = (targetMs: number): number =>
    judgeY - ((targetMs - currentTimeMs) / visibleTimeMs) * visibleHeight;

  // 4. 小節線と拍線、外側の小節番号（1Pは左、2Pは右）
  const bpm = chart.config.bpm;
  const msPerMeasure = beatToMs(4, bpm);
  const leadInMs = beatToMs(chart.leadInBeats, bpm);
  const minVisibleMs = currentTimeMs - visibleTimeMs * 0.2;
  const maxVisibleMs = currentTimeMs + visibleTimeMs * 1.15;

  const firstMeasure = Math.max(0, Math.floor((minVisibleMs - leadInMs) / msPerMeasure));
  const lastMeasure = Math.min(
    chart.config.measures,
    Math.ceil((maxVisibleMs - leadInMs) / msPerMeasure)
  );

  ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = is2P ? 'left' : 'right';
  ctx.textBaseline = 'middle';
  const measureNumX = is2P ? gutterLeft + playWidth + 8 : gutterLeft - 8;

  for (let m = firstMeasure; m <= lastMeasure; m++) {
    const mTimeMs = leadInMs + m * msPerMeasure;
    const y = timeToY(mTimeMs);
    if (y >= suddenPx - 20 && y <= judgeY + 20) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(gutterLeft, y);
      ctx.lineTo(gutterLeft + playWidth, y);
      ctx.stroke();

      if (m < chart.config.measures) {
        ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
        ctx.fillText(String(m + 1), measureNumX, y);
      }
    }

    if (m < chart.config.measures) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
      for (let b = 1; b <= 3; b++) {
        const by = timeToY(mTimeMs + (msPerMeasure * b) / 4);
        if (by >= suddenPx && by <= judgeY) {
          ctx.beginPath();
          ctx.moveTo(gutterLeft, by);
          ctx.lineTo(gutterLeft + playWidth, by);
          ctx.stroke();
        }
      }
    }
  }

  // 5. 判定ライン直上の薄い白ハイライト
  const glowH = 26;
  const glowGrad = ctx.createLinearGradient(0, judgeY - glowH, 0, judgeY);
  glowGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
  glowGrad.addColorStop(1, 'rgba(255, 255, 255, 0.16)');
  ctx.fillStyle = glowGrad;
  ctx.fillRect(gutterLeft, judgeY - glowH, playWidth, glowH);

  // 6. ノーツ描画（本家準拠：白鍵=白 / 黒鍵=青 / 皿=赤、CN帯）
  const noteH = 8;
  const padX = 2;

  for (const note of chart.notes) {
    const endMs = note.endTimeMs ?? note.timeMs;
    if (endMs < currentTimeMs - 40) continue;
    if (note.timeMs > maxVisibleMs) break;

    const rect = laneRects.get(note.l);
    if (!rect) continue;

    const x = rect.x + padX;
    const w = Math.max(4, rect.w - padX * 2);
    const yStart = timeToY(note.timeMs);

    const isScratch = note.l === 0;
    const isBlueKey = !isScratch && note.l % 2 === 0;
    const fillColor = isScratch ? '#ff3b4e' : isBlueKey ? '#3b82f6' : '#f8fafc';

    if (note.type === 1 && note.endTimeMs !== undefined) {
      const yEnd = timeToY(note.endTimeMs);
      const clampedBottom = Math.min(yStart, judgeY);
      const clampedTop = Math.max(yEnd, 0);

      if (clampedBottom > clampedTop) {
        ctx.fillStyle = isBlueKey ? 'rgba(56, 189, 248, 0.45)' : 'rgba(226, 232, 240, 0.42)';
        ctx.fillRect(x + 3, clampedTop, Math.max(2, w - 6), clampedBottom - clampedTop);

        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x + 3.5, clampedTop, Math.max(2, w - 7), clampedBottom - clampedTop);
      }

      if (yStart <= judgeY + 4) {
        ctx.fillStyle = fillColor;
        ctx.fillRect(x, yStart - noteH, w, noteH);
      }
      if (yEnd <= judgeY + 4) {
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(x, yEnd - noteH, w, noteH);
      }
    } else {
      if (yStart < -noteH || yStart > judgeY + 6) continue;
      ctx.fillStyle = fillColor;
      ctx.fillRect(x, yStart - noteH, w, noteH);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.fillRect(x, yStart - noteH, w, 2);
    }
  }

  // 7. 赤い判定ライン
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(gutterLeft, judgeY - 2, playWidth, 3);

  // 8. 壁型 SUDDEN+（上部シャッター壁）
  if (settings.suddenEnabled && suddenPx > 0) {
    const wallGrad = ctx.createLinearGradient(0, 0, 0, suddenPx);
    wallGrad.addColorStop(0, '#141923');
    wallGrad.addColorStop(1, '#1e2636');
    ctx.fillStyle = wallGrad;
    ctx.fillRect(gutterLeft, 0, playWidth, suddenPx);

    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(gutterLeft, suddenPx - 3, playWidth, 3);

    if (suddenPx >= 28) {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
      ctx.font = '700 12px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`SUDDEN+  ${settings.suddenPlus}`, gutterLeft + playWidth / 2, suddenPx - 14);
    }
  }

  // 9. 壁型 LIFT（下部土台壁）
  if (liftPx > 0) {
    const liftGrad = ctx.createLinearGradient(0, judgeY, 0, height);
    liftGrad.addColorStop(0, '#1c2230');
    liftGrad.addColorStop(1, '#10141c');
    ctx.fillStyle = liftGrad;
    ctx.fillRect(gutterLeft, judgeY + 1, playWidth, liftPx);

    if (liftPx >= 26) {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.9)';
      ctx.font = '700 12px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`LIFT  ${settings.lift}`, gutterLeft + playWidth / 2, judgeY + 18);
    }
  }

  // 10. スタート準備カウントダウン（READY表示）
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
}