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
}

let open: () => SoundOutput = openWebSound;

/** 音の出口を差し替える。null で、ブラウザの音に戻す */
export function setSoundOutput(next: (() => SoundOutput) | null): void {
  open = next ?? openWebSound;
}

export const openSound = (): SoundOutput => open();
