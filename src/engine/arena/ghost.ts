import { JUDGE_TIMINGS, JudgeEngine } from '../judge';
import { FRAME_SETTLE_MS } from '../playSession';
import type { PlayerOptions } from './protocol';
import type { ChartData, JudgeTiming } from '../types';

/** 相手の打鍵1つを、[レーン, 押した=0・離した=1, 譜面の時刻] の3つの数で表す */
export const EVENT_SIZE = 3;
export const MAX_EVENTS = 400;

/** 届いた打鍵の並びを確かめる。1つでもおかしければ、全部捨てる */
export function cleanEvents(raw: unknown): number[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length % EVENT_SIZE !== 0 || raw.length > MAX_EVENTS * EVENT_SIZE) return null;
  for (let i = 0; i < raw.length; i += EVENT_SIZE) {
    const [lane, kind, ms] = raw.slice(i, i + EVENT_SIZE) as unknown[];
    if (!Number.isInteger(lane) || (lane as number) < 0 || (lane as number) > 7 || (kind !== 0 && kind !== 1) || typeof ms !== 'number' || !Number.isFinite(ms)) return null;
  }
  return raw as number[];
}

/**
 * 相手のレーン。届いた打鍵を、少し遅らせた時刻で流して判定まで再現する。
 * 見せるためだけのもので、順位には使わない（順位は、最後に部屋が採点し直して決める）。
 */
export class GhostLane {
  readonly judge = new JudgeEngine();
  readonly activeLanes: boolean[] = new Array<boolean>(8).fill(false);
  private next = 0;

  constructor(chart: ChartData, { gaugeType, gaugeShift }: Pick<PlayerOptions, 'gaugeType' | 'gaugeShift'>, judgeTiming: JudgeTiming) {
    this.judge.reset(chart.notes, gaugeType, JUDGE_TIMINGS[judgeTiming], gaugeShift);
  }

  /** events は、対戦の始めから届いた打鍵すべて（後ろに足されていく） */
  advance(events: readonly number[], chartMs: number, perfMs: number): void {
    for (; this.next < events.length && events[this.next + 2] <= chartMs; this.next += EVENT_SIZE) {
      const [lane, kind, ms] = events.slice(this.next, this.next + EVENT_SIZE);
      this.judge.update(ms - FRAME_SETTLE_MS, perfMs);
      this.activeLanes[lane] = kind === 0;
      this.judge.handleInput(lane, kind === 0 ? 'press' : 'release', ms, perfMs);
    }
    this.judge.update(chartMs - FRAME_SETTLE_MS, perfMs);
  }
}
