import { useEffect, useState, useSyncExternalStore } from 'react';
import { chartResolver, summarizePlays } from './engine/bms/bmsPlay';
import type { BmsChartInfo, BmsPlay, ChartHistory } from './engine/bms/bmsPlay';
import { libraryStatus, subscribeLibrary } from './engine/bms/library';
import { loadAnalyses, loadCharts, loadPlays } from './engine/bms/playStore';
import type { ChartAnalysis } from './engine/bms/playStore';

export interface BmsLibrary {
  plays: BmsPlay[];
  charts: Map<string, BmsChartInfo>;
  analyses: Map<string, ChartAnalysis>;
  /** 譜面ごとの記録。鍵は md5（分からなければ sha256） */
  histories: Map<string, ChartHistory>;
  keyOf: (hashes: Pick<BmsPlay, 'md5' | 'sha256'>) => string;
}

export const useLibraryStatus = () => useSyncExternalStore(subscribeLibrary, libraryStatus);

/** 端末に保存した BMS の記録と譜面。読み込み中は null */
export function useBmsLibrary(): BmsLibrary | null {
  const { revision } = useLibraryStatus();
  const [library, setLibrary] = useState<BmsLibrary | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const [plays, charts, analyses] = await Promise.all([loadPlays(), loadCharts(), loadAnalyses()]);
      if (!alive) return;
      const keyOf = chartResolver(charts);
      setLibrary({
        plays,
        charts: new Map(charts.map((c) => [c.md5, c])),
        analyses: new Map(analyses.map((a) => [a.md5, a])),
        histories: summarizePlays(plays, keyOf),
        keyOf,
      });
    })().catch(() => {
      // 保存領域を使えない環境では、記録なしで表示する
    });
    return () => {
      alive = false;
    };
  }, [revision]);
  return library;
}
