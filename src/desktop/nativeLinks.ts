import { Channel, invoke } from '@tauri-apps/api/core';
import type { LinkHost, Unpacked } from '../platform/links';

/** Rust の答え。[場所の長さ][場所][中身の長さ][中身] の繰り返し */
export function readFrames(raw: ArrayBuffer): Unpacked[] {
  const view = new DataView(raw);
  const out: Unpacked[] = [];
  let at = 0;
  while (at < raw.byteLength) {
    const name = view.getUint32(at, true);
    const path = new TextDecoder().decode(new Uint8Array(raw, at + 4, name));
    at += 4 + name;
    const size = view.getUint32(at, true);
    out.push({ path, bytes: new Uint8Array(raw, at + 4, size).slice() });
    at += 4 + size;
  }
  return out;
}

const said = (e: unknown): Error => (e instanceof Error ? e : new Error(String(e)));

export const nativeLinks: LinkHost = {
  fetch: async (url, onProgress) => {
    const progress = new Channel<{ done: number; total: number | null }>(({ done, total }) => onProgress(done, total));
    const raw = await invoke<ArrayBuffer>('link_fetch', { url, progress }).catch((e: unknown) => Promise.reject(said(e)));
    const [{ path, bytes }] = readFrames(raw);
    const [to, type] = path.split('\n');
    return { url: to, type, bytes };
  },
  cancel: () => void invoke('link_cancel'),
  unpack: (bytes) => invoke<ArrayBuffer>('archive_unpack', bytes).then(readFrames, (e: unknown) => Promise.reject(said(e))),
};
