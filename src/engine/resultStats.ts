import { isCleared } from './gaugeShift';
import type {
  ChartNote,
  ClearLamp,
  GaugeType,
  JudgeLiveSnapshot,
  JudgeRecord,
  LaneSyncStat,
  ResultSummary,
  TimingBin,
} from './types';

function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const raw = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return Number(raw.toFixed(1));
}

function computeMeanAndSd(values: number[]): { meanMs: number | null; sdMs: number | null } {
  if (values.length === 0) return { meanMs: null, sdMs: null };
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  const variance = values.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / values.length;
  return {
    meanMs: Number(mean.toFixed(1)),
    sdMs: Number(Math.sqrt(variance).toFixed(1)),
  };
}

const CLEAR_LAMPS: Record<GaugeType, ClearLamp> = { 'assist-easy': 'ASSIST CLEAR', easy: 'EASY CLEAR', normal: 'CLEAR', hard: 'HARD CLEAR', 'ex-hard': 'EX-HARD CLEAR', class: 'CLEAR' };

export function determineClearLamp(
  snapshot: JudgeLiveSnapshot,
  completed: boolean
): ClearLamp {
  if (!completed) return 'PRACTICE';
  if (snapshot.judgedCount === 0) return 'PRACTICE';

  const hasBreak =
    snapshot.counts.BAD > 0 || snapshot.counts.POOR - snapshot.counts.emptyPoor > 0;
  if (!hasBreak && snapshot.judgedCount >= snapshot.totalJudgements) {
    return 'FULL COMBO';
  }

  return !snapshot.gaugeDead && isCleared(snapshot.gaugeType, snapshot.gauge) ? CLEAR_LAMPS[snapshot.gaugeType] : 'FAILED';
}

export function buildTimingHistogram(deltasMs: number[]): TimingBin[] {
  // -150ms 〜 +150ms を 15ms 刻みの 20 ビンで集計
  const minMs = -150;
  const stepMs = 15;
  const binCount = 20;
  const bins: TimingBin[] = Array.from({ length: binCount }, (_, i) => {
    const fromMs = minMs + i * stepMs;
    const toMs = fromMs + stepMs;
    return {
      fromMs,
      toMs,
      count: 0,
      isPgreatZone: fromMs >= -15 && toMs <= 15,
    };
  });

  for (const d of deltasMs) {
    if (!Number.isFinite(d)) continue;
    const clamped = Math.max(minMs, Math.min(149.999, d));
    const idx = Math.floor((clamped - minMs) / stepMs);
    if (idx >= 0 && idx < binCount) {
      bins[idx].count++;
    }
  }
  return bins;
}

export function computeResultSummary(
  notes: ChartNote[],
  records: readonly JudgeRecord[],
  snapshot: JudgeLiveSnapshot,
  completed: boolean
): ResultSummary {
  const validDeltas: number[] = [];
  const laneDeltas: number[][] = Array.from({ length: 8 }, () => []);
  const laneTotal = new Array<number>(8).fill(0);
  const laneHit = new Array<number>(8).fill(0);
  const laneMiss = new Array<number>(8).fill(0);
  const laneEmptyPoor = new Array<number>(8).fill(0);
  const primaryRecordByNoteId = new Map<number, JudgeRecord>();

  for (const r of records) {
    if (r.lane < 0 || r.lane > 7) continue;
    // 反応しなくなってからの見逃しは、鍵盤ごとの弱点に数えない
    if (snapshot.frozen && r.targetTimeMs > snapshot.gaugeDeadAtMs!) continue;

    if (r.isEmptyPoor) {
      laneEmptyPoor[r.lane]++;
      continue;
    }

    laneTotal[r.lane]++;
    const isHit = r.judge === 'PGREAT' || r.judge === 'GREAT' || r.judge === 'GOOD';
    if (isHit) {
      laneHit[r.lane]++;
    } else {
      laneMiss[r.lane]++;
    }

    if (!r.missed && Number.isFinite(r.deltaMs)) {
      validDeltas.push(r.deltaMs);
      laneDeltas[r.lane].push(r.deltaMs);
    }

    if (r.noteId >= 0 && (r.phase === 'tap' || r.phase === 'cn-head')) {
      primaryRecordByNoteId.set(r.noteId, r);
    }
  }

  // 同時押し（2個以上の同時刻ノーツ群）における部分脱落鍵（ポロリ）の集計
  const chordDropCounts = new Array<number>(8).fill(0);
  let evaluatedChordGroups = 0;
  let partialChordDropGroups = 0;

  let i = 0;
  while (i < notes.length) {
    const groupStartMs = notes[i].timeMs;
    const group: ChartNote[] = [notes[i]];
    i++;
    while (i < notes.length && Math.abs(notes[i].timeMs - groupStartMs) < 0.5) {
      group.push(notes[i]);
      i++;
    }
    if (group.length < 2) continue;

    const judgedInGroup: { lane: number; ok: boolean }[] = [];
    for (const n of group) {
      const rec = primaryRecordByNoteId.get(n.id);
      if (!rec) continue;
      const ok = rec.judge === 'PGREAT' || rec.judge === 'GREAT' || rec.judge === 'GOOD';
      judgedInGroup.push({ lane: n.l, ok });
    }

    if (judgedInGroup.length < 2) continue;
    evaluatedChordGroups++;

    const hasSuccess = judgedInGroup.some((x) => x.ok);
    const failedItems = judgedInGroup.filter((x) => !x.ok);
    if (hasSuccess && failedItems.length > 0) {
      partialChordDropGroups++;
      for (const f of failedItems) {
        if (f.lane >= 0 && f.lane <= 7) {
          chordDropCounts[f.lane]++;
        }
      }
    }
  }

  const laneStats: LaneSyncStat[] = Array.from({ length: 8 }, (_, lane) => {
    const total = laneTotal[lane];
    const miss = laneMiss[lane];
    const { meanMs, sdMs } = computeMeanAndSd(laneDeltas[lane]);
    return {
      lane,
      totalNotes: total,
      hitCount: laneHit[lane],
      missCount: miss,
      emptyPoorCount: laneEmptyPoor[lane],
      missRate: total > 0 ? Number((miss / total).toFixed(4)) : 0,
      meanMs,
      sdMs,
      chordDropCount: chordDropCounts[lane],
    };
  });

  // 最弱レーン抽出（判定母数3以上の中で抜け率が最も高く、かつミス1件以上のレーン）
  let weakestLane: number | null = null;
  let worstScore = 0;
  for (const st of laneStats) {
    if (st.totalNotes < 3 || st.missCount === 0) continue;
    const score = st.missRate + st.chordDropCount * 0.015;
    if (score > worstScore) {
      worstScore = score;
      weakestLane = st.lane;
    }
  }

  const { meanMs, sdMs } = computeMeanAndSd(validDeltas);

  return {
    clearLamp: determineClearLamp(snapshot, completed),
    meanMs,
    medianMs: computeMedian(validDeltas),
    sdMs,
    validTimingSamples: validDeltas.length,
    histogram: buildTimingHistogram(validDeltas),
    laneStats,
    weakestLane,
    partialChordDropGroups,
    evaluatedChordGroups,
  };
}