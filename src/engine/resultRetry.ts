import type { Retry } from './quickRetry';

/** リザルトで5鍵・7鍵を押してから、やり直すまで。beatoraja の標準のスキンが、リザルトを閉じるのにかける時間 */
export const RESULT_RETRY_MS = 500;
const RETRY_LANES: Record<number, Retry> = { 5: 'shuffled', 7: 'same' };
export const isRetryLane = (lane: number): boolean => lane in RETRY_LANES;

/**
 * リザルトの5鍵（違う配置）と7鍵（同じ配置）。beatoraja と同じく、リザルトが閉じる時点で押しているかで決まる。
 * 早く離せば、ほかの白鍵と同じ（docs/specs/play-aids.md の AID-007）
 */
export class ResultRetry {
  private readonly held = new Set<number>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  press(lane: number, retry: (kind: Retry) => void): void {
    this.held.add(lane);
    this.timer ??= setTimeout(() => {
      const kind = RETRY_LANES[Math.min(...this.held)];
      this.cancel();
      retry(kind);
    }, RESULT_RETRY_MS);
  }

  /** 待っている間に全部離したら true */
  release(lane: number): boolean {
    if (this.timer === null || !this.held.delete(lane) || this.held.size > 0) return false;
    this.cancel();
    return true;
  }

  cancel(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.held.clear();
  }
}
