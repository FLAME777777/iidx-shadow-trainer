import { sanitizeHistoryEntry } from './analytics';
import { isGaugeType, keepsShift } from './gaugeShift';
import { isJudgeTiming, isJudgeWindows } from './judge';
import { computeChartHash } from './chartHash';
import { STORAGE_NAMESPACE } from './identity';
import { verifyReplay } from './replay';
import { loadRunBundle, loadRuns, putLegacyRun, saveRun } from './runStore';
import { RUN_SCHEMA_VERSION } from './runTypes';
import type { InputColumns, RunBundle, RunRecord, StoredChart } from './runTypes';
import { sanitizeGeneratorConfig } from './share';
import type { ChartSource } from './types';

// 書き出し形式は JSON Lines（1行目が見出し、以降は1プレイ1行）。件数が増えても1行ずつ処理できる。
export const RUNS_FORMAT = `${STORAGE_NAMESPACE}/runs`;

/** 記録として受け付ける譜面時刻の上限（24時間）。異常な値で再生処理が終わらなくなるのを防ぐ。 */
const MAX_CHART_MS = 24 * 60 * 60 * 1000;

function isChartTime(v: unknown): boolean {
  return typeof v === 'number' && Math.abs(v) <= MAX_CHART_MS;
}

const COLUMN_TYPES = {
  lane: Uint8Array,
  kind: Uint8Array,
  source: Uint8Array,
  judged: Uint8Array,
  chartMs: Float64Array,
  perfMs: Float64Array,
  deviceMs: Float64Array,
  quantMs: Float64Array,
  watermarkMs: Float64Array,
} as const;
type ColumnName = keyof typeof COLUMN_TYPES;
const COLUMN_NAMES = Object.keys(COLUMN_TYPES) as ColumnName[];

