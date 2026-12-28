import { getAll, putAll, withStores } from './bmsDb';
import type { BmsChartInfo, BmsPlay } from './bmsPlay';
import { lampRank } from './bmsPlay';
import type { BmsRadarValues } from './bmsRadar';

/** 譜面ファイルを解析した結果。version が古いものは、次に読み込んだときに作り直す */
export interface ChartAnalysis {
  md5: string;
  version: string;
  radar: BmsRadarValues;
  noteCount: number;
  /** レーダーでは拾いにくい、速度変化の特徴 */
  speed: { minBpm: number; maxBpm: number; changes: number; stops: number };
}

export const loadPlays = (): Promise<BmsPlay[]> => getAll<BmsPlay>('plays');
export const loadCharts = (): Promise<BmsChartInfo[]> => getAll<BmsChartInfo>('charts');
export const loadAnalyses = (): Promise<ChartAnalysis[]> => getAll<ChartAnalysis>('analyses');
export const saveCharts = (charts: readonly BmsChartInfo[]): Promise<void> => putAll('charts', charts);
export const saveAnalyses = (rows: readonly ChartAnalysis[]): Promise<void> => putAll('analyses', rows);

/**
 * 記録を足す。同じ記録は増やさない。最高記録（best）は新しい方に置き換えるが、
 * ランプ・スコア・コンボ・BP は良い方を残す。別の環境で消えた記録でも、達成した事実は失わない。
 */
export async function savePlays(plays: readonly BmsPlay[]): Promise<{ added: number }> {
  let added = 0;
  await withStores<void>('plays', 'readwrite', (tx) => {
    const store = tx.objectStore('plays');
    for (const play of plays) {
      const request = store.get(play.id) as IDBRequest<BmsPlay | undefined>;
      request.onsuccess = () => {
        if (!request.result) added++;
        store.put(request.result ? mergePlay(request.result, play) : play);
      };
    }
  });
  return { added };
}

const pick = (a: number | null, b: number | null, choose: (x: number, y: number) => number): number | null =>
  a === null ? b : b === null ? a : choose(a, b);

export function mergePlay(before: BmsPlay, now: BmsPlay): BmsPlay {
  if (now.kind !== 'best') return now;
  return {
    ...now,
    lamp: lampRank(before.lamp) > lampRank(now.lamp) ? before.lamp : now.lamp,
    playedAt: pick(before.playedAt, now.playedAt, Math.max),
    bp: pick(before.bp, now.bp, Math.min),
    exScore: pick(before.exScore, now.exScore, Math.max),
    maxCombo: pick(before.maxCombo, now.maxCombo, Math.max),
    playCount: pick(before.playCount, now.playCount, Math.max),
    clearCount: pick(before.clearCount, now.clearCount, Math.max),
  };
}

export const clearPlays = (): Promise<undefined> =>
  withStores('plays', 'readwrite', (tx) => tx.objectStore('plays').clear());
