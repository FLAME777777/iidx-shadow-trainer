/** 設定などの小さな値の置き場所。文字列だけを入れる */
export interface KeyValueStore {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
  /** 書き終わるのを待つ。その場で書く置き場所にはない */
  settled?: () => Promise<void>;
}

let current: KeyValueStore | null = null;

/** 置き場所を差し替える。null で、ブラウザの保存領域に戻す */
export function setStore(store: KeyValueStore | null): void {
  current = store;
}

/** 使えない環境（プライベートモードなど）では、ブラウザと同じく例外になる。呼ぶ側で受ける */
const store = (): KeyValueStore => current ?? (typeof window === 'undefined' ? globalThis : window).localStorage;

export const storage: KeyValueStore = {
  getItem: (key) => store().getItem(key),
  setItem: (key, value) => store().setItem(key, value),
  removeItem: (key) => store().removeItem(key),
  settled: async () => current?.settled?.(),
};
