/** 入力と音の置き場所。PC版（Rust）とブラウザで、同じ画面・同じ測り方を使うための境目 */
export interface HostInput {
  lane: number;
  down: boolean;
  /** performance.now() と同じ目盛り */
  atMs: number;
  /** 画面側に届いた時刻 */
  arrivedMs: number;
}

export type SoundMode = 'exclusive' | 'sharedLow' | 'shared';

export interface Host {
  readonly name: string;
  open: (mode: SoundMode, onInput: (input: HostInput) => void) => Promise<{ rate: number; description: string }>;
  load: (id: number, samples: Float32Array) => Promise<void>;
  /** レーンごとに、叩いたら鳴る音 */
  setLaneSounds: (ids: readonly number[], gain: number) => Promise<void>;
  /** heardMs の目盛りの時刻に鳴らす */
  playAt: (id: number, gain: number, atMs: number) => void;
  stop: () => void;
  /** 今（performance.now()）聞こえている所。まだ分からなければ null */
  heardMs: (nowMs: number) => number | null;
  stats: () => { pressToSoundMs: number[]; glitches: number };
}

/** 1〜7鍵と皿 */
export const KEYS: Readonly<Record<string, number>> = { KeyZ: 1, KeyS: 2, KeyX: 3, KeyD: 4, KeyC: 5, KeyF: 6, KeyV: 7, ShiftLeft: 0 };
