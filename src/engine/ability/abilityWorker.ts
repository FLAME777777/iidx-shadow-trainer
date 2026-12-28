import { listTables } from '../bms/tableStore';
import { loadAnalyses, loadCharts, loadPlays } from '../bms/playStore';
import { loadRivals } from '../versus/rivalStore';
import { buildProfile } from './candidates';
import type { Profile } from './candidates';
import { QUERIES } from './queries';
import type { QueryName } from './queries';

export interface AbilityRequest {
  id: number;
  /** 保存した内容の版。変わったら推定し直す */
  revision: string;
  now: number;
  query: QueryName;
  options: unknown;
}
export type AbilityReply = { id: number; result: unknown } | { id: number; error: string };

const scope = self as unknown as { postMessage(m: AbilityReply): void; onmessage: ((e: MessageEvent<AbilityRequest>) => void) | null };
let cached: { revision: string; profile: Promise<Profile> } | null = null;

async function load(now: number): Promise<Profile> {
  const [plays, charts, analyses, tables, rivals] = await Promise.all([loadPlays(), loadCharts(), loadAnalyses(), listTables(), loadRivals()]);
  return buildProfile({ plays, charts, analyses, tables, rivals, now });
}

scope.onmessage = async ({ data: { id, revision, now, query, options } }) => {
  try {
    if (cached?.revision !== revision) cached = { revision, profile: load(now) };
    const run = QUERIES[query] as (profile: Profile, options: unknown) => unknown;
    scope.postMessage({ id, result: run(await cached.profile, options) });
  } catch (e) {
    cached = null;
    scope.postMessage({ id, error: e instanceof Error ? e.message : String(e) });
  }
};
