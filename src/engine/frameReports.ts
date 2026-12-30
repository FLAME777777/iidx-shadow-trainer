import type { FrameReport } from './frameLog';
import { storageKey } from './identity';
import type { ChartData } from './types';
import { storage } from '../platform/storage';

/**
 * プレイごとのコマの乱れの記録。再生が止まるたびに自動で残り、ボタンは取り出すだけ。
 * 引っかかったあとにすぐ遊び直しても、ページを開き直しても、直近の分は消えない。
 */
export interface SavedFrameReport extends FrameReport {
  at: string;
  build: string;
  chart: Record<string, unknown>;
  screen: Record<string, unknown>;
}

const KEY = storageKey('frame-reports-v1');
export const REPORTS_KEPT = 20;

export function loadFrameReports(): SavedFrameReport[] {
  try {
    const raw: unknown = JSON.parse(storage.getItem(KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((r): r is SavedFrameReport => typeof r === 'object' && r !== null && typeof r.frames === 'number') : [];
  } catch {
    return [];
  }
}

/** 新しい順に並べて返す。曲名は入れない */
export function saveFrameReport(report: FrameReport, chart: ChartData): SavedFrameReport[] {
  const { config } = chart;
  const entry: SavedFrameReport = {
    ...report,
    at: new Date().toISOString(),
    build: import.meta.env.DEV ? '開発サーバー' : '本番',
    chart: chart.source
      ? { kind: 'BMS', notes: chart.notes.length }
      : { mode: config.mode, mixModes: config.mixModes, level: config.level, bpm: config.bpm, measures: config.measures, cnRange: config.cnRange, seed: config.seed },
    screen: { width: screen.width, height: screen.height, ratio: devicePixelRatio, secondMonitor: (screen as Screen & { isExtended?: boolean }).isExtended ?? null },
  };
  const next = [entry, ...loadFrameReports()].slice(0, REPORTS_KEPT);
  try {
    storage.setItem(KEY, JSON.stringify(next));
  } catch {
    // 保存できなくても、開いている間は取り出せる
  }
  return next;
}
