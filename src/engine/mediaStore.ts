import type { CoverMediaAsset } from './types';

const DB_NAME = 'iidx-shadow-trainer-media-v1';
const STORE_NAME = 'covers';
const MAX_MEDIA_BYTES = 50 * 1024 * 1024; // 上限 50MB

interface StoredCoverRecord {
  slot: 'sudden' | 'lift';
  kind: 'image' | 'video';
  name: string;
  blob: Blob;
}

function openMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'slot' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB を開けませんでした。'));
  });
}

function createMediaElement(
  slot: 'sudden' | 'lift',
  kind: 'image' | 'video',
  name: string,
  blob: Blob
): Promise<CoverMediaAsset> {
  const objectUrl = URL.createObjectURL(blob);

  if (kind === 'image') {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve({ slot, kind, name, objectUrl, element: img });
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('画像の読み込みに失敗しました。'));
      };
      img.src = objectUrl;
    });
  }

  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.src = objectUrl;
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.autoplay = true;
    video.onloadeddata = () => {
      void video.play().catch(() => {});
      resolve({ slot, kind, name, objectUrl, element: video });
    };
    video.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('動画の読み込みに失敗しました（MP4 / WebM を推奨）。'));
    };
  });
}

export async function saveCoverMedia(
  slot: 'sudden' | 'lift',
  file: File
): Promise<CoverMediaAsset> {
  if (file.size > MAX_MEDIA_BYTES) {
    throw new Error('画像・動画ファイルは 50MB 以下にしてください。');
  }
  const isImage = file.type.startsWith('image/');
  const isVideo = file.type.startsWith('video/');
  if (!isImage && !isVideo) {
    throw new Error('画像（PNG/JPG/WebP等）または動画（MP4/WebM等）を選択してください。');
  }

  const kind: 'image' | 'video' = isVideo ? 'video' : 'image';
  const asset = await createMediaElement(slot, kind, file.name, file);

  const db = await openMediaDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const record: StoredCoverRecord = { slot, kind, name: file.name, blob: file };
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('保存に失敗しました。'));
  });
  db.close();

  return asset;
}

export async function loadCoverMedia(slot: 'sudden' | 'lift'): Promise<CoverMediaAsset | null> {
  try {
    const db = await openMediaDb();
    const record = await new Promise<StoredCoverRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(slot);
      req.onsuccess = () => resolve(req.result as StoredCoverRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!record) return null;
    return await createMediaElement(record.slot, record.kind, record.name, record.blob);
  } catch {
    return null;
  }
}

export async function deleteCoverMedia(slot: 'sudden' | 'lift'): Promise<void> {
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(slot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // 無視
  }
}

export function disposeCoverMedia(asset: CoverMediaAsset | null): void {
  if (!asset) return;
  if (asset.kind === 'video') {
    const v = asset.element as HTMLVideoElement;
    v.pause();
    v.removeAttribute('src');
    v.load();
  }
  URL.revokeObjectURL(asset.objectUrl);
}