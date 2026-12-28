import { chartFromNotes } from '../chartFromNotes';
import type { NoteSource } from '../chartFromNotes';
import { DEFAULT_GENERATOR_CONFIG } from '../share';
import type { BpmSegment, ChartData, ChartNote, ChartSource } from '../types';
import { decodeBms, parseBms } from './parseBms';

/** これを超える譜面は扱わない。届いた値をそのまま信じると、端末が止まるため */
const MAX_NOTES = 30_000;
const MAX_MS = 20 * 60_000;
const MAX_SEGMENTS = 20_000;
const MAX_BEATS = 20_000;

/** 譜面だけを抜き出したもの。音も画像も、元のファイル名も含まない */
export interface BmsChartData {
  timeline: BpmSegment[];
  /** 小節線の拍の位置。小節の長さが変わる譜面のために持つ */
  bars: number[];
  notes: ChartNote[];
}

export function readBmsChart(bytes: Uint8Array): { data: BmsChartData; warnings: string[] } {
  const { timeline, bars, notes, warnings } = parseBms(decodeBms(bytes));
  if (notes.length === 0) throw new Error('ノーツがありません');
  return { data: { timeline, bars, notes }, warnings };
}

/** 生成した譜面と同じ画面・同じ判定で遊べる形にする */
export function bmsToChart({ timeline, bars, notes }: BmsChartData, source: ChartSource): ChartData {
  const base: NoteSource = {
    // 生成の設定は使わない。配置オプションの計算に要る値だけが意味を持つ
    config: { ...DEFAULT_GENERATOR_CONFIG, bpm: timeline[0].bpm, seed: 0 },
    leadInBeats: 0,
    bpmTimeline: timeline,
    notes,
    barLines: bars,
    source,
  };
  const chart = chartFromNotes(base);
  chart.config.bpm = Math.round(chart.referenceBpm);
  return chart;
}

/** 送るための詰めた形。1ノーツ40文字ほどになる */
export type PackedBms = { t: number[][]; b: number[]; n: number[][] };

export function packBms({ timeline, bars, notes }: BmsChartData): PackedBms {
  return {
    t: timeline.map((s) => [s.beat, s.bpm, s.timeMs, ...(s.stop ? [1] : [])]),
    b: bars,
    n: notes.map((n) => [n.t, n.timeMs, n.l, ...(n.type === 1 ? [n.end!, n.endTimeMs!] : [])]),
  };
}

const within = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

/** 他人から届いた譜面を、値を1つずつ確かめて戻す */
export function unpackBms(raw: unknown): BmsChartData {
  const bad = () => new Error('届いた譜面を読めません');
  if (typeof raw !== 'object' || raw === null) throw bad();
  const { t, b, n } = raw as Record<string, unknown>;
  if (!Array.isArray(t) || !Array.isArray(b) || !Array.isArray(n)) throw bad();
  if (t.length === 0 || t.length > MAX_SEGMENTS || b.length > MAX_SEGMENTS || n.length === 0 || n.length > MAX_NOTES) throw bad();
  let beat = 0;
  let ms = 0;
  const timeline = t.map((row: unknown): BpmSegment => {
    if (!Array.isArray(row) || !within(row[0], beat, MAX_BEATS) || !within(row[1], 0.01, 1e7) || !within(row[2], ms, MAX_MS)) throw bad();
    [beat, , ms] = row as number[];
    return { beat, bpm: row[1], timeMs: ms, ...(row[3] === 1 ? { stop: true as const } : {}) };
  });
  if (timeline[0].beat !== 0 || timeline[0].timeMs !== 0) throw bad();
  let last = 0;
  const notes = n.map((row: unknown, i): ChartNote => {
    if (!Array.isArray(row) || !within(row[0], 0, MAX_BEATS) || !within(row[1], last, MAX_MS) || !Number.isInteger(row[2]) || !within(row[2], 0, 7)) throw bad();
    last = row[1];
    const note = { id: i + 1, t: row[0], timeMs: row[1], l: row[2] };
    if (row.length === 3) return { ...note, type: 0 };
    if (!within(row[3], row[0], MAX_BEATS) || !within(row[4], row[1], MAX_MS)) throw bad();
    return { ...note, type: 1, end: row[3], endTimeMs: row[4] };
  });
  if (!b.every((v) => within(v, 0, MAX_BEATS))) throw bad();
  return { timeline, bars: b as number[], notes };
}
