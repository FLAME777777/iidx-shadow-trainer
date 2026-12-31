/** 「STAGE FAILED」を出しておく時間。本家の映像（T2-04、2025-09-13）で約2秒 */
export const STAGE_FAILED_MS = 2000;

export type Retry = 'same' | 'shuffled';
interface Held {
  e1: boolean;
  e2: boolean;
}

/**
 * 「STAGE FAILED」が出ている間のやり直し（docs/specs/play-aids.md の AID-007）。E1 は違う配置、E2 は同じ配置。
 * 曲を終わらせたときから押したままの指は、一度離すまで押したことに数えない。両方押している間は何もしない。
 */
export class QuickRetry {
  private last: Held | null = null;
  private pressed: Held = { e1: false, e2: false };
  private fired = false;

  tick(onStage: boolean, held: Held): Retry | null {
    const { last, pressed } = this;
    this.last = onStage ? { ...held } : null;
    if (!onStage || last === null) {
      this.pressed = { e1: false, e2: false };
      this.fired = false;
      return null;
    }
    if (held.e1 !== last.e1) pressed.e1 = held.e1;
    if (held.e2 !== last.e2) pressed.e2 = held.e2;
    if (this.fired || pressed.e1 === pressed.e2) return null;
    this.fired = true;
    return pressed.e1 ? 'shuffled' : 'same';
  }
}
