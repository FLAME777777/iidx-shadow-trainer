import type { ReadableFile } from '../../platform/files';
import type { LibraryMessage, LibraryRequest } from './libraryWorker';

export interface LibraryStatus {
  progress: { done: number; total: number } | null;
  message: string | null;
  warnings: string[];
  error: string | null;
  /** 端末に保存した内容が変わるたびに増える。読み直しの合図に使う */
  revision: number;
}

let status: LibraryStatus = { progress: null, message: null, warnings: [], error: null, revision: 0 };
const listeners = new Set<() => void>();
let worker: Worker | null = null;
/** 頼んだ順に終わる */
const waiting: (() => void)[] = [];

function update(next: Partial<LibraryStatus>): void {
  status = { ...status, ...next };
  for (const listener of listeners) listener();
}

function handle(m: LibraryMessage): void {
  if (m.type === 'progress') update({ progress: { done: m.done, total: m.total } });
  else if (m.type === 'finished') update({ progress: null, message: m.message, warnings: m.warnings, revision: status.revision + 1 });
  // 途中まで保存できていることがあるので、失敗しても読み直す
  else update({ progress: null, error: m.message, revision: status.revision + 1 });
  if (m.type !== 'progress') waiting.shift()?.();
}

/** 終わるか、失敗したときに果たされる */
export function requestLibrary(kind: LibraryRequest['kind'], files: readonly ReadableFile[]): Promise<void> {
  if (files.length === 0) return Promise.resolve();
  if (!worker) {
    worker = new Worker(new URL('./libraryWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<LibraryMessage>) => handle(data);
    worker.onerror = () => handle({ type: 'failed', message: '処理を始められませんでした' });
  }
  update({ progress: { done: 0, total: files.length }, message: null, warnings: [], error: null });
  worker.postMessage({ kind, files } satisfies LibraryRequest);
  return new Promise((resolve) => waiting.push(resolve));
}

export const libraryChanged = (): void => update({ revision: status.revision + 1 });
export const libraryStatus = (): LibraryStatus => status;
export function subscribeLibrary(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
