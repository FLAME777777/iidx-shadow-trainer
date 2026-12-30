import type { SoundBus, SoundClip, SoundOutput, SoundVoice } from '../../platform/sound';

/** BMS の音。ファイルの中身は端末の中だけで読み、どこにも送らない */
export interface BmsSound {
  /** BGM として勝手に鳴る音 */
  bgm: readonly { timeMs: number; id: string }[];
  /** ノーツの番号から、その音へ */
  keys: ReadonlyMap<number, string>;
  /** 番号から音へ。鳴らせるものだけ。読み込めなかったものは入らない */
  buffers: ReadonlyMap<string, SoundClip>;
}

export interface BmsSoundOptions {
  /** press は叩いた瞬間、auto は譜面どおりの時刻に鳴らす */
  keyMode: 'press' | 'auto';
  bgmVolume: number;
  keyVolume: number;
  /** 判定のずれの補正。叩いた時刻に、いちばん近いノーツを選ぶのに使う */
  pressOffsetMs: number;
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
  /** 譜面の 0 が聞こえる時刻と、始まる時刻。音のずれの補正は含まない */
  zeroSec: number;
  fromSec: number;
}

/** 終わりの余韻を鳴らす長さの上限 */
const TAIL_SEC = 20;

/**
 * BGM とキー音を鳴らす。BGM は音声の時計で先に予約するので、画面が引っかかってもずれない。
 * 同じ番号の音は1つしか鳴らない（鳴っている途中でもう一度鳴らすと、前の音を止めて頭から）という BMS の決まりに合わせる。
 */
export class BmsMixer {
  private readonly out: SoundOutput;
  private readonly bgm: SoundBus;
  private readonly keys: SoundBus;
  private readonly sound: BmsSound;
  private readonly events: TimedSound[];
  private readonly live = new Map<string, SoundVoice>();
  private readonly nodes = new Set<SoundVoice>();
  private options: BmsSoundOptions;
  /** レーンごとの、音のあるノーツ */
  private readonly lanes: { timeMs: number; id: string }[][] = Array.from({ length: 8 }, () => []);
  private next = 0;

  constructor(out: SoundOutput, sound: BmsSound, notes: readonly { id: number; timeMs: number; l: number }[], options: BmsSoundOptions) {
    this.out = out;
    this.sound = sound;
    this.options = options;
    this.bgm = out.bus(options.bgmVolume);
    this.keys = out.bus(options.keyVolume);
    const keys = notes.flatMap((n): TimedSound[] => {
      const id = sound.keys.get(n.id);
      return id === undefined ? [] : [{ timeMs: n.timeMs, id, key: true }];
    });
    for (const n of notes) {
      const id = sound.keys.get(n.id);
      if (id !== undefined) this.lanes[n.l].push({ timeMs: n.timeMs, id });
    }
    out.keys?.plan({
      bus: this.keys,
      lanes: this.lanes.map((lane) => lane.flatMap(({ timeMs, id }) => {
        const clip = sound.buffers.get(id);
        return clip ? [{ timeMs, clip }] : [];
      })),
    });
    this.events = [...sound.bgm.map((b): TimedSound => ({ ...b, key: false })), ...keys].sort((a, b) => a.timeMs - b.timeMs);
  }

  /** 録画にも流す */
  record(): void {
    this.bgm.record();
    this.keys.record();
  }

  setOptions(options: BmsSoundOptions): void {
    this.options = options;
    this.bgm.setVolume(options.bgmVolume);
    this.keys.setVolume(options.keyVolume);
  }

  /** 叩いた音を出口に任せているときに、譜面との時刻の対応を伝える */
  syncKeys(clock: MixerClock): void {
    const { keyMode, pressOffsetMs } = this.options;
    this.out.keys?.clock(keyMode === 'press' ? { zeroSec: clock.zeroSec, fromSec: clock.fromSec, speed: clock.rate, pressOffsetMs } : null);
  }

  /** 途中から始める。前に鳴り始めて、まだ続いているはずの音も、続きから鳴らす */
  rewind(chartMs: number, clock: MixerClock): void {
    this.stopAll();
    this.syncKeys(clock);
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
      const late = Math.max(0, this.out.clock.currentTime - at) * clock.rate;
      if (late < (this.sound.buffers.get(e.id)?.duration ?? 0)) this.play(e.id, at, clock.rate, e.key, late);
    }
  }

  /** 叩いた瞬間のキー音。空打ちでも鳴るように、そのレーンでいちばん近いノーツの音を使う */
  press(lane: number, chartMs: number, rate: number): void {
    // 出口がレーンの音を知っていれば、もう鳴っている
    if (this.options.keyMode !== 'press' || this.out.keys) return;
    const near = this.lanes[lane].reduce<{ timeMs: number; id: string } | null>(
      (best, n) => (best && Math.abs(best.timeMs - chartMs) <= Math.abs(n.timeMs - chartMs) ? best : n),
      null
    );
    if (near) this.play(near.id, this.out.clock.currentTime, rate, true, 0);
  }

  /** 譜面が終わったあと、残りの BGM を余韻として流す */
  playTail(clock: MixerClock): void {
    this.out.keys?.clock(null);
    this.schedule(this.out.clock.currentTime + TAIL_SEC, clock);
    for (const node of this.live.values()) node.stop(this.out.clock.currentTime + TAIL_SEC);
  }

  stopAll(): void {
    this.out.keys?.clock(null);
    for (const node of this.nodes) node.stop();
    this.nodes.clear();
    this.live.clear();
  }

  dispose(): void {
    this.stopAll();
    this.out.keys?.plan(null);
    this.bgm.close();
    this.keys.close();
  }

  private plays(e: TimedSound): boolean {
    return !e.key || this.options.keyMode === 'auto';
  }

  private play(id: string, atSec: number, rate: number, key: boolean, offsetSec: number): void {
    const buffer = this.sound.buffers.get(id);
    if (!buffer) return;
    const at = Math.max(this.out.clock.currentTime, atSec);
    this.live.get(id)?.stop(at);
    // 速さを変えると高さも変わる。譜面の時刻とは、ずれない
    const node = this.out.play(buffer, key ? this.keys : this.bgm, { atSec: at, rate, offsetSec });
    this.nodes.add(node);
    this.live.set(id, node);
    node.onended = () => {
      this.nodes.delete(node);
      if (this.live.get(id) === node) this.live.delete(id);
    };
  }
}
