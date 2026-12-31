import { chartFromNotes } from './engine/chartFromNotes';
import { formatTags } from './components/ChartTraits';
import { PLACEMENT_LABELS } from './components/placementOptions';
import { GENERATOR_VERSION, LOW_REFRESH_WARN_HZ } from './engine/limits';
import { configBandLabel, configLevelLabel } from './engine/levels';
import { analyzePlay, scoreCurve } from './engine/playAnalysis';
import type { BestRun } from './engine/playAnalysis';
import { laneOrderOf } from './engine/playChart';
import { replayRun } from './engine/replay';
import { computeResultSummary } from './engine/resultStats';
import { bestSummary, runsOfSong, songKeyOfChart } from './engine/runIndex';
import { loadRunBundle } from './engine/runStore';
import type { RunBundle, RunOutcome, RunRecord } from './engine/runTypes';
import { analyzeGenerated } from './engine/traitGenerator';
import type { ChartData, GaugeSample, JudgeRecord, JudgeLiveSnapshot, PlacementOption, PlayResultPayload } from './engine/types';

interface ResultInput {
  outcome: RunOutcome;
  /** 途中で終わらせた。記録は中断のままで、画面には FAILED と出す */
  stopped?: boolean;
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

export function buildPlayResult({ outcome, stopped = false, chart, placement, placementSeed, playbackRate, records, snapshot, gaugeHistory, refresh, best }: ResultInput): PlayResultPayload {
  const summary = computeResultSummary(chart.notes, records, snapshot, outcome === 'full');
  return {
    outcome,
    stopped,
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
    summary: stopped ? { ...summary, clearLamp: 'FAILED' } : summary,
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

/** 横に並べて流す自己ベスト。配置が違っても、元が同じ譜面なら同じ曲とみなす */
export const findBestOfSong = (runs: readonly RunRecord[], chart: ChartData): RunRecord | null =>
  runsOfSong(runs, songKeyOfChart(chart, GENERATOR_VERSION))
    .filter((r) => r.initialRate === 1 && r.controls.length === 0)
    .reduce<RunRecord | null>((top, r) => (!top || r.digest.exScore > top.digest.exScore ? r : top), null);

/** 計算し終えた、スコアの伸び方。打鍵の読み直しと採点し直しは、1つの記録につき1回で済ませる */
const curves = new Map<string, BestRun['curve']>();
const MAX_CURVES = 50;

async function curveOf(record: RunRecord): Promise<BestRun['curve'] | null> {
  const known = curves.get(record.id);
  if (known) return known;
  const bundle = await loadRunBundle(record);
  if (!bundle) return null;
  const curve = scoreCurve(replayRun(bundle).getRecords());
  if (curves.size >= MAX_CURVES) curves.delete(curves.keys().next().value!);
  curves.set(record.id, curve);
  return curve;
}

export async function loadBestRun(...args: Parameters<typeof bestSummary>): Promise<BestRun | null> {
  const best = bestSummary(...args);
  const curve = best && (await curveOf(best.record));
  if (!best || !curve) return null;
  const { record, clearLamp, missCount } = best;
  return { runId: record.id, playedAt: record.startedAt, exScore: record.digest.exScore, curve, clearLamp, missCount };
}
