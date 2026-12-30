import { bytesOf } from '../../platform/files';
import type { ReadableFile } from '../../platform/files';
import type { SpeedPoint } from '../chartTraits';
import { BMS_RADAR_VERSION, analyzeBms } from './bmsRadar';
import { headerOf, isBmsFileName } from './bmsFile';
import type { BmsChartInfo } from './bmsPlay';
import { importPlayFile } from './importPlays';
import { md5 } from './md5';
import { decodeBms, parseBms } from './parseBms';
import { loadAnalyses, loadCharts, saveAnalyses, saveCharts, savePlays } from './playStore';
import type { ChartAnalysis } from './playStore';

/** 譜面フォルダの解析と、プレイ記録の取り込み。時間がかかるので、画面とは別に動かす */
export type LibraryRequest = { kind: 'scan' | 'import'; files: readonly ReadableFile[] };
export type LibraryMessage =
  | { type: 'progress'; done: number; total: number }
  | { type: 'finished'; message: string; warnings: string[] }
  | { type: 'failed'; message: string };

const BATCH = 50;
const scope = self as unknown as { postMessage(m: LibraryMessage): void; onmessage: ((e: MessageEvent<LibraryRequest>) => void) | null };

export function speedFeatures(speeds: readonly SpeedPoint[]): ChartAnalysis['speed'] {
  const moving = speeds.map((s) => Math.abs(s.speed)).filter((v) => v > 0);
  return {
    minBpm: Math.round(Math.min(...moving)),
    maxBpm: Math.round(Math.max(...moving)),
    changes: speeds.filter((s, i) => i > 0 && s.speed !== speeds[i - 1].speed).length,
    stops: speeds.filter((s) => s.stopMs !== undefined).length,
  };
}

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  // https と localhost 以外では使えない。その場合は md5 だけで照合する
  if (!crypto.subtle) return '';
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function scan(files: readonly ReadableFile[]): Promise<void> {
  const targets = files.filter((f) => isBmsFileName(f.name));
  if (targets.length === 0) throw new Error('BMS ファイル（.bms / .bme / .bml）が見つかりませんでした');
  const known = new Set((await loadCharts()).filter((c) => c.sha256).map((c) => c.md5));
  const analyzed = new Set((await loadAnalyses()).filter((a) => a.version === BMS_RADAR_VERSION).map((a) => a.md5));
  let skipped = 0;
  for (let i = 0; i < targets.length; i += BATCH) {
    const charts: BmsChartInfo[] = [];
    const analyses: ChartAnalysis[] = [];
    for (const file of targets.slice(i, i + BATCH)) {
      const bytes = new Uint8Array(await bytesOf(file));
      const id = md5(bytes);
      if (known.has(id) && analyzed.has(id)) continue;
      const source = decodeBms(bytes);
      try {
        const { notes, speeds } = parseBms(source);
        if (notes.length === 0) throw new Error('ノーツがありません');
        analyses.push({ md5: id, version: BMS_RADAR_VERSION, radar: analyzeBms(notes, speeds).radar, noteCount: notes.length, speed: speedFeatures(speeds) });
      } catch {
        // 7鍵でない譜面など。推定には使わない
        skipped++;
        continue;
      }
      const title = [headerOf(source, 'TITLE'), headerOf(source, 'SUBTITLE')].filter(Boolean).join(' ');
      charts.push({ md5: id, sha256: await sha256(bytes), title: title || file.name, artist: headerOf(source, 'ARTIST'), level: headerOf(source, 'PLAYLEVEL') });
    }
    await saveCharts(charts);
    await saveAnalyses(analyses);
    scope.postMessage({ type: 'progress', done: Math.min(i + BATCH, targets.length), total: targets.length });
  }
  scope.postMessage({
    type: 'finished',
    message: `${targets.length - skipped} 譜面を解析しました${skipped > 0 ? `（7鍵でないなどの理由で ${skipped} 譜面を除外）` : ''}`,
    warnings: [],
  });
}

async function importFiles(files: readonly ReadableFile[]): Promise<void> {
  const messages: string[] = [];
  const warnings: string[] = [];
  for (const [i, file] of files.entries()) {
    const result = importPlayFile(file.name, new Uint8Array(await bytesOf(file)));
    if (result.charts.length > 0) await saveCharts(result.charts);
    const { added } = await savePlays(result.plays);
    const total = result.plays.length > 0 ? `${result.plays.length} 件（新しい記録 ${added} 件）` : `${result.charts.length} 譜面`;
    messages.push(`${result.kinds.join('・')}: ${total}`);
    warnings.push(...result.warnings);
    scope.postMessage({ type: 'progress', done: i + 1, total: files.length });
  }
  scope.postMessage({ type: 'finished', message: messages.join('、'), warnings });
}

// 頼まれた順に1つずつ行う
let queue = Promise.resolve();
scope.onmessage = ({ data }) => {
  queue = queue.then(() => (data.kind === 'scan' ? scan(data.files) : importFiles(data.files))).catch((e: unknown) => {
    scope.postMessage({ type: 'failed', message: e instanceof Error ? e.message : String(e) });
  });
};
