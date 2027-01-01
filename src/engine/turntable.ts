/**
 * 皿が回り始めた・返した・止まったを、軸の位置（-1〜1で一周）から見分ける。
 * desktop/app/src/key_sounds.rs の Turntable も同じ規則で、sameAsPage.test.ts が一致を確かめる。根拠は docs/specs/controls.md の PAD-001〜003。
 */

/** これだけ回ったら入力とみなす。専用コントローラーの1目盛り（約 0.0079）では足りず、2目盛りで届く */
export const TURN_ON = 0.012;
/** 同じ向きに進まなくなってから、止まったとみなすまで */
export const TURN_REST_MS = 100;

/** 端から端へ回り込むのを考えた、動いた量 */
export function turnedBy(from: number, to: number): number {
  const delta = to - from;
  return delta > 1 ? delta - 2 : delta < -1 ? delta + 2 : delta;
}

export class Turntable {
  private at: number | null = null;
  /** 回っている向き。止まっていれば 0 */
  private direction = 0;
  /** 今の位置から、基準（止まった所か、いちばん進んだ所）までの差 */
  private offset = 0;
  /** 最後に進んだ時刻。止まったと分かるのは後なので、離した時刻にはこれを使う */
  public movedMs = 0;

  public get isTurning(): boolean {
    return this.direction !== 0;
  }

  public clear(): void {
    this.at = null;
    this.direction = 0;
    this.offset = 0;
  }

  /** 止まっていたら true。位置を渡す前にも、時間がたったことを知らせる */
  public rest(atMs: number): boolean {
    if (atMs - this.movedMs < TURN_REST_MS) return false;
    const was = this.isTurning;
    this.direction = 0;
    this.offset = 0;
    return was;
  }

  /** 新しく回り始めたか、向きを返したら pressed */
  public turn(value: number, atMs: number): { delta: number; pressed: boolean } {
    const delta = this.at === null || Number.isNaN(this.at) ? 0 : turnedBy(this.at, value);
    this.at = value;
    if (delta === 0 || Number.isNaN(delta)) return { delta: 0, pressed: false };
    this.offset += delta;
    if (this.offset * this.direction > 0) {
      this.offset = 0;
      this.movedMs = atMs;
      return { delta, pressed: false };
    }
    // 1目盛りの揺れや跳ね返りでは、回り始めも返しもしない
    if (this.direction === 0) this.movedMs = atMs;
    if (Math.abs(this.offset) < TURN_ON) return { delta, pressed: false };
    this.direction = Math.sign(this.offset);
    this.offset = 0;
    this.movedMs = atMs;
    return { delta, pressed: true };
  }
}
