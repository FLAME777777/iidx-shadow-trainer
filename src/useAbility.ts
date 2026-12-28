import { createContext, useContext, useEffect, useState } from 'react';
import { askAbility } from './engine/ability/client';
import type { Domain } from './engine/ability/domains';
import type { QueryName, QueryOptions, QueryResult } from './engine/ability/queries';
import { useLibraryStatus } from './useBmsLibrary';

interface Answer<T> {
  key: string;
  data: T | null;
  error: string | null;
}

/** BMS と IIDX のどちらの実力を見ているか */
export const DomainContext = createContext<Domain>('bms');

/** 推定の結果を取り寄せる。計算が終わるまでは、前の結果をそのまま返す */
export function useAbility<K extends QueryName>(query: K, options: QueryOptions<K>): { data: QueryResult<K> | null; busy: boolean; error: string | null } {
  const { revision } = useLibraryStatus();
  const domain = useContext(DomainContext);
  const key = JSON.stringify([query, options, revision, domain]);
  const [answer, setAnswer] = useState<Answer<QueryResult<K>>>({ key: '', data: null, error: null });
  useEffect(() => {
    let alive = true;
    const [, wanted, rev, of] = JSON.parse(key) as [K, QueryOptions<K>, number, Domain];
    askAbility(query, wanted, rev, of).then(
      (data) => alive && setAnswer({ key, data, error: null }),
      (e: Error) => alive && setAnswer({ key, data: null, error: e.message })
    );
    return () => {
      alive = false;
    };
  }, [query, key]);
  return { data: answer.data, busy: answer.key !== key, error: answer.error };
}
