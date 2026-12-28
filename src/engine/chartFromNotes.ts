import { beatToTimeMs, rebuildMeasureStats } from './generator';
import type { BpmSegment, ChartData, ChartNote, ChartSource, GeneratorConfig, MeasureStat } from './types';

export interface NoteSource {
  config: GeneratorConfig;
  leadInBeats: number;
  bpmTimeline: BpmSegment[];
  notes: ChartNote[];
  barLines?: number[];
  source?: ChartSource;
}

/** ノーツの並びから、流せる譜面を組み立てる。生成器を通さないので、保存した譜面をそのまま再現できる */
export function chartFromNotes({ config, leadInBeats, bpmTimeline, notes, barLines, source }: NoteSource): ChartData {
  const lastBeat = notes.reduce((max, n) => Math.max(max, n.end ?? n.t), leadInBeats);
  const totalMeasures = Math.max(1, Math.floor((lastBeat - leadInBeats) / 4 + 1e-6) + 1);
  const bpmAt = (beat: number): number => bpmTimeline.findLast((s) => s.beat <= beat + 1e-6)?.bpm ?? bpmTimeline[0]?.bpm ?? config.bpm;
  const mode = config.mode === 'mix' ? 'randa' : config.mode;
  const empty: MeasureStat[] = Array.from({ length: totalMeasures }, (_, i) => ({
    measure: i + 1, normal: 0, cn: 0, scratch: 0, total: 0, mode, bpm: bpmAt(leadInBeats + i * 4),
  }));
  return {
    // 終わりの決まった譜面として流す
    config: { ...config, infinite: false, measures: totalMeasures },
    leadInBeats,
    referenceBpm: mainBpm(bpmTimeline, leadInBeats + totalMeasures * 4) ?? config.bpm,
    bpmTimeline,
    notes,
    measureStats: rebuildMeasureStats(empty, notes, leadInBeats),
    totalMeasures,
    ...(barLines ? { barLines } : {}),
    ...(source ? { source } : {}),
    totalDurationMs: beatToTimeMs(bpmTimeline, leadInBeats + totalMeasures * 4 + 2),
    _state: { nextId: notes.length, chunkIndex: 0, lastLaneEndMs: new Array<number>(8).fill(-1e9), activeCnEndMs: new Array<number>(8).fill(-1e9), prevLanes: [] },
  };
}

/** いちばん長く流れる速さ。ハイスピードの基準にする */
function mainBpm(timeline: readonly BpmSegment[], endBeat: number): number | null {
  const lengths = new Map<number, number>();
  timeline.forEach((s, i) => {
    const ms = Math.max(0, ((timeline[i + 1]?.beat ?? endBeat) - s.beat) * (60_000 / s.bpm));
    lengths.set(s.bpm, (lengths.get(s.bpm) ?? 0) + ms);
  });
  return [...lengths].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
