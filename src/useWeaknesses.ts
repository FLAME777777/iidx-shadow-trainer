import { useEffect, useState } from 'react';
import { TRAITS_VERSION } from './engine/chartTraits';
import { loadRunBundle } from './engine/runStore';
import type { RunRecord } from './engine/runTypes';
import { findWeaknesses, samplePlay } from './engine/weakness';
import type { PlaySample, UnitResult } from './engine/weakness';

/** 今の苦手を見るため、新しいものだけを使う */
export const RECENT_PLAYS = 60;

export interface WeaknessReport {
  results: UnitResult[];
  /** 集計に使えたプレイの数 */
  plays: number;
  /** 記録を読めず、使えなかったプレイの数 */
  skipped: number;
}

/** 再判定は重いので、1プレイにつき1回だけ行う。記録は書き換わらないので、覚えておいてよい */
const samples = new Map<string, PlaySample | null>();

async function sampleOf(record: RunRecord): Promise<PlaySample | null> {
  const key = `${record.id}:${record.chartHash}:${TRAITS_VERSION}`;
  const known = samples.get(key);
  if (known !== undefined) return known;
  const bundle = await loadRunBundle(record);
  // 保存がまだ終わっていないことがあるので、見つからなかったことは覚えない
  if (!bundle) return null;
  const sample = samplePlay(bundle);
  samples.set(key, sample);
  return sample;
}

/** 分析画面を開いている間だけ集計する。まだなら null */
export function useWeaknesses(runs: readonly RunRecord[]): WeaknessReport | null {
  const [report, setReport] = useState<WeaknessReport | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const used: PlaySample[] = [];
      const recent = runs.slice(0, RECENT_PLAYS);
      for (const record of recent) {
        // 読めない記録があっても、残りで続ける
        const sample = await sampleOf(record).catch(() => null);
        if (!alive) return;
        if (sample) used.push(sample);
      }
      setReport({ results: findWeaknesses(used), plays: used.length, skipped: recent.length - used.length });
    })();
    return () => {
      alive = false;
    };
  }, [runs]);
  return report;
}
