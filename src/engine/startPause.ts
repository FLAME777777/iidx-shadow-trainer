/** 始める操作をしてから、カウントダウンに入るまでの空白 */
export const START_PAUSE_MS = 3000;
/** 1コマで進める上限。画面が固まった分や、別のタブを見ていた分で、空白を使い切らない */
const MAX_STEP_MS = 100;

/** プレイ前の空白時間。設定を開いている間などは、止めておける */
export class StartPause {
  private leftMs: number | null = null;
  private lastMs: number | null = null;

  get active(): boolean {
    return this.leftMs !== null;
  }

  begin(): void {
    this.leftMs = START_PAUSE_MS;
    this.lastMs = null;
  }

  cancel(): void {
    this.leftMs = null;
  }

  /** 1コマ進める。空白が終わったコマで1回だけ true */
  tick(nowMs: number, held: boolean): boolean {
    if (this.leftMs === null) return false;
    if (!held && this.lastMs !== null) this.leftMs -= Math.min(MAX_STEP_MS, Math.max(0, nowMs - this.lastMs));
    this.lastMs = nowMs;
    if (held || this.leftMs > 0) return false;
    this.leftMs = null;
    return true;
  }
}
