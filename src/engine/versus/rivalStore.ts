import { getAll, putAll, withStores } from '../bms/bmsDb';
import type { Challenge } from './challenge';
import type { RivalCard } from './rivalCard';

export const loadRivals = (): Promise<RivalCard[]> => getAll<RivalCard>('rivals');
export const saveRival = (card: RivalCard): Promise<void> => putAll('rivals', [card]);
export const loadChallenges = (): Promise<Challenge[]> => getAll<Challenge>('challenges');
export const saveChallenge = (challenge: Challenge): Promise<void> => putAll('challenges', [challenge]);
const remove = (store: 'rivals' | 'challenges', id: string): Promise<undefined> =>
  withStores(store, 'readwrite', (tx) => tx.objectStore(store).delete(id));
export const removeRival = (id: string) => remove('rivals', id);
export const removeChallenge = (id: string) => remove('challenges', id);
