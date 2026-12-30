import { invoke } from '@tauri-apps/api/core';
import type { SoundBus, SoundClip, SoundDevice, SoundMode, SoundOutput, SoundVoice } from '../platform/sound';
import { openWebSound } from '../platform/webSound';
import { storageKey } from '../engine/identity';
import { storage } from '../platform/storage';
import type { NativeClock } from './nativeClock';

type Order =
  | { kind: 'play'; voice: number; clip: number; bus: number; gain: number; atSec: number; speed: number; offsetSec: number }
  | { kind: 'stop'; voice: number; atSec: number | null }
  | { kind: 'gain'; bus: number; gain: number }
  | { kind: 'unload'; clip: number };

interface Opened {
  mode: SoundMode;
  device: string;
  rate: number;
  leadSec: number;
}

const MODE_KEY = storageKey('sound-mode');
/** 選ばれている出力先が変わっていないかを見る間隔（時計を合わせる回数） */
const MOVED_EVERY = 4;
const PRESSES_KEPT = 50;
/** この出口で読んだ音は、開き直しても使える */
const BANK = {};

/** 左右の順に並べる。1つしかなければ、両方から同じ音を出す */
export function interleave(left: Float32Array, right: Float32Array = left): Float32Array<ArrayBuffer> {
  const out = new Float32Array(left.length * 2);
  for (let i = 0; i < left.length; i++) {
    out[i * 2] = left[i];
    out[i * 2 + 1] = right[i];
  }
  return out;
}

