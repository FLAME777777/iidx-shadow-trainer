/** BMS の音。ファイルの中身は端末の中だけで読み、どこにも送らない */
export interface BmsSound {
  /** BGM として勝手に鳴る音 */
  bgm: readonly { timeMs: number; id: string }[];
  /** ノーツの番号から、その音へ */
  keys: ReadonlyMap<number, string>;
  /** 番号から音へ。鳴らせるものだけ。読み込めなかったものは入らない */
  buffers: ReadonlyMap<string, AudioBuffer>;
}

export interface BmsSoundOptions {
  /** press は叩いた瞬間、auto は譜面どおりの時刻に鳴らす */
  keyMode: 'press' | 'auto';
  bgmVolume: number;
  keyVolume: number;
}

interface TimedSound {
  timeMs: number;
  id: string;
  key: boolean;
}

/** 譜面の時刻と、音声の時計の対応 */
export interface MixerClock {
  secAt: (chartMs: number) => number;
  rate: number;
}

/** 終わりの余韻を鳴らす長さの上限 */
const TAIL_SEC = 20;

/**
 * BGM とキー音を鳴らす。BGM は音声の時計で先に予約するので、画面が引っかかってもずれない。
 * 同じ番号の音は1つしか鳴らない（鳴っている途中でもう一度鳴らすと、前の音を止めて頭から）という BMS の決まりに合わせる。
 */
export class BmsMixer {
  private readonly ctx: BaseAudioContext;
  private readonly bgmGain: GainNode;
  private readonly keyGain: GainNode;
  private readonly sound: BmsSound;
  private readonly events: TimedSound[];
  private readonly live = new Map<string, AudioBufferSourceNode>();
  private readonly nodes = new Set<AudioBufferSourceNode>();
  private options: BmsSoundOptions;
  /** レーンごとの、音のあるノーツ */
  private readonly lanes: { timeMs: number; id: string }[][] = Array.from({ length: 8 }, () => []);
  private next = 0;

  constructor(ctx: BaseAudioContext, sound: BmsSound, notes: readonly { id: number; timeMs: number; l: number }[], options: BmsSoundOptions) {
    this.ctx = ctx;
    this.sound = sound;
    this.options = options;
    this.bgmGain = ctx.createGain();
    this.keyGain = ctx.createGain();
    this.connect(ctx.destination);
    this.setOptions(options);
    const keys = notes.flatMap((n): TimedSound[] => {
      const id = sound.keys.get(n.id);
      return id === undefined ? [] : [{ timeMs: n.timeMs, id, key: true }];
    });
    for (const n of notes) {
      const id = sound.keys.get(n.id);
      if (id !== undefined) this.lanes[n.l].push({ timeMs: n.timeMs, id });
    }
    this.events = [...sound.bgm.map((b): TimedSound => ({ ...b, key: false })), ...keys].sort((a, b) => a.timeMs - b.timeMs);
  }

  connect(target: AudioNode): void {
    this.bgmGain.connect(target);
    this.keyGain.connect(target);
  }

  setOptions(options: BmsSoundOptions): void {
    this.options = options;
    this.bgmGain.gain.value = options.bgmVolume;
    this.keyGain.gain.value = options.keyVolume;
  }

  /** 途中から始める。前に鳴り始めて、まだ続いているはずの音も、続きから鳴らす */
  rewind(chartMs: number, clock: MixerClock): void {
    this.stopAll();
    this.next = this.events.findIndex((e) => e.timeMs >= chartMs);
    if (this.next < 0) this.next = this.events.length;
    const ringing = new Map<string, TimedSound>();
    for (const e of this.events.slice(0, this.next)) if (this.plays(e)) ringing.set(e.id, e);
    for (const e of ringing.values()) {
      const offset = (chartMs - e.timeMs) / 1000;
      if (offset < (this.sound.buffers.get(e.id)?.duration ?? 0)) this.play(e.id, clock.secAt(chartMs), clock.rate, e.key, offset);
    }
  }

  schedule(horizonSec: number, clock: MixerClock): void {
    for (; this.next < this.events.length; this.next++) {
      const e = this.events[this.next];
      const at = clock.secAt(e.timeMs);
      if (at > horizonSec) return;
      if (!this.plays(e)) continue;
      // 予約が間に合わなかった音は、遅れた分だけ先から鳴らして、ほかの音とそろえる
      const late = Math.max(0, this.ctx.currentTime - at) * clock.rate;
      if (late < (this.sound.buffers.get(e.id)?.duration ?? 0)) this.play(e.id, at, clock.rate, e.key, late);
    }
  }

  /** 叩いた瞬間のキー音。空打ちでも鳴るように、そのレーンでいちばん近いノーツの音を使う */
  press(lane: number, chartMs: number, rate: number): void {
    if (this.options.keyMode !== 'press') return;
    const near = this.lanes[lane].reduce<{ timeMs: number; id: string } | null>(
      (best, n) => (best && Math.abs(best.timeMs - chartMs) <= Math.abs(n.timeMs - chartMs) ? best : n),
      null
    );
    if (near) this.play(near.id, this.ctx.currentTime, rate, true, 0);
  }

  /** 譜面が終わったあと、残りの BGM を余韻として流す */
  playTail(clock: MixerClock): void {
    this.schedule(this.ctx.currentTime + TAIL_SEC, clock);
    for (const node of this.live.values()) node.stop(this.ctx.currentTime + TAIL_SEC);
  }

  stopAll(): void {
    for (const node of this.nodes) node.stop();
    this.nodes.clear();
    this.live.clear();
  }

  dispose(): void {
    this.stopAll();
    this.bgmGain.disconnect();
    this.keyGain.disconnect();
  }

  private plays(e: TimedSound): boolean {
    return !e.key || this.options.keyMode === 'auto';
  }

  private play(id: string, atSec: number, rate: number, key: boolean, offsetSec: number): void {
    const buffer = this.sound.buffers.get(id);
    if (!buffer) return;
    const at = Math.max(this.ctx.currentTime, atSec);
    this.live.get(id)?.stop(at);
    const node = this.ctx.createBufferSource();
    node.buffer = buffer;
    // 速さを変えると高さも変わる。譜面の時刻とは、ずれない
    node.playbackRate.value = rate;
    node.connect(key ? this.keyGain : this.bgmGain);
    this.nodes.add(node);
    this.live.set(id, node);
    node.onended = () => {
      this.nodes.delete(node);
      if (this.live.get(id) === node) this.live.delete(id);
    };
    node.start(at, offsetSec);
  }
}
