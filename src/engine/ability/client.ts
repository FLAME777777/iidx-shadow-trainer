import type { AbilityReply, AbilityRequest } from './abilityWorker';
import type { Domain } from './domains';
import type { QueryName, QueryOptions, QueryResult } from './queries';

let worker: Worker | null = null;
let serial = 0;
const waiting = new Map<number, { resolve: (value: never) => void; reject: (reason: Error) => void }>();

function start(): Worker {
  const w = new Worker(new URL('./abilityWorker.ts', import.meta.url), { type: 'module' });
  w.onmessage = ({ data }: MessageEvent<AbilityReply>) => {
    const entry = waiting.get(data.id);
    waiting.delete(data.id);
    if ('error' in data) entry?.reject(new Error(data.error));
    else entry?.resolve(data.result as never);
  };
  w.onerror = () => {
    for (const { reject } of waiting.values()) reject(new Error('推定の計算を始められませんでした'));
    waiting.clear();
    worker = null;
  };
  return w;
}

export function askAbility<K extends QueryName>(query: K, options: QueryOptions<K>, revision: number, domain: Domain = 'bms'): Promise<QueryResult<K>> {
  worker ??= start();
  // 日が変わったら、記録の古さが変わるので推定し直す
  const request: AbilityRequest = { id: ++serial, revision: `${revision}|${new Date().toDateString()}`, domain, now: Date.now(), query, options };
  return new Promise<QueryResult<K>>((resolve, reject) => {
    waiting.set(request.id, { resolve, reject });
    worker!.postMessage(request);
  });
}
