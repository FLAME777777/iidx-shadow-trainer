import type { LaneBase, PlaySettings } from './types';

/**
 * 「STAGE FAILED」を出しておく時間。beatoraja と同じく、画面の見た目（スキン）で決まる。
 * beatoraja の形は ModernChic の 3.0秒、ほかは beatoraja の標準のスキンの 1.5秒
 */
const STAGE_FAILED_MS: Record<LaneBase, number> = { ac: 1500, beatoraja: 3000, lr2: 1500 };
export const stageFailedMs = ({ lanePreset, laneBase }: Pick<PlaySettings, 'lanePreset' | 'laneBase'>): number =>
  STAGE_FAILED_MS[lanePreset === 'custom' ? laneBase : lanePreset];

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
