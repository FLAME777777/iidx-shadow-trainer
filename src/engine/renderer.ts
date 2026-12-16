import { timeMsToBeatAndBpm } from './generator';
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
  countdownMs = 0,
  activeLanes?: boolean[]
): { currentBeat: number; currentBpm: number; effectiveGreen: number } {
  // 1. 漆黒背景
  ctx.fillStyle = '#090b10';
  ctx.fillRect(0, 0, width, height);

  const is2P = settings.side === '2P';
  const gutterLeft = is2P ? 12 : 40;
  const gutterRight = is2P ? 40 : 12;
  const playWidth = Math.max(120, width - gutterLeft - gutterRight);

  // 本家準拠のレーン幅比率（白鍵1.22 : 黒鍵1.00 : 皿2.00）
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

  // 3. 拍ベース座標変換（ソフランのBPM変化に本家と同じ挙動で完全追従）
  const { beat: currentBeat, bpm: currentBpm } = timeMsToBeatAndBpm(
    chart.bpmTimeline,
    currentTimeMs
  );
  const effectiveWhite = computeEffectiveWhite(settings);
  const liftPx = height * (Math.min(500, settings.lift) / 1000);
  const suddenPx = settings.suddenEnabled ? height * (Math.min(850, settings.suddenPlus) / 1000) : 0;
  const judgeY = height - liftPx;
  const visibleHeight = Math.max(20, height * ((1000 - effectiveWhite) / 1000));

  const visibleTimeAtRefMs = Math.max(60, settings.greenNumber * (5 / 3));
  const visibleBeats = (visibleTimeAtRefMs / 60_000) * chart.referenceBpm;
  const effectiveGreen = Math.max(
    1,
    Math.round(settings.greenNumber * (chart.referenceBpm / Math.max(1, currentBpm)))
  );

  const beatToY = (targetBeat: number): number =>
    judgeY - ((targetBeat - currentBeat) / visibleBeats) * visibleHeight;

  // 3.5 キービーム（長さスライダー対応）
  if (activeLanes && settings.keyBeamLength > 0) {
    const beamH = Math.max(12, (judgeY - suddenPx) * (settings.keyBeamLength / 100));
    for (const lane of laneOrder) {
      if (!activeLanes[lane]) continue;
      const rect = laneRects.get(lane);
      if (!rect) continue;
      const grad = ctx.createLinearGradient(0, judgeY - beamH, 0, judgeY);
      if (lane === 0) {
        grad.addColorStop(0, 'rgba(255, 59, 78, 0)');
        grad.addColorStop(1, 'rgba(255, 59, 78, 0.45)');
      } else if (lane % 2 === 0) {
        grad.addColorStop(0, 'rgba(59, 130, 246, 0)');
        grad.addColorStop(1, 'rgba(59, 130, 246, 0.48)');
      } else {
        grad.addColorStop(0, 'rgba(248, 250, 252, 0)');
        grad.addColorStop(1, 'rgba(248, 250, 252, 0.36)');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(rect.x + 1, judgeY - beamH, rect.w - 2, beamH);
    }
  }

  // 4. 小節線・拍線・BPM変化線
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

  // BPM変化ポイントの緑マーカー（ソフラン視認用）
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
      ctx.fillText(`BPM ${seg.bpm}`, gutterLeft + playWidth - 6, y - 7);
    }
  }

  // 5. 判定ライン直上の薄い白ハイライト
  const glowH = 26;
  const glowGrad = ctx.createLinearGradient(0, judgeY - glowH, 0, judgeY);
  glowGrad.addColorStop(0, 'rgba(255, 255, 255, 0)');
  glowGrad.addColorStop(1, 'rgba(255, 255, 255, 0.16)');
  ctx.fillStyle = glowGrad;
  ctx.fillRect(gutterLeft, judgeY - glowH, playWidth, glowH);

  // 6. ノーツ描画
  const noteH = 8;
  const padX = 2;

  for (const note of chart.notes) {
    const endBeat = note.end ?? note.t;
    if (endBeat < minVisibleBeat) continue;
    if (note.t > maxVisibleBeat) break;

    const rect = laneRects.get(note.l);
    if (!rect) continue;

    const x = rect.x + padX;
    const w = Math.max(4, rect.w - padX * 2);
    const yStart = beatToY(note.t);

    const isScratch = note.l === 0;
    const isBlueKey = !isScratch && note.l % 2 === 0;
    const fillColor = isScratch ? '#ff3b4e' : isBlueKey ? '#3b82f6' : '#f8fafc';

    if (note.type === 1 && note.end !== undefined) {
      const yEnd = beatToY(note.end);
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

  // 8. 壁型 SUDDEN+（白数字の横に緑数字を緑文字で併記）
  if (settings.suddenEnabled && suddenPx > 0) {
    const wallGrad = ctx.createLinearGradient(0, 0, 0, suddenPx);
    wallGrad.addColorStop(0, '#141923');
    wallGrad.addColorStop(1, '#1e2636');
    ctx.fillStyle = wallGrad;
    ctx.fillRect(gutterLeft, 0, playWidth, suddenPx);

    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(gutterLeft, suddenPx - 3, playWidth, 3);

    if (suddenPx >= 26) {
      const textY = suddenPx - 14;
      const centerX = gutterLeft + playWidth / 2;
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

  // 9. 壁型 LIFT（白数字の横に緑数字を緑文字で併記）
  if (liftPx > 0) {
    const liftGrad = ctx.createLinearGradient(0, judgeY, 0, height);
    liftGrad.addColorStop(0, '#1c2230');
    liftGrad.addColorStop(1, '#10141c');
    ctx.fillStyle = liftGrad;
    ctx.fillRect(gutterLeft, judgeY + 1, playWidth, liftPx);

    if (liftPx >= 26) {
      const textY = judgeY + 18;
      const centerX = gutterLeft + playWidth / 2;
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

  // 10. スタート準備カウントダウン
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

  return { currentBeat, currentBpm, effectiveGreen };
}