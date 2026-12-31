import { ARENA_PLACEMENTS } from './arena/protocol';
import type { RunRecord } from './runTypes';
import type { ChartData, ClearLamp } from './types';

/**
 * 同じ曲（配置をかける前の譜面）の記録をまとめる。
 * 配置後のハッシュ（chartHash）は RANDOM を引くたびに変わるので、自己ベストやランプの鍵には使わない。
 * あちらは「実際に流れた譜面」の照合（対戦・採点し直し・リプレイ）だけに使う。
 */
const recordKeys = new WeakMap<RunRecord, string>();

const keyFrom = ({ source, config }: Pick<ChartData, 'source' | 'config'>, generator: string): string =>
  // 生成した譜面は、版が違うと同じ設定でも別の譜面になる
  source ? `bms:${source.md5}` : `gen:${generator}:${JSON.stringify(config)}`;

export function songKeyOf(record: RunRecord): string {
  let key = recordKeys.get(record);
  if (key === undefined) {
    key = keyFrom(record, record.versions.generator);
    recordKeys.set(record, key);
  }
  return key;
}
export const songKeyOfChart = (chart: ChartData, generator: string): string => keyFrom(chart, generator);

/** 成績を比べてよい条件。判定幅・倍率が同じで、アシスト扱いの配置は同じものどうしだけ */
export interface PlayTerms {
  timing: string;
  rate: number;
  placement: string;
}
const termsKey = ({ timing, rate, placement }: PlayTerms): string =>
  `${timing}/${rate}/${(ARENA_PLACEMENTS as readonly string[]).includes(placement) ? '' : placement}`;
export const termsOf = (r: RunRecord): PlayTerms => ({ timing: r.judgeTiming?.id ?? 'normal', rate: r.initialRate, placement: r.placement });

const LAMPS: readonly ClearLamp[] = ['PRACTICE', 'FAILED', 'ASSIST CLEAR', 'EASY CLEAR', 'CLEAR', 'HARD CLEAR', 'EX-HARD CLEAR', 'FULL COMBO'];

export interface BestSummary {
  /** EX スコアが最も高い記録。同点なら先に出したほう */
  record: RunRecord;
  clearLamp: ClearLamp;
  missCount: number;
  count: number;
}

/** 記録の一覧ごとに1回だけまとめる。一覧が変わらなければ、何度引いても数え直さない */
const indexes = new WeakMap<readonly RunRecord[], Map<string, RunRecord[]>>();

function groups(runs: readonly RunRecord[]): Map<string, RunRecord[]> {
  const known = indexes.get(runs);
  if (known) return known;
  const map = new Map<string, RunRecord[]>();
  for (const r of runs) {
    if (r.outcome !== 'full') continue;
    const key = songKeyOf(r);
    const list = map.get(key);
    if (list) list.push(r);
    else map.set(key, [r]);
  }
  indexes.set(runs, map);
  return map;
}

export const runsOfSong = (runs: readonly RunRecord[], songKey: string): readonly RunRecord[] => groups(runs).get(songKey) ?? [];

/** before を渡すと、それより前の記録だけで決める */
export function bestSummary(runs: readonly RunRecord[], songKey: string, terms: PlayTerms, before?: Pick<RunRecord, 'id' | 'startedAt'>): BestSummary | null {
  const wanted = termsKey(terms);
  const same = runsOfSong(runs, songKey).filter(
    (r) => termsKey(termsOf(r)) === wanted && !r.controls.some((c) => c.type === 'rate') && (!before || (r.id !== before.id && r.startedAt < before.startedAt))
  );
  if (same.length === 0) return null;
  return {
    record: same.reduce((top, r) => (r.digest.exScore > top.digest.exScore || (r.digest.exScore === top.digest.exScore && r.startedAt < top.startedAt) ? r : top)),
    clearLamp: LAMPS[Math.max(...same.map((r) => LAMPS.indexOf(r.entry.clearLamp)))],
    missCount: Math.min(...same.map((r) => r.digest.counts.BAD + r.digest.counts.POOR)),
    count: same.length,
  };
}
