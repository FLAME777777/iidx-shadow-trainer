/** 同じ打鍵が、2つの道から届くまでの開きの上限 */
const SAME_PRESS_MS = 80;

/**
 * 1回の打鍵は、画面（KeyboardEvent）と Rust の両方から届く。片方だけを通す。
 * 再生中は時刻の正確な Rust を、止まっている間は、入力欄やボタンの選択に対応できる画面を使う。
 */
export class KeySources {
  playing = false;
  private readonly known: (code: string) => boolean;
  /** 直前に通した道 */
  private readonly seen = new Map<string, { raw: boolean; atMs: number }>();
  /** Rust から押したことを通した鍵。離したことも Rust から通す */
  private readonly rawHeld = new Set<string>();

  constructor(known: (code: string) => boolean) {
    this.known = known;
  }

  /** 画面から届いた分を通すか */
  page(code: string, down: boolean, { repeat, typing, nowMs }: { repeat: boolean; typing: boolean; nowMs: number }): boolean {
    if (!down) return !this.rawHeld.has(code);
    if (repeat || typing) return true;
    if (this.taken(code, false, nowMs)) return false;
    if (this.playing && this.known(code)) return false;
    this.seen.set(code, { raw: false, atMs: nowMs });
    return true;
  }

  /** Rust から届いた分を通すか */
  raw(code: string, down: boolean, nowMs: number): boolean {
    if (!down) return this.rawHeld.delete(code);
    if (!this.playing || this.taken(code, true, nowMs)) return false;
    this.seen.set(code, { raw: true, atMs: nowMs });
    this.rawHeld.add(code);
    return true;
  }

  /** もう片方の道から、同じ打鍵を通したばかりか */
  private taken(code: string, raw: boolean, nowMs: number): boolean {
    const last = this.seen.get(code);
    if (!last || last.raw === raw || nowMs - last.atMs > SAME_PRESS_MS) return false;
    this.seen.delete(code);
    return true;
  }
}
