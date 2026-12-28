import { medianOf } from './clock';

export interface FrameHitch {
  /** 譜面のどこで起きたか（ms） */
  chartMs: number;
  /** 前のコマからの間隔 */
  gapMs: number;
  /** 前のコマの描画にかかった時間。短いのに間隔が長ければ、アプリの外（GPU・ブラウザ・ほかのソフト）が原因 */
  workMs: number;
  /** 実時間に対する譜面の進みのずれ。大きければ、音声の時計が飛んでいる */
  slipMs: number;
}

export interface FrameReport {
  frames: number;
  hz: number;
  /** 起きた数。hitches には大きい順に HITCHES_KEPT 件だけ残す */
  hitchCount: number;
  worstGapMs: number;
  maxWorkMs: number;
  hitches: FrameHitch[];
}

const HITCHES_KEPT = 20;
/** 音声の時計のずれとして見えるのは、これくらいから */
const SLIP_MS = 4;
const round = (v: number): number => Number(v.toFixed(1));

/** 1プレイのあいだのコマの乱れを記録する。毎コマ呼ぶので、数字を足すだけにする */
export class FrameLog {
  private gaps: number[] = [];
  private works: number[] = [];
  private slips: number[] = [];
  private charts: number[] = [];
  private last: { at: number; chartMs: number } | null = null;

  reset(): void {
    this.gaps = [];
    this.works = [];
    this.slips = [];
    this.charts = [];
    this.last = null;
  }

  /** 止まっているあいだの間隔は数えない */
  pause(): void {
    this.last = null;
  }

  frame(at: number, chartMs: number, rate: number, workMs: number): void {
    if (this.last) {
      const gap = at - this.last.at;
      this.gaps.push(gap);
      this.slips.push(chartMs - this.last.chartMs - gap * rate);
      this.charts.push(chartMs);
      this.works.push(workMs);
    }
    this.last = { at, chartMs };
  }

  report(): FrameReport | null {
    if (this.gaps.length < 30) return null;
    const usual = medianOf(this.gaps);
    const hitches: FrameHitch[] = [];
    this.gaps.forEach((gapMs, i) => {
      // 1コマ飛んだときの間隔はふつうの2倍。その手前で区切る
      if (gapMs > usual * 1.6 || Math.abs(this.slips[i]) > SLIP_MS) {
        hitches.push({ chartMs: Math.round(this.charts[i]), gapMs: round(gapMs), workMs: round(this.works[i]), slipMs: round(this.slips[i]) });
      }
    });
    const size = (h: FrameHitch) => Math.max(h.gapMs - usual, Math.abs(h.slipMs));
    return {
      frames: this.gaps.length,
      hz: Math.round(1000 / usual),
      hitchCount: hitches.length,
      worstGapMs: round(this.gaps.reduce((m, v) => Math.max(m, v), 0)),
      maxWorkMs: round(this.works.reduce((m, v) => Math.max(m, v), 0)),
      hitches: hitches.sort((a, b) => size(b) - size(a)).slice(0, HITCHES_KEPT),
    };
  }
}
