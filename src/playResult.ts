import { chartFromNotes } from './engine/chartFromNotes';
import { formatTags } from './components/ChartTraits';
import { PLACEMENT_LABELS } from './components/placementOptions';
import { LOW_REFRESH_WARN_HZ } from './engine/limits';
import { configBandLabel, configLevelLabel } from './engine/levels';
import { analyzePlay, scoreCurve } from './engine/playAnalysis';
import type { BestRun } from './engine/playAnalysis';
import { laneOrderOf } from './engine/playChart';
import { replayRun } from './engine/replay';
import { computeResultSummary } from './engine/resultStats';
import { loadRunBundle } from './engine/runStore';
import type { RunBundle, RunOutcome, RunRecord } from './engine/runTypes';
import { analyzeGenerated } from './engine/traitGenerator';
import type { ChartData, ClearLamp, GaugeSample, JudgeRecord, JudgeLiveSnapshot, PlacementOption, PlayResultPayload } from './engine/types';

interface ResultInput {
  outcome: RunOutcome;
  chart: ChartData;
  placement: PlacementOption;
  placementSeed: number;
  playbackRate: number;
  records: readonly JudgeRecord[];
  snapshot: JudgeLiveSnapshot;
  gaugeHistory: readonly GaugeSample[];
  refresh: { estimatedHz: number; isLowRefreshWarning: boolean };
  best: BestRun | null;
}

export function buildPlayResult({ outcome, chart, placement, placementSeed, playbackRate, records, snapshot, gaugeHistory, refresh, best }: ResultInput): PlayResultPayload {
  return {
    outcome,
    traitLabel: formatTags(analyzeGenerated(chart, playbackRate)),
    ...(chart.source ? { source: chart.source } : {}),
    levelLabel: chart.source ? chart.source.title : configLevelLabel(chart.config),
    tableTag: chart.source ? chart.source.level || 'BMS' : configBandLabel(chart.config),
    bpm: chart.config.bpm,
    playbackRate,
    placementLabel: PLACEMENT_LABELS[placement],
    seed: chart.config.seed,
    snapshot,
    gaugeHistory: [...gaugeHistory],
    summary: computeResultSummary(chart.notes, records, snapshot, outcome === 'full'),
    analysis: analyzePlay(chart, records),
    laneOrder: laneOrderOf(chart.config, placement, placementSeed),
    best,
    chartDurationMs: chart.totalDurationMs,
    ...refresh,
  };
}

/** 保存してある打鍵から、プレイ直後と同じリザルトを作り直す */
export function resultOfRun(bundle: RunBundle, best: BestRun | null): PlayResultPayload {
  const { record, chart } = bundle;
  const judge = replayRun(bundle);
  return buildPlayResult({
    outcome: record.outcome,
    chart: chartFromNotes({ config: record.config, source: record.source, ...chart }),
    placement: record.placement,
    placementSeed: record.placementSeed,
    playbackRate: record.initialRate,
    records: judge.getRecords(),
    snapshot: judge.getSnapshot(),
    gaugeHistory: judge.getGaugeHistory(),
    refresh: { estimatedHz: record.estimatedHz, isLowRefreshWarning: record.estimatedHz < LOW_REFRESH_WARN_HZ },
    best,
  });
}

/** 同じ譜面を同じ判定幅で通した、beforeId より前の記録 */
function sameChartRuns(runs: readonly RunRecord[], chartHash: string, judgeTiming: string, beforeId?: string): RunRecord[] {
  const before = beforeId === undefined ? undefined : runs.find((r) => r.id === beforeId)?.startedAt;
  return runs
    .filter((r) => r.chartHash === chartHash && r.outcome === 'full' && (r.judgeTiming?.id ?? 'normal') === judgeTiming)
    .filter((r) => r.id !== beforeId && (before === undefined || r.startedAt < before));
}

/** EX スコアが最も高い記録。同点なら先に出したほう */
export function findBestRun(...args: Parameters<typeof sameChartRuns>): RunRecord | null {
  return sameChartRuns(...args)
    .reduce<RunRecord | null>((top, r) => {
      if (!top || r.digest.exScore > top.digest.exScore) return r;
      return r.digest.exScore === top.digest.exScore && r.startedAt < top.startedAt ? r : top;
    }, null);
}

/** 配置が違っても、元が同じ譜面なら同じ曲とみなす */
export function findBestOfSong(runs: readonly RunRecord[], { source, config }: ChartData): RunRecord | null {
  const key = source ? '' : JSON.stringify(config);
  return runs
    .filter((r) => r.outcome === 'full' && r.initialRate === 1 && r.controls.length === 0 && (source ? r.source?.md5 === source.md5 : !r.source && JSON.stringify(r.config) === key))
    .reduce<RunRecord | null>((top, r) => (!top || r.digest.exScore > top.digest.exScore ? r : top), null);
}

const LAMPS: readonly ClearLamp[] = ['PRACTICE', 'FAILED', 'CLEAR', 'HARD CLEAR', 'EX-HARD CLEAR', 'FULL COMBO'];

export async function loadBestRun(...args: Parameters<typeof sameChartRuns>): Promise<BestRun | null> {
  const runs = sameChartRuns(...args);
  const record = findBestRun(...args);
  const bundle = record && (await loadRunBundle(record));
  if (!bundle) return null;
  return {
    runId: bundle.record.id,
    playedAt: bundle.record.startedAt,
    exScore: bundle.record.digest.exScore,
    curve: scoreCurve(replayRun(bundle).getRecords()),
    clearLamp: LAMPS[Math.max(...runs.map((r) => LAMPS.indexOf(r.entry.clearLamp)))],
    missCount: Math.min(...runs.map((r) => r.digest.counts.BAD + r.digest.counts.POOR)),
  };
}
