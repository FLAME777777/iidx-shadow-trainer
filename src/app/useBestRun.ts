import { useEffect, useMemo, useRef, useState } from 'react';
import { GENERATOR_VERSION } from '../engine/limits';
import type { BestRun } from '../engine/playAnalysis';
import { songKeyOfChart } from '../engine/runIndex';
import type { ChartData, PlaySettings } from '../engine/types';
import { findBestOfSong, loadBestRun } from '../playResult';
import type { RunHistory } from '../useRunHistory';

interface BestRunInput {
  runHistory: RunHistory;
  settings: PlaySettings;
  baseChart: ChartData;
}

/** スコアグラフと自己ベストの並走に使う、これまでの記録 */
export function useBestRun({
  runHistory,
  settings,
  baseChart,
}: BestRunInput) {
  /** 今の譜面の自己ベスト */
  const [bestRun, setBestRun] = useState<BestRun | null>(null);
  const bestRunRef = useRef(bestRun);
  bestRunRef.current = bestRun;

  // スコアグラフで比べる自己ベスト。結果が出たあとは、開いている間のリザルトには影響しない
  const { completeRuns, bmsRuns: playedBms } = runHistory;
  useEffect(() => {
    let alive = true;
    const terms = { timing: settings.judgeTiming, rate: settings.playbackRate, placement: settings.placement };
    const found = baseChart.config.infinite ? Promise.resolve(null) : loadBestRun(baseChart.source ? playedBms : completeRuns, songKeyOfChart(baseChart, GENERATOR_VERSION), terms);
    void found.catch(() => null).then((best) => {
      if (alive) setBestRun(best);
    });
    return () => {
      alive = false;
    };
  }, [baseChart, completeRuns, playedBms, settings.judgeTiming, settings.playbackRate, settings.placement]);

  // 配置が違っても、同じ曲の中でいちばん良いプレイを並べる
  const bestOfSong = useMemo(
    () => (settings.bestLaneEnabled ? findBestOfSong(baseChart.source ? playedBms : completeRuns, baseChart) : null),
    [settings.bestLaneEnabled, baseChart, playedBms, completeRuns]
  );

  return { bestRunRef, bestRun, bestOfSong };
}
