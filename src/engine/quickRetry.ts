/** 「STAGE FAILED」を出しておく時間。本家の映像（T2-04、2025-09-13）で約2秒 */
export const STAGE_FAILED_MS = 2000;
/** E2＋E3 を押し続けて、やり直すまで */
export const RETRY_HOLD_MS = 1000;
/** 「STAGE FAILED」が消えるときに、これだけ押し続けていれば、やり直す */
export const RETRY_AT_CLOSE_MS = 500;

export type Retry = 'same' | 'shuffled';
interface Held {
  e1: boolean;
  e2: boolean;
  e3: boolean;
}

/**
 * FAILED が出ている間のやり直し（docs/specs/play-aids.md の AID-007）。
 * E1 は違う配置、E2 は同じ配置。曲を終わらせたときから押したままの指は、押したことに数えない。
 * E2＋E3 は同じ配置で、長さで決める。押したままでもよいが、数え始めるのは FAILED が出てから。
 */
export class QuickRetry {
  private stage = false;
  private since: number | null = null;
  private last: Held | null = null;
  /** 新しく押した E2 を、ほかのボタンと重ねずに押している */
  private e2Alone = false;
  private fired = false;

  /** screen は、今の画面。stage は「STAGE FAILED」、result は FAILED のリザルト */
  tick(screen: 'stage' | 'result' | null, held: Held, nowMs: number): Retry | null {
    const { last } = this;
    const closed = this.stage && screen === 'result';
    this.stage = screen === 'stage';
    if (screen === null) {
      this.since = this.last = null;
      this.e2Alone = this.fired = false;
      return null;
    }
    this.last = { ...held };
    this.since = held.e2 && held.e3 ? (this.since ?? nowMs) : null;
    if (last === null || this.fired) return null;

    if (held.e2 && !last.e2) this.e2Alone = true;
    if (held.e1 || held.e3) this.e2Alone = false;
    const heldMs = this.since === null ? 0 : nowMs - this.since;
    let retry: Retry | null = null;
    if (held.e1 && !last.e1 && !held.e2) retry = 'shuffled';
    else if (this.e2Alone && !held.e2) retry = 'same';
    else if (heldMs >= RETRY_HOLD_MS || (closed && heldMs >= RETRY_AT_CLOSE_MS)) retry = 'same';
    if (!held.e2) this.e2Alone = false;
    this.fired = retry !== null;
    return retry;
  }
}
