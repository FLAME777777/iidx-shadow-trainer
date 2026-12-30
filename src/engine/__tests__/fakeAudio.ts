/** 鳴らし方の順番と中身を記録するだけの、偽の AudioContext */
export function fakeAudio() {
  const log: string[] = [];
  const contexts: { currentTime: number; state: string; destination: object }[] = [];
  const hash = (data: Float32Array): string => {
    let h = 0x811c9dc5;
    for (const byte of new Uint8Array(data.buffer)) h = Math.imul(h ^ byte, 0x01000193) >>> 0;
    return h.toString(16);
  };
  const n = (v: number): string => String(Number(v.toFixed(6)));
  let voices = 0;

  class FakeAudioContext {
    currentTime = 0;
    state = 'running';
    sampleRate = 8000;
    baseLatency = 0.01;
    destination = { name: 'out' };
    constructor() {
      contexts.push(this);
    }
    resume(): Promise<void> {
      this.state = 'running';
      log.push('resume');
      return Promise.resolve();
    }
    close(): Promise<void> {
      this.state = 'closed';
      log.push('close');
      return Promise.resolve();
    }
    createBuffer(channels: number, length: number, rate: number) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return {
        length,
        numberOfChannels: channels,
        sampleRate: rate,
        duration: length / rate,
        getChannelData: (i: number) => data[i],
        copyToChannel: (from: Float32Array, i: number) => data[i].set(from),
        get name() {
          return `${length}:${hash(data[0])}`;
        },
      };
    }
    decodeAudioData(bytes: ArrayBuffer) {
      return Promise.resolve({ name: `file${bytes.byteLength}`, length: 100, numberOfChannels: 1, duration: 100 });
    }
    createMediaStreamDestination() {
      return { name: 'rec', stream: 'stream' };
    }
    createGain() {
      const to: string[] = [];
      return {
        gain: { value: 1 },
        connect: (t: { name: string }) => void to.push(t.name),
        disconnect: () => void to.splice(0),
        get name() {
          return `${n((this as { gain: { value: number } }).gain.value)}>${to.join('+')}`;
        },
      };
    }
    createBufferSource() {
      const id = ++voices;
      let to: { name: string } | null = null;
      return {
        buffer: null as { name: string } | null,
        playbackRate: { value: 1 },
        onended: null,
        connect: (t: { name: string }) => void (to = t),
        start(at = 0, offset = 0) {
          log.push(`#${id} ${this.buffer?.name} @${n(at)}${offset ? ` +${n(offset)}` : ''}${this.playbackRate.value === 1 ? '' : ` x${this.playbackRate.value}`} ${to?.name}`);
        },
        stop: (at?: number) => void log.push(`#${id} stop${at === undefined ? '' : ` @${n(at)}`}`),
      };
    }
  }
  return { FakeAudioContext, log, contexts, take: () => log.splice(0) };
}