export function serializeBundle({ record, chart, inputs }: RunBundle): string {
  const cols: Record<string, (number | null)[]> = {};
  for (const name of COLUMN_NAMES) {
    cols[name] = Array.from(inputs[name], (v) => (Number.isFinite(v) ? v : null));
  }
  return JSON.stringify({ type: 'run', record, chart, inputs: cols });
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function parseColumns(raw: unknown): InputColumns {
  if (!isObject(raw) || !Array.isArray(raw.lane)) throw new Error('入力ログがありません。');
  const count = raw.lane.length;
  const out: Record<string, unknown> = { count };
  for (const name of COLUMN_NAMES) {
    const src = raw[name];
    if (!Array.isArray(src) || src.length !== count) throw new Error('入力ログの長さが不正です。');
    const nullable = name === 'deviceMs' || name === 'watermarkMs';
    const nums = src.map((v) => {
      if (v === null && nullable) return Number.NaN;
      if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error('入力ログの値が不正です。');
      return v;
    });
    out[name] = COLUMN_TYPES[name].from(nums);
  }
  const cols = out as unknown as InputColumns;
  if (![...cols.chartMs, ...cols.watermarkMs].every((v) => Number.isNaN(v) || isChartTime(v))) {
    throw new Error('入力ログの時刻が範囲外です。');
  }
  if (cols.lane.some((l) => l > 7)) throw new Error('入力ログのレーンが不正です。');
  return cols;
}

const HASH = /^[0-9a-f]{32}$/;
const SHA256 = /^[0-9a-f]{64}$/;
/** 見せる文字の長さの上限 */
const TEXT_LIMIT = 200;

export function cleanSource(raw: unknown): ChartSource {
  if (!isObject(raw) || raw.kind !== 'bms' || typeof raw.md5 !== 'string' || !HASH.test(raw.md5)) throw new Error('譜面の出どころを読めません。');
  const text = (v: unknown): string => (typeof v === 'string' ? v.slice(0, TEXT_LIMIT) : '');
  const sha256 = typeof raw.sha256 === 'string' && SHA256.test(raw.sha256) ? { sha256: raw.sha256 } : {};
  const practice = typeof raw.practiceOf === 'string' && HASH.test(raw.practiceOf) ? { practiceOf: raw.practiceOf } : {};
  return { kind: 'bms', md5: raw.md5, title: text(raw.title), artist: text(raw.artist), level: text(raw.level), ...sha256, ...practice };
}

/** 外部ファイル由来の1行を検証して読む。壊れている・改変されている場合は例外。 */
export function parseBundle(raw: unknown): RunBundle {
  if (!isObject(raw) || !isObject(raw.record) || !isObject(raw.chart)) {
    throw new Error('プレイ記録の形式が不正です。');
  }
  const record = raw.record as unknown as RunRecord;
  const chart = raw.chart as unknown as StoredChart;
  if (record.kind !== 'run' || record.schemaVersion !== RUN_SCHEMA_VERSION) {
    throw new Error('未対応の記録形式です。');
  }
  if (typeof record.id !== 'string' || record.id.length === 0 || record.id.length > 64) {
    throw new Error('記録の id が不正です。');
  }
  if (Number.isNaN(Date.parse(record.startedAt))) throw new Error('記録の日時が不正です。');
  const entry = sanitizeHistoryEntry(record.entry as unknown as Record<string, unknown>);
  if (!entry) throw new Error('成績の形式が不正です。');
  if (computeChartHash(chart) !== chart.hash || chart.hash !== record.chartHash) {
    throw new Error('譜面データが破損しています。');
  }
  const timing = record.judgeTiming;
  if (timing !== undefined && !(isJudgeTiming(timing?.id) && isJudgeWindows(timing.windows))) {
    throw new Error('判定幅が不正です。');
  }
  if (record.gaugeShift !== undefined && !keepsShift(record.gaugeShift)) throw new Error('ゲージの設定が不正です。');
  if (record.gaugeFloor !== undefined && record.gaugeFloor !== 'normal' && record.gaugeFloor !== 'assist-easy') throw new Error('ゲージの設定が不正です。');
  if (!isGaugeType(record.initialGaugeType)) throw new Error('ゲージの設定が不正です。');
  const { course } = record;
  if (course !== undefined && !(typeof course?.name === 'string' && Array.isArray(course.constraints) && [course.stage, course.stages, course.combo].every((v) => Number.isInteger(v) && v >= 0) && course.gauge > 0 && course.gauge <= 100)) throw new Error('段位の記録が不正です。');
  const times = [record.finalWatermarkMs, ...record.controls.map((c) => c.watermarkMs)];
  if (
    !isChartTime(record.start.chartMs) ||
    !times.every((v) => v === null || isChartTime(v)) ||
    !chart.notes.every((n) => isChartTime(n.timeMs) && isChartTime(n.endTimeMs ?? 0))
  ) {
    throw new Error('記録の時刻が範囲外です。');
  }
  const bundle: RunBundle = {
    record: { ...record, config: sanitizeGeneratorConfig(record.config), entry, ...(record.source === undefined ? {} : { source: cleanSource(record.source) }) },
    chart,
    inputs: parseColumns(raw.inputs),
  };
  const check = verifyReplay(bundle);
  if (check.sameJudgeVersion && !check.matches) {
    throw new Error('入力ログと成績が一致しません。');
  }
  return bundle;
}

/** 1プレイ1行。前の版では、この前に RUNS_FORMAT の見出しだけを付けて書き出していた */
export async function exportRunLines(): Promise<string[]> {
  const parts: string[] = [];
  for (const run of await loadRuns()) {
    if (run.kind === 'legacy') {
      parts.push(`${JSON.stringify({ type: 'legacy', entry: run.entry })}\n`);
      continue;
    }
    const bundle = await loadRunBundle(run);
    if (bundle) parts.push(`${serializeBundle(bundle)}\n`);
  }
  return parts;
}

export interface ImportReport {
  added: number;
  skipped: number;
  rejected: number;
}

/** 既にある記録は上書きしない。読めない行は飛ばして件数だけ返す。 */
export async function importRunLines(lines: readonly string[]): Promise<ImportReport> {
  const known = new Set((await loadRuns()).map((r) => r.id));
  const report: ImportReport = { added: 0, skipped: 0, rejected: 0 };
  for (const line of lines) {
    let store: () => Promise<void>;
    let id: string;
    try {
      const raw: unknown = JSON.parse(line);
      if (isObject(raw) && raw.type === 'legacy') {
        const entry = isObject(raw.entry) ? sanitizeHistoryEntry(raw.entry) : null;
        if (!entry) throw new Error('成績の形式が不正です。');
        id = entry.id;
        store = () => putLegacyRun({ kind: 'legacy', id: entry.id, startedAt: entry.playedAt, entry });
      } else {
        const bundle = parseBundle(raw);
        id = bundle.record.id;
        store = () => saveRun(bundle);
      }
    } catch {
      report.rejected++;
      continue;
    }
    if (known.has(id)) {
      report.skipped++;
      continue;
    }
    // 保存先の失敗（容量不足など）は「壊れた行」と区別し、呼び出し側へ伝える
    await store();
    known.add(id);
    report.added++;
  }
  return report;
}
