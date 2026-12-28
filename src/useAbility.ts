import { useEffect, useState } from 'react';
import { askAbility } from './engine/ability/client';
import type { QueryName, QueryOptions, QueryResult } from './engine/ability/queries';
import { useLibraryStatus } from './useBmsLibrary';

interface Answer<T> {
  key: string;
  data: T | null;
  error: string | null;
}

/** 推定の結果を取り寄せる。計算が終わるまでは、前の結果をそのまま返す */
export function useAbility<K extends QueryName>(query: K, options: QueryOptions<K>): { data: QueryResult<K> | null; busy: boolean; error: string | null } {
  const { revision } = useLibraryStatus();
  const day = new Date().toDateString();
  const key = JSON.stringify([query, options, revision, day]);
  const [answer, setAnswer] = useState<Answer<QueryResult<K>>>({ key: '', data: null, error: null });
  useEffect(() => {
    let alive = true;
    const [, wanted, rev, today] = JSON.parse(key) as [K, QueryOptions<K>, number, string];
    askAbility(query, wanted, `${rev}|${today}`).then(
      (data) => alive && setAnswer({ key, data, error: null }),
      (e: Error) => alive && setAnswer({ key, data: null, error: e.message })
    );
    return () => {
      alive = false;
    };
  }, [query, key]);
  return { data: answer.data, busy: answer.key !== key, error: answer.error };
}
