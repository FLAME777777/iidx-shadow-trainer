import { listTables } from '../bms/tableStore';
import { loadAnalyses, loadCharts, loadPlays } from '../bms/playStore';
import { loadRivals } from '../versus/rivalStore';
import { buildProfile } from './candidates';
import type { Profile } from './candidates';
import { QUERIES } from './queries';
import type { Domain } from './domains';
import { buildIidxProfile } from '../iidx/iidxProfile';
import { loadRadars, loadSnapshots } from '../iidx/iidxStore';
import type { QueryName } from './queries';

export interface AbilityRequest {
  id: number;
  /** 保存した内容の版。変わったら推定し直す */
  revision: string;
  domain: Domain;
  now: number;
  query: QueryName;
  options: unknown;
}
export type AbilityReply = { id: number; result: unknown } | { id: number; error: string };

const scope = self as unknown as { postMessage(m: AbilityReply): void; onmessage: ((e: MessageEvent<AbilityRequest>) => void) | null };
const cached = new Map<Domain, { revision: string; profile: Promise<Profile> }>();

async function load(domain: Domain, now: number): Promise<Profile> {
  if (domain === 'iidx') {
    const [snapshots, radars] = await Promise.all([loadSnapshots(), loadRadars()]);
    return buildIidxProfile({ snapshots, radars, now });
  }
  const [plays, charts, analyses, tables, rivals] = await Promise.all([loadPlays(), loadCharts(), loadAnalyses(), listTables(), loadRivals()]);
  return buildProfile({ plays, charts, analyses, tables, rivals, now });
}

scope.onmessage = async ({ data: { id, revision, domain, now, query, options } }) => {
  try {
    let entry = cached.get(domain);
    if (entry?.revision !== revision) {
      entry = { revision, profile: load(domain, now) };
      cached.set(domain, entry);
    }
    const run = QUERIES[query] as (profile: Profile, options: unknown) => unknown;
    scope.postMessage({ id, result: run(await entry.profile, options) });
  } catch (e) {
    cached.delete(domain);
    scope.postMessage({ id, error: e instanceof Error ? e.message : String(e) });
  }
};
