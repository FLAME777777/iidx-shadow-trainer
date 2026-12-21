import { MAX_AUDIO_FILE_BYTES, MAX_MEDIA_BYTES } from './limits';
import type { CoverMediaAsset } from './types';

const DB_NAME = 'iidx-shadow-trainer-media-v1';
const DB_VERSION = 2;
const COVER_STORE = 'covers';
const SOUND_STORE = 'sounds';

interface StoredCoverRecord {
  slot: 'sudden' | 'lift';
  kind: 'image' | 'video';
  name: string;
  blob: Blob;
}

interface StoredSoundRecord {
  slot: 'key' | 'scratch';
  name: string;
  blob: Blob;
}

function openMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(COVER_STORE)) {
        db.createObjectStore(COVER_STORE, { keyPath: 'slot' });
      }
      if (!db.objectStoreNames.contains(SOUND_STORE)) {
        db.createObjectStore(SOUND_STORE, { keyPath: 'slot' });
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
    const tx = db.transaction(COVER_STORE, 'readwrite');
    const record: StoredCoverRecord = { slot, kind, name: file.name, blob: file };
    tx.objectStore(COVER_STORE).put(record);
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
      const tx = db.transaction(COVER_STORE, 'readonly');
      const req = tx.objectStore(COVER_STORE).get(slot);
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
      const tx = db.transaction(COVER_STORE, 'readwrite');
      tx.objectStore(COVER_STORE).delete(slot);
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

// --- カスタム効果音の IndexedDB 永続化 ---

export async function saveCustomSoundFile(
  slot: 'key' | 'scratch',
  file: File
): Promise<void> {
  if (file.size > MAX_AUDIO_FILE_BYTES) {
    throw new Error('音声ファイルは 5MB 以下にしてください。');
  }
  const db = await openMediaDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(SOUND_STORE, 'readwrite');
    const record: StoredSoundRecord = { slot, name: file.name, blob: file };
    tx.objectStore(SOUND_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('効果音の保存に失敗しました。'));
  });
  db.close();
}

export async function loadCustomSoundFile(
  slot: 'key' | 'scratch'
): Promise<{ name: string; buffer: ArrayBuffer } | null> {
  try {
    const db = await openMediaDb();
    const record = await new Promise<StoredSoundRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(SOUND_STORE, 'readonly');
      const req = tx.objectStore(SOUND_STORE).get(slot);
      req.onsuccess = () => resolve(req.result as StoredSoundRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!record) return null;
    const buffer = await record.blob.arrayBuffer();
    return { name: record.name, buffer };
  } catch {
    return null;
  }
}

export async function deleteCustomSoundFile(slot: 'key' | 'scratch'): Promise<void> {
  try {
    const db = await openMediaDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SOUND_STORE, 'readwrite');
      tx.objectStore(SOUND_STORE).delete(slot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // 無視
  }
}