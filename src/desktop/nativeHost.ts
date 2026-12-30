import { Channel, invoke } from '@tauri-apps/api/core';
import { loadControllerMapping } from '../engine/gamepad';
import { clockOffset } from './clockSync';
import type { ClockSample } from './clockSync';
import { KEYS } from './host';
import type { Host } from './host';

type Message = { kind: 'lane'; lane: number; down: boolean; atSec: number } | { kind: 'other'; name: string; down: boolean; atSec: number };
interface NativeClock {
  nowSec: number;
  heardSec: number | null;
  latencies: number[];
  glitches: number;
}

/** Windows の仮想キー番号。左右の Shift は区別されずに届く */
const VK_SHIFT = 0x10;
const vkOf = (code: string): number => (code.startsWith('Key') ? code.charCodeAt(3) : VK_SHIFT);
const KEPT_SAMPLES = 20;

export function createNativeHost(): Host {
  const samples: ClockSample[] = [];
  let offsetMs = 0;
  /** 聞こえている所 − performance.now() */
  let heardOffsetMs: number | null = null;
  let pressToSoundMs: number[] = [];
  let glitches = 0;
  const sync = async () => {
    const sentMs = performance.now();
    const c = await invoke<NativeClock>('clock');
    samples.push({ sentMs, gotMs: performance.now(), remoteMs: c.nowSec * 1000 });
    if (samples.length > KEPT_SAMPLES) samples.shift();
    offsetMs = clockOffset(samples)?.offsetMs ?? 0;
    heardOffsetMs = c.heardSec === null ? null : (c.heardSec - c.nowSec) * 1000 - offsetMs;
    pressToSoundMs = pressToSoundMs.concat(c.latencies.map((s) => s * 1000));
    glitches = c.glitches;
  };
  const mapping = loadControllerMapping();
  return {
    name: 'PC版の試作（Rust の入力と音）',
    open: async (mode, onInput) => {
      const channel = new Channel<Message>();
      channel.onmessage = (m) => {
        if (m.kind === 'lane') onInput({ lane: m.lane, down: m.down, atMs: m.atSec * 1000 + offsetMs, arrivedMs: performance.now() });
      };
      const info = await invoke<{ mode: string; device: string; rate: number; period: number; buffer: number; bits: number }>('sound_open', { mode });
      await invoke('listen', { channel });
      for (let i = 0; i < 10; i++) await sync();
      window.setInterval(() => void sync(), 500);
      const ms = (frames: number) => ((frames * 1000) / info.rate).toFixed(2);
      return { rate: info.rate, description: `${info.mode} ${info.rate}Hz ${info.bits}bit 刻み${ms(info.period)}ms 並び${ms(info.buffer)}ms / ${info.device}` };
    },
    load: (id, data) => invoke('sound_load', new Uint8Array(data.buffer, data.byteOffset, data.byteLength), { headers: { 'sound-id': String(id) } }),
    setLaneSounds: (ids, gain) =>
      invoke('set_lanes', {
        mapping: { keys: Object.entries(KEYS).map(([code, lane]) => [vkOf(code), lane]), buttons: mapping.keys.map((b, i) => [b, i + 1]).filter(([b]) => b >= 0), axis: mapping.scratchAxis < 0 ? null : mapping.scratchAxis },
        sounds: ids.map((id) => [id, gain]),
      }),
    playAt: (id, gain, atMs) => void invoke('sound_play', { id, gain, atSec: atMs / 1000 }),
    stop: () => void invoke('sound_stop'),
    heardMs: (nowMs) => (heardOffsetMs === null ? null : nowMs + heardOffsetMs),
    stats: () => ({ pressToSoundMs, glitches }),
  };
}

export const saveReport = (text: string): Promise<string> => invoke('save_report', { text });
