/** 「STAGE FAILED」を出しておく時間。本家の映像（T2-04、2025-09-13）で約2秒 */
export const STAGE_FAILED_MS = 2000;
/** E2＋E3 を押し続けて、やり直すまで。[UNSPECIFIED] 本家の値は未確認で、仮の値 */
export const RETRY_HOLD_MS = 1000;

/**
 * クイックリトライ。FAILED が出ている間に、E2＋E3 を押し続けていたら1回だけ知らせる。
 * 曲を終わらせたときから押したままでもよいが、数え始めるのは FAILED が出てから。
 */
export class QuickRetry {
  private since: number | null = null;
  private fired = false;

  tick(failedShown: boolean, held: boolean, nowMs: number): boolean {
    if (!failedShown || !held) {
      this.since = null;
      this.fired = false;
      return false;
    }
    this.since ??= nowMs;
    if (this.fired || nowMs - this.since < RETRY_HOLD_MS) return false;
    this.fired = true;
    return true;
  }
}
