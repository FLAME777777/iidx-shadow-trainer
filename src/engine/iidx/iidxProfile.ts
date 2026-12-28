import { chanceOf } from '../ability/candidates';
import type { Candidate, Profile } from '../ability/candidates';
import { fitAbility } from '../ability/model';
import { toObservations } from '../ability/observations';
import type { DatedPlay, PlayedChart } from '../ability/observations';
import { IIDX_ABILITY_SETTINGS } from '../ability/settings';
import type { AbilitySettings } from '../ability/settings';
import { lampRank, summarizePlays } from '../bms/bmsPlay';
import type { BmsLamp } from '../bms/bmsPlay';
import { iidxFeatures } from './iidxDifficulty';
import { hash64Hex } from '../chartHash';
import { chartId, radarFinder } from './radarCsv';
import type { IidxRadar } from './radarCsv';
import type { IidxScore, IidxSnapshot } from './scoreCsv';

/**
 * CSV をいつの記録として扱うか。
 * - この作品で遊んだ譜面（スコアがある）は、その曲の最終プレー日時の記録とする。
 * - 前作までから引き継いだだけのランプは、日時なしの記録とする。CSV に出る日時は、引き継いだ日でしかない。
 * - 前の CSV で既に持っていたランプは、新しい CSV で遊んでいても「そのとき取った」とは数えない。
 */
export function playsOf(snapshots: readonly IidxSnapshot[]): Map<string, DatedPlay[]> {
  const out = new Map<string, DatedPlay[]>();
  const held = new Map<string, BmsLamp>();
  for (const s of snapshots.toSorted((a, b) => a.takenAt - b.takenAt)) {
    for (const row of s.scores) {
      if (row.lamp === 'NO PLAY') continue;
      const key = chartId(row.title, row.difficulty);
      const before = held.get(key);
      const improved = before === undefined || lampRank(row.lamp) > lampRank(before);
      if (improved) held.set(key, row.lamp);
      if (row.playedAt === null && !improved) continue; // 前の CSV と同じ内容
      const play: DatedPlay = {
        id: `${s.id}|${key}`, source: 'app', kind: row.playedAt === null ? 'best' : 'update',
        md5: key, sha256: null, playedAt: row.playedAt, gauge: null, lamp: row.lamp,
        bp: row.miss, exScore: row.exScore, notes: null, maxCombo: null, playCount: 1, clearCount: null, option: null,
        ...(before === undefined ? {} : { held: before }),
      };
      const list = out.get(key);
      if (list) list.push(play);
      else out.set(key, [play]);
    }
  }
  return out;
}

export interface IidxProfileInput {
  snapshots: readonly IidxSnapshot[];
  radars: readonly IidxRadar[];
  now: number;
  settings?: AbilitySettings;
}

const SHORT: Record<IidxScore['difficulty'], string> = { BEGINNER: 'B', NORMAL: 'N', HYPER: 'H', ANOTHER: 'A', LEGGENDARIA: 'L' };

const measuredOf = (r: IidxRadar | null): Pick<Candidate, 'measured'> =>
  r ? { measured: { radar: r.radar, noteCount: r.notes, analysis: `${hash64Hex(JSON.stringify([r.notes, r.radar]))}@radar`, ...(r.bpm ? { bpm: r.bpm } : {}) } } : {};

export function buildIidxProfile({ snapshots, radars, now, settings = IIDX_ABILITY_SETTINGS }: IidxProfileInput): Profile {
  const find = radarFinder(radars);
  const plays = playsOf(snapshots);
  // 候補は、いちばん新しい CSV にある譜面。作品から消えた曲は、推定には使うが勧めない
  const latest = snapshots.reduce<IidxSnapshot | null>((a, b) => (a && a.takenAt >= b.takenAt ? a : b), null);
  const charts = new Map<string, IidxScore>();
  for (const s of snapshots.toSorted((a, b) => a.takenAt - b.takenAt)) for (const row of s.scores) charts.set(chartId(row.title, row.difficulty), row);
  const known = new Map(
    [...charts].map(([key, c]) => {
      const radar = find(c.title, c.difficulty, c.level);
      return [key, { features: iidxFeatures(c.level, radar?.radar ?? null), noteCount: radar?.notes, measured: measuredOf(radar) }];
    })
  );
  const played: PlayedChart[] = [...plays].map(([key, list]) => ({ key, plays: list, ...known.get(key)! }));
  const observations = toObservations(played, settings);
  const ability = fitAbility(observations, { now, settings });
  const overallOnly = fitAbility(observations, { now, settings, useTraits: false });
  const histories = summarizePlays([...plays.values()].flat(), (p) => p.md5!);

  const candidates = (latest?.scores ?? []).map((row): Candidate => {
    const key = chartId(row.title, row.difficulty);
    const { features, measured } = known.get(key)!;
    const h = histories.get(key);
    return {
      key, md5: '', sha256: '', title: `${row.title} [${SHORT[row.difficulty]}]`, artist: row.artist, owned: true, features,
      best: h?.best.lamp ?? 'NO PLAY', bestAt: h?.best.achievedAt ?? null, bestBp: h?.bestBp ?? null, bestExScore: h?.bestExScore ?? null,
      playCount: h?.playCount ?? 0, lastPlayedAt: h?.lastPlayedAt ?? null, lastOption: null,
      ...measured,
      chance: chanceOf(ability, features, key),
    };
  });
  const listed = new Set(candidates.map((c) => c.key));
  const used = new Set((latest?.scores ?? []).map((row) => find(row.title, row.difficulty, row.level)?.id));
  const others = radars.filter((r) => !listed.has(r.id) && !used.has(r.id)).map((r): Candidate => {
    const features = iidxFeatures(r.level, r.radar);
    return {
      key: r.id, md5: '', sha256: '', title: `${r.title} [${SHORT[r.difficulty]}]`, artist: '', owned: false, features,
      best: 'NO PLAY', bestAt: null, bestBp: null, bestExScore: null, playCount: 0, lastPlayedAt: null, lastOption: null,
      ...measuredOf(r), chance: chanceOf(ability, features, r.id),
    };
  });
  return { domain: 'iidx', now, ability, overallOnly, observations, candidates, rivals: [], scales: [], others };
}
