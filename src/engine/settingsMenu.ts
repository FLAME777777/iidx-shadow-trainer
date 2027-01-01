/** 詳しい設定の欄を開いているか。画面の更新の中からも読むので、React の状態とは別に持つ */
export class SettingsMenu {
  visible = false;
  private readonly changed: (visible: boolean) => void;

  constructor(changed: (visible: boolean) => void) {
    this.changed = changed;
  }

  set(visible: boolean): void {
    this.visible = visible;
    this.changed(visible);
  }
}
