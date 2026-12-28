import { getAll, putAll, withStores } from '../bms/bmsDb';
import type { IidxRadar } from './radarCsv';
import type { IidxSnapshot } from './scoreCsv';

/** 端末の中だけに保存する。ファイル名には利用者の ID が入っていることがあるので、残さない */
export const loadSnapshots = (): Promise<IidxSnapshot[]> => getAll<IidxSnapshot>('iidxScores');
export const loadRadars = (): Promise<IidxRadar[]> => getAll<IidxRadar>('iidxRadars');
/** 同じ CSV をもう一度取り込んでも増えない */
export const saveSnapshot = (snapshot: IidxSnapshot): Promise<void> => putAll('iidxScores', [snapshot]);
export const saveRadars = (rows: readonly IidxRadar[]): Promise<void> =>
  withStores<void>('iidxRadars', 'readwrite', (tx) => {
    const store = tx.objectStore('iidxRadars');
    store.clear();
    for (const row of rows) store.put(row);
  });
export const clearIidx = (): Promise<void> =>
  withStores<void>(['iidxScores', 'iidxRadars'], 'readwrite', (tx) => {
    tx.objectStore('iidxScores').clear();
    tx.objectStore('iidxRadars').clear();
  });
