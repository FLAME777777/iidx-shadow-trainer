import { ClockMap, normalizeEventTimestamp } from '../engine/clock';
import { KEYS } from './host';
import type { Host } from './host';

/** 比べるための、今の Web 版と同じ鳴らし方 */
export function createBrowserHost(): Host {
  let ctx: AudioContext;
  let clock: ClockMap | undefined;
  let laneIds: readonly number[] = [];
  let laneGain = 1;
  const bank = new Map<number, AudioBuffer>();
  const live = new Set<AudioBufferSourceNode>();
  const play = (id: number, gain: number, at: number) => {
    const buffer = bank.get(id);
    if (!buffer) return;
    const source = ctx.createBufferSource();
    const level = ctx.createGain();
    source.buffer = buffer;
    level.gain.value = gain;
    source.connect(level).connect(ctx.destination);
    source.onended = () => live.delete(source);
    live.add(source);
    source.start(at);
  };
  return {
    name: '今の Web 版と同じ鳴らし方',
    open: async (_mode, onInput) => {
      ctx = new AudioContext();
      await ctx.resume();
      const opened = new ClockMap(ctx, 9);
      clock = opened;
      window.setInterval(() => opened.sample(performance.now()), 500);
      const on = (down: boolean) => (e: KeyboardEvent) => {
        const lane = KEYS[e.code];
        if (lane === undefined || e.repeat) return;
        if (down) play(laneIds[lane], laneGain, 0);
        const now = performance.now();
        onInput({ lane, down, atMs: normalizeEventTimestamp(e.timeStamp, now), arrivedMs: now });
      };
      window.addEventListener('keydown', on(true));
      window.addEventListener('keyup', on(false));
      return { rate: ctx.sampleRate, description: `Web Audio ${ctx.sampleRate}Hz 刻み${(ctx.baseLatency * 1000).toFixed(2)}ms` };
    },
    load: async (id, data) => {
      const buffer = ctx.createBuffer(2, data.length / 2, ctx.sampleRate);
      for (const side of [0, 1]) buffer.copyToChannel(Float32Array.from({ length: data.length / 2 }, (_, i) => data[i * 2 + side]), side);
      bank.set(id, buffer);
    },
    setLaneSounds: async (ids, gain) => {
      laneIds = ids;
      laneGain = gain;
    },
    playAt: (id, gain, atMs) => play(id, gain, Math.max(0, atMs / 1000)),
    stop: () => live.forEach((s) => s.stop()),
    heardMs: (nowMs) => (!clock ? null : clock.isReady() ? clock.perfToChartMs(nowMs, (sec) => sec * 1000) : ctx.currentTime * 1000),
    stats: () => ({ pressToSoundMs: [], glitches: 0 }),
  };
}
