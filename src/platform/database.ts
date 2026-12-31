let factory: IDBFactory | null = null;

/** 置き場所を差し替える。null で、ブラウザの IndexedDB に戻す。Worker の中は別に決まる */
export function setDatabaseFactory(next: IDBFactory | null): void {
  factory = next;
}

/** 記録・譜面・画像の置き場所を開く。upgrade は、足りない入れ物だけを足す */
export function openDatabase(name: string, version: number, upgrade: (db: IDBDatabase) => void, failed: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = (factory ?? indexedDB).open(name, version);
    request.onupgradeneeded = () => upgrade(request.result);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error(failed));
  });
}

/** 記録や曲に、あとどれだけ使えるか。分からない端末では null */
export async function storageRoom(): Promise<number | null> {
  const { quota, usage } = (await navigator.storage?.estimate?.().catch(() => null)) ?? {};
  return quota === undefined ? null : Math.max(0, quota - (usage ?? 0));
}

/** 空きが減ったときに、ブラウザが勝手に消さないように頼む */
export const keepStorage = async (): Promise<void> => void (await navigator.storage?.persist?.().catch(() => false));
