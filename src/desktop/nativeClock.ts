import { invoke } from '@tauri-apps/api/core';
import { medianOf } from '../engine/clock';
import { clockOffset } from './clockSync';
import type { ClockSample } from './clockSync';

interface Reading {
  nowSec: number;
  heardSec: number | null;
  latencies: number[];
  glitches: number;
  lost: boolean;
}

const SYNC_MS = 500;
const KEPT = 20;
const HEARD_KEPT = 9;

/** Rust の時計と performance.now() の対応。0.5秒ごとに合わせ直す */
export interface NativeClock {
  /** Rust の時刻（秒）を performance.now() の目盛りに直す */
  toPerfMs: (sec: number) => number;
  /** その時刻に聞こえている、出力の時刻（秒） */
  heardSec: (perfMs: number) => number;
  /** 音を開き直したとき、前の対応を捨てて、聞こえ始めるまで待つ */
  restart: () => Promise<void>;
  onReading: (listener: (r: Reading) => void) => void;
}

export async function startNativeClock(): Promise<NativeClock> {
  const samples: ClockSample[] = [];
  const listeners: ((r: Reading) => void)[] = [];
  let offsetMs = 0;
  /** 出力の時刻 − Rust の時刻 */
  let heard: number[] = [];
  const sync = async (): Promise<Reading> => {
    const sentMs = performance.now();
    const r = await invoke<Reading>('clock');
    samples.push({ sentMs, gotMs: performance.now(), remoteMs: r.nowSec * 1000 });
    if (samples.length > KEPT) samples.shift();
    offsetMs = clockOffset(samples)!.offsetMs;
    if (r.heardSec !== null) heard = [...heard, r.heardSec - r.nowSec].slice(-HEARD_KEPT);
    for (const listener of listeners) listener(r);
    return r;
  };
  for (let i = 0; i < 10; i++) await sync();
  window.setInterval(() => void sync(), SYNC_MS);
  return {
    toPerfMs: (sec) => sec * 1000 + offsetMs,
    heardSec: (perfMs) => (perfMs - offsetMs) / 1000 + (heard.length === 0 ? 0 : medianOf(heard)),
    restart: async () => {
      heard = [];
      for (let i = 0; i < 40 && heard.length < 3; i++) {
        await sync();
        await new Promise((r) => setTimeout(r, 10));
      }
    },
    onReading: (listener) => void listeners.push(listener),
  };
}
