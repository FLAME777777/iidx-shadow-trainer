const listeners = new Set<() => void>();

/** アプリを閉じる直前に呼ばれる。ブラウザでは、画面を離れるときの知らせがほかにある */
export function onClosing(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** 閉じる前の片付けを、すべての受け手にさせる */
export function announceClosing(): void {
  for (const listener of listeners) listener();
}
