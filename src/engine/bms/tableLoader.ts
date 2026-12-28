import { libraryChanged } from './library';
import type { SeedProgress } from './tableStore';
import type { TableRequest } from './tableWorker';

type Listener = (progress: ReadonlyMap<string, SeedProgress>) => void;

let worker: Worker | null = null;
let progress: ReadonlyMap<string, SeedProgress> = new Map();
const listeners = new Set<Listener>();

function post(request: TableRequest): void {
  if (!worker) {
    worker = new Worker(new URL('./tableWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<SeedProgress>) => {
      progress = new Map(progress).set(data.url, data);
      for (const listener of listeners) listener(progress);
      // 表が増えると、難易度の分かる譜面が増える
      if (data.state === 'done' && !data.same) libraryChanged();
    };
  }
  worker.postMessage(request);
}

let seedStarted = false;
/** 起動時に1度だけ呼ぶ。選んだ表のうち足りないものを読み、古くなった表を更新する */
export function startSeedingTables(): void {
  if (seedStarted || typeof Worker === 'undefined') return;
  seedStarted = true;
  post({ kind: 'seed' });
}

/** 表を選び直したあとに呼ぶ */
export const loadChosen = (): void => post({ kind: 'seed' });

export const requestTable = (url: string): void => post({ kind: 'load', url });

export const tableProgress = (): ReadonlyMap<string, SeedProgress> => progress;

export function subscribeTables(listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