export async function openNativeSound(clock: NativeClock): Promise<{ open: (forReplay: boolean) => SoundOutput; device: SoundDevice }> {
  let wanted: SoundMode = storage.getItem(MODE_KEY) === 'exclusive' ? 'exclusive' : 'shared';
  let opened: Opened | null = null;
  let error: string | null = null;
  const loadMode = async () => {
    try {
      opened = await invoke<Opened>('sound_open', { mode: wanted });
      error = null;
      await clock.restart();
    } catch (e) {
      opened = null;
      error = String(e);
    }
  };
  await loadMode();
  /** 音の機器がなくても、同じ周波数で作っておけば、つないだときに鳴らせる */
  const rate = opened === null ? 48_000 : (opened as Opened).rate;

  let numbers = 0;
  const clipIds = new WeakMap<SoundClip, number>();
  const dropped = new FinalizationRegistry<number>((clip) => send({ kind: 'unload', clip }));
  let orders: Order[] = [];
  const flush = () => {
    if (orders.length > 0) void invoke('sound_send', { orders });
    orders = [];
  };
  /** 同じ処理の中で出した分は、1回にまとめて送る */
  const send = (order: Order) => {
    if (orders.push(order) === 1) queueMicrotask(flush);
  };
  const load = (samples: Float32Array<ArrayBuffer>, channels: number): { clip: SoundClip; done: Promise<void> } => {
    const id = ++numbers;
    const clip: SoundClip = { duration: samples.length / 2 / rate, length: samples.length / 2, numberOfChannels: channels };
    clipIds.set(clip, id);
    dropped.register(clip, id);
    return { clip, done: invoke('sound_load', new Uint8Array(samples.buffer), { headers: { 'sound-id': String(id), 'sound-rate': String(rate) } }) };
  };

  const heardSec = (perfMs = performance.now()): number => clock.heardSec(perfMs);
  const headSec = (): number => heardSec() + (opened?.leadSec ?? 0);

  const live = new Map<SoundVoice, number>();
  window.setInterval(() => {
    const now = heardSec();
    for (const [voice, endSec] of live) {
      if (endSec > now) continue;
      live.delete(voice);
      voice.onended?.();
    }
  }, 100);

  const buses = new WeakMap<SoundBus, { id: number; volume: number }>();
  const decoder = new OfflineAudioContext(2, 1, rate);
  const main = (): SoundOutput => {
    const voices = new Set<SoundVoice>();
    let closed = false;
    return {
      bank: BANK,
      clock: {
        get currentTime() {
          return headSec();
        },
        getOutputTimestamp: () => {
          const performanceTime = performance.now();
          return { contextTime: heardSec(performanceTime), performanceTime };
        },
      },
      sampleRate: rate,
      get closed() {
        return closed;
      },
      wake: () => undefined,
      close: () => {
        closed = true;
        for (const v of voices) v.stop();
      },
      clip: (samples) => {
        const { clip, done } = load(interleave(samples), 1);
        void done;
        return clip;
      },
      decode: async (bytes) => {
        const b = await decoder.decodeAudioData(bytes);
        const { clip, done } = load(interleave(b.getChannelData(0), b.numberOfChannels > 1 ? b.getChannelData(1) : undefined), b.numberOfChannels);
        await done;
        return clip;
      },
      bus: (volume) => {
        const state = { id: ++numbers, volume };
        const bus: SoundBus = {
          setVolume: (v) => {
            state.volume = v;
            send({ kind: 'gain', bus: state.id, gain: v });
          },
          record: () => undefined,
          close: () => undefined,
        };
        buses.set(bus, state);
        return bus;
      },
      play: (clip, bus, { atSec, rate: speed = 1, offsetSec = 0 }) => {
        const id = ++numbers;
        const { id: busId, volume } = buses.get(bus)!;
        const start = Math.max(atSec, headSec());
        send({ kind: 'play', voice: id, clip: clipIds.get(clip)!, bus: busId, gain: volume, atSec, speed, offsetSec });
        const voice: SoundVoice = {
          onended: null,
          stop: (at) => {
            send({ kind: 'stop', voice: id, atSec: at ?? null });
            if (live.has(voice)) live.set(voice, Math.min(live.get(voice)!, at ?? 0));
          },
        };
        voices.add(voice);
        live.set(voice, start + (clip.duration - offsetSec) / speed);
        return voice;
      },
      recording: () => new MediaStream(),
      keys: {
        plan: (plan) => {
          flush();
          const bus = plan && buses.get(plan.bus)!;
          void invoke('key_plan', { plan: plan && bus && { bus: bus.id, gain: bus.volume, lanes: plan.lanes.map((notes) => notes.map((n) => [n.timeMs, clipIds.get(n.clip)!])) } });
        },
        clock: (c) => void invoke('key_clock', { clock: c && { ...c, fromSec: c.fromSec - (opened?.leadSec ?? 0) } }),
      },
    };
  };

  /** 録画と見返しはブラウザの音で足りる。占有していると鳴らないので、その間だけ空ける */
  const forReplay = (): SoundOutput => {
    const out = openWebSound();
    if (opened?.mode !== 'exclusive') return out;
    void invoke('sound_close');
    const { close } = out;
    out.close = () => {
      close();
      void reopen();
    };
    return out;
  };

  const listeners = new Set<() => void>();
  let interrupted: () => void = () => undefined;
  let presses: number[] = [];
  let state: ReturnType<SoundDevice['state']> = { wanted, mode: wanted, name: '', pressMs: null, error };
  const publish = () => {
    const sorted = presses.toSorted((a, b) => a - b);
    state = { wanted, mode: opened?.mode ?? wanted, name: opened?.device ?? '', pressMs: sorted.length > 0 ? sorted[sorted.length >> 1] * 1000 : null, error };
    for (const l of listeners) l();
  };
  let opening = false;
  const reopen = async () => {
    if (opening) return;
    opening = true;
    interrupted();
    presses = [];
    await loadMode();
    opening = false;
    publish();
  };
  let readings = 0;
  clock.onReading((r) => {
    if (r.latencies.length > 0) {
      presses = [...presses, ...r.latencies].slice(-PRESSES_KEPT);
      publish();
    }
    if (r.lost) return void reopen();
    // 鳴っている間に出力先を変えると途切れるので、静かなときだけ付いていく
    if (++readings % MOVED_EVERY !== 0 || live.size > 0 || opening) return;
    if (opened) void invoke<boolean>('sound_moved').then((moved) => {
        if (moved && live.size === 0) void reopen();
      });
    else void reopen();
  });
  publish();
  return {
    open: (replay) => (replay ? forReplay() : main()),
    device: {
      state: () => state,
      subscribe: (listener) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
      setMode: (mode) => {
        wanted = mode;
        storage.setItem(MODE_KEY, mode);
        void reopen();
      },
      onInterrupt: (listener) => {
        interrupted = listener;
      },
    },
  };
}
