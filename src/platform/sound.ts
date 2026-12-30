import type { AudioContextLike } from '../engine/clock';
import { openWebSound } from './webSound';

/** 読み込んだ1つの音 */
export interface SoundClip {
  /** 秒 */
  readonly duration: number;
  readonly length: number;
  readonly numberOfChannels: number;
}

/** 鳴っている（または予約した）1つの音 */
export interface SoundVoice {
  onended: (() => void) | null;
  /** 時刻を省くと、すぐ止める */
  stop: (atSec?: number) => void;
}

/** まとめて大きさを変えられる通り道 */
export interface SoundBus {
  setVolume: (volume: number) => void;
  /** 録画にも流す */
  record: () => void;
  close: () => void;
}

export interface PlayOptions {
  /** clock の目盛りの時刻 */
  atSec: number;
  rate?: number;
  /** 音の途中から始める */
  offsetSec?: number;
}

/** 音の出口。時刻はすべて clock の目盛り */
export interface SoundOutput {
  /** これが同じ出口どうしは、読み込んだ音を使い回せる */
  readonly bank: object;
  readonly clock: AudioContextLike;
  readonly sampleRate: number;
  /** 閉じられて、もう使えない */
  readonly closed: boolean;
  /** 止められていたら起こす */
  wake: () => void;
  close: () => void;
  /** 計算して作った音 */
  clip: (samples: Float32Array<ArrayBuffer>) => SoundClip;
  /** 音のファイルを読む。読めなければ失敗する */
  decode: (bytes: ArrayBuffer) => Promise<SoundClip>;
  bus: (volume: number) => SoundBus;
  play: (clip: SoundClip, bus: SoundBus, options: PlayOptions) => SoundVoice;
  /** 録画に渡す音。呼んだあとに record した通り道だけが流れる */
  recording: () => MediaStream;
  /** 叩いた音を、画面を通さずに鳴らす。なければ、叩いたと分かってから play で鳴らす */
  readonly keys?: KeyVoices;
}

export interface KeyVoices {
  /** レーンごとの、音のあるノーツ。時刻の順 */
  plan: (plan: { bus: SoundBus; lanes: readonly (readonly { timeMs: number; clip: SoundClip }[])[] } | null) => void;
  /** 譜面の時刻との対応。null の間は鳴らない */
  clock: (clock: KeyClock | null) => void;
}

export interface KeyClock {
  /** 譜面の 0 が聞こえる時刻（clock の目盛り） */
  zeroSec: number;
  /** これより前は、まだ始まっていない */
  fromSec: number;
  speed: number;
  /** 判定のずれの補正 */
  pressOffsetMs: number;
}

/** 共有は、ほかのアプリと一緒に鳴る。排他は遅れが小さいが、ほかのアプリの音は止まる */
export type SoundMode = 'shared' | 'exclusive';

/** 選べる音の機器。ブラウザにはない */
export interface SoundDevice {
  state: () => {
    wanted: SoundMode;
    /** 実際に開けた方。排他が使えない機器では、共有になる */
    mode: SoundMode;
    name: string;
    /** 叩いてから鳴るまでの見積もり */
    pressMs: number | null;
    error: string | null;
  };
  subscribe: (listener: () => void) => () => void;
  setMode: (mode: SoundMode) => void;
  /** 出力先が消えるなどして、開き直す直前に呼ばれる */
  onInterrupt: (listener: () => void) => void;
}

let device: SoundDevice | null = null;
export const soundDevice = (): SoundDevice | null => device;
export function setSoundDevice(next: SoundDevice | null): void {
  device = next;
}

let open: (forReplay: boolean) => SoundOutput = openWebSound;

/** 音の出口を差し替える。null で、ブラウザの音に戻す */
export function setSoundOutput(next: ((forReplay: boolean) => SoundOutput) | null): void {
  open = next ?? openWebSound;
}

/** forReplay は、リプレイを見る（録画する）とき。叩いた音の速さは要らない */
export const openSound = (forReplay = false): SoundOutput => open(forReplay);
