import { JUDGE_ORDER } from './playAnalysis';
import type { PlayResultPayload, PlaySide } from './types';

const W = 1200;
const H = 675;
const FONT = 'system-ui, "Yu Gothic UI", "Hiragino Sans", sans-serif';
const COLORS = { bg: '#0c1018', card: '#141b27', line: '#273244', text: '#f1f5f9', sub: '#94a3b8', mine: '#38a3e0', best: '#d08a1e', slow: '#e0605a' };

/** リザルトを1枚の画像に描く。画面の撮影ではなく描き直すので、画面の大きさによらず同じ見た目になる */
export function drawResultImage(ctx: CanvasRenderingContext2D, result: PlayResultPayload, info: { appName: string; date: Date; side: PlaySide }): void {
  const { snapshot: s, analysis, summary, best } = result;
  const text = (t: string, x: number, y: number, size: number, color = COLORS.text, align: CanvasTextAlign = 'left', weight = 600, maxWidth?: number) => {
    ctx.font = `${weight} ${size}px ${FONT}`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(t, x, y, maxWidth);
  };
  const card = (x: number, y: number, w: number, h: number, title: string) => {
    ctx.fillStyle = COLORS.card;
    ctx.fillRect(x, y, w, h);
    text(title, x + 16, y + 26, 14, COLORS.sub);
  };
  const line = (points: readonly { x: number; y: number }[], x: number, y: number, w: number, h: number, color: string, dash: number[] = []) => {
    ctx.beginPath();
    points.forEach((p, i) => (i === 0 ? ctx.moveTo : ctx.lineTo).call(ctx, x + Math.min(1, p.x) * w, y + h - Math.min(1, Math.max(0, p.y)) * h));
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.setLineDash(dash);
    ctx.stroke();
    ctx.setLineDash([]);
  };

  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, H);
  text(`${result.levelLabel} (${result.tableTag})  ${result.traitLabel}`, 32, 50, 26, COLORS.text, 'left', 700, 860);
  text(`BPM ${result.bpm} × ${result.playbackRate.toFixed(2)}  ／  ${result.placementLabel}${result.laneOrder ? ` ${result.laneOrder.map((l) => l || '-').join('')}` : ''}${result.source ? '' : `  ／  Seed ${result.seed}`}`, 32, 78, 15, COLORS.sub, 'left', 500, 860);
  text(summary.clearLamp, W - 32, 50, 26, COLORS.text, 'right', 800);
  text(info.date.toLocaleString('ja-JP'), W - 32, 78, 15, COLORS.sub, 'right', 500);

  card(32, 98, 360, 250, 'SCORE');
  text(s.djLevel, 48, 184, 64, COLORS.mine, 'left', 800);
  text(String(s.exScore), 376, 172, 44, COLORS.text, 'right', 800);
  text(`/ ${s.maxPossibleEx}（${(s.scoreRate * 100).toFixed(2)}%）`, 376, 198, 16, COLORS.sub, 'right');
  const facts: [string, string][] = [
    ['MAX COMBO', String(s.maxCombo)],
    ['MISS COUNT', String(analysis.missCount)],
    ['COMBO BREAK', String(analysis.comboBreak)],
    ['自己ベストとの差', best ? `${s.exScore - best.exScore >= 0 ? '+' : ''}${s.exScore - best.exScore}` : '−'],
  ];
  facts.forEach(([k, v], i) => {
    text(k, 48, 238 + i * 28, 15, COLORS.sub);
    text(v, 376, 238 + i * 28, 18, COLORS.text, 'right', 700);
  });

  card(408, 98, 440, 250, '判定の内訳');
  text('FAST', 640, 124, 14, COLORS.mine, 'right');
  text('SLOW', 736, 124, 14, COLORS.slow, 'right');
  text('計', 832, 124, 14, COLORS.sub, 'right');
  JUDGE_ORDER.forEach((judge, i) => {
    const row = analysis.splits.find((x) => x.judge === judge)!;
    const y = 162 + i * 40;
    text(judge === 'PGREAT' ? 'PERFECT GREAT' : judge, 424, y, 17);
    text(String(row.fast), 640, y, 19, COLORS.text, 'right', 700);
    text(String(row.slow), 736, y, 19, COLORS.text, 'right', 700);
    text(String(row.fast + row.slow + row.none), 832, y, 19, COLORS.text, 'right', 700);
  });

  card(864, 98, 304, 250, 'レーン別の評価');
  const lanes = info.side === '2P' ? [...analysis.lanes.slice(1), analysis.lanes[0]] : analysis.lanes;
  lanes.forEach((l, i) => {
    const y = 152 + i * 25;
    text(l.lane === 0 ? '皿' : `${l.lane}鍵`, 880, y, 15, COLORS.sub);
    text(l.grade ?? '−', 990, y, 17, COLORS.text, 'right', 800);
    text(l.rate === null ? '−' : `${(l.rate * 100).toFixed(1)}%`, 1070, y, 15, COLORS.text, 'right');
    text(`ミス ${l.misses}`, 1152, y, 14, COLORS.sub, 'right');
  });

  const end = Math.max(1, result.chartDurationMs);
  card(32, 364, 560, 270, `ゲージ（${s.gaugeType.toUpperCase()} ${s.gauge.toFixed(0)}%）`);
  ctx.fillStyle = COLORS.line;
  if (s.gaugeType === 'normal') ctx.fillRect(48, 404 + 214 * 0.2, 528, 1);
  line(result.gaugeHistory.map((g) => ({ x: g.timeMs / end, y: g.gauge / 100 })), 48, 404, 528, 214, COLORS.mine);

  card(608, 364, 560, 270, best ? 'スコアの伸び方（青＝今回 ／ 橙の点線＝自己ベスト）' : 'スコアの伸び方');
  for (const [name, rate] of [['AAA', 8 / 9], ['AA', 7 / 9], ['A', 6 / 9]] as const) {
    const y = 404 + 214 * (1 - rate);
    ctx.fillStyle = COLORS.line;
    ctx.fillRect(624, y, 528, 1);
    text(name, 628, y - 3, 11, COLORS.sub);
  }
  const curve = (points: PlayResultPayload['analysis']['curve']) => points.map((p) => ({ x: p.timeMs / end, y: p.ex / s.maxPossibleEx }));
  if (best) line(curve(best.curve), 624, 404, 528, 214, COLORS.best, [8, 6]);
  line(curve(analysis.curve), 624, 404, 528, 214, COLORS.mine);
  text(info.appName, W - 32, H - 14, 13, COLORS.sub, 'right');
}

export async function saveResultImage(result: PlayResultPayload, info: { appName: string; date: Date; side: PlaySide }): Promise<void> {
  const canvas = document.createElement('canvas');
  canvas.width = W * 2;
  canvas.height = H * 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('画像を作れませんでした。');
  ctx.scale(2, 2);
  drawResultImage(ctx, result, info);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('画像を作れませんでした。');
  downloadBlob(blob, `result-${fileStamp(info.date)}.png`);
}

/** ファイル名に使う日時（20261228-153012） */
export function fileStamp(date: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
