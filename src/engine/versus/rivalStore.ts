import { getAll, putAll, withStores } from '../bms/bmsDb';
import type { Challenge } from './challenge';
import type { RivalCard } from './rivalCard';
import type { Tournament, TournamentEntry } from './tournament';

/** 参加している大会と、受け取った人の成績 */
export interface StoredTournament {
  id: string;
  tournament: Tournament;
  entries: TournamentEntry[];
}

export const loadRivals = (): Promise<RivalCard[]> => getAll<RivalCard>('rivals');
export const saveRival = (card: RivalCard): Promise<void> => putAll('rivals', [card]);
export const loadChallenges = (): Promise<Challenge[]> => getAll<Challenge>('challenges');
export const saveChallenge = (challenge: Challenge): Promise<void> => putAll('challenges', [challenge]);
const remove = (store: 'rivals' | 'challenges' | 'tournaments', id: string): Promise<undefined> =>
  withStores(store, 'readwrite', (tx) => tx.objectStore(store).delete(id));
export const removeRival = (id: string) => remove('rivals', id);
export const removeChallenge = (id: string) => remove('challenges', id);
export const loadTournaments = (): Promise<StoredTournament[]> => getAll<StoredTournament>('tournaments');
export const saveTournament = (t: StoredTournament): Promise<void> => putAll('tournaments', [t]);
export const removeTournament = (id: string) => remove('tournaments', id);
