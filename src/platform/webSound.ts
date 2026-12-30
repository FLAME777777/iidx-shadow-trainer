import type { SoundBus, SoundClip, SoundOutput, SoundVoice } from './sound';

const BANK = {};

/** Web Audio での音の出口 */
export function openWebSound(): SoundOutput {
  const ctx = new AudioContext();
  const gains = new WeakMap<SoundBus, GainNode>();
  let recorder: MediaStreamAudioDestinationNode | null = null;
  const openRecorder = () => (recorder ??= ctx.createMediaStreamDestination());
  return {
    bank: BANK,
    clock: ctx,
    sampleRate: ctx.sampleRate,
    get closed() {
      return ctx.state === 'closed';
    },
    wake: () => {
      if (ctx.state === 'suspended') void ctx.resume();
    },
    close: () => void ctx.close(),
    clip: (samples) => {
      const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
      buffer.copyToChannel(samples, 0);
      return buffer;
    },
    decode: (bytes) => ctx.decodeAudioData(bytes),
    bus: (volume) => {
      const gain = ctx.createGain();
      gain.gain.value = volume;
      gain.connect(ctx.destination);
      const bus: SoundBus = {
        setVolume: (v) => {
          gain.gain.value = v;
        },
        record: () => void gain.connect(openRecorder()),
        close: () => gain.disconnect(),
      };
      gains.set(bus, gain);
      return bus;
    },
    play: (clip: SoundClip, bus, { atSec, rate = 1, offsetSec = 0 }) => {
      const source = ctx.createBufferSource();
      // この出口の clip と decode が返すのは、どちらも AudioBuffer
      source.buffer = clip as AudioBuffer;
      source.playbackRate.value = rate;
      source.connect(gains.get(bus)!);
      source.start(atSec, offsetSec);
      return source as SoundVoice;
    },
    recording: () => openRecorder().stream,
  };
}
