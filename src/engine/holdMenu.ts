/** これより短ければ「短押し」 */
const TAP_MS = 350;

/**
 * E1 で出す設定の、固定と一時表示。押した瞬間に出し、離したときの長さで決める。
 * 短押しは固定（もう一度で閉じる）、長押しは押している間だけ。押したままほかの操作をしたら、固定の状態は変えない。
 */
export class HoldMenu {
  private pinned = false;
  private downAt: number | null = null;
  private used = false;
  private readonly changed: (visible: boolean) => void;

  constructor(changed: (visible: boolean) => void) {
    this.changed = changed;
  }

  get visible(): boolean {
    return this.pinned || this.downAt !== null;
  }

  /** E1 か Tab を押している間 */
  get held(): boolean {
    return this.downAt !== null;
  }

  press(nowMs: number): void {
    this.downAt = nowMs;
    this.used = false;
    this.changed(true);
  }

  /** 押したまま、設定を変えたりカテゴリを送ったりした */
  use(): void {
    this.used = true;
  }

  release(nowMs: number): void {
    if (this.downAt === null) return;
    if (!this.used) this.pinned = !this.pinned && nowMs - this.downAt < TAP_MS;
    this.downAt = null;
    this.changed(this.pinned);
  }

  /** 画面のボタンから。押している途中なら、離しても変えない */
  set(pinned: boolean): void {
    this.pinned = pinned;
    this.downAt = null;
    this.changed(pinned);
  }
}
