import { readBmsChart } from './engine/bms/bmsChart';
import type { BmsChartData } from './engine/bms/bmsChart';
import { isBmsFileName, readBmsSong } from './engine/bms/bmsFile';
import type { BmsSong } from './engine/bms/bmsFile';
import { LiveStore } from './liveStore';

/** 画面を止めないよう、この数ごとに一覧を更新する */
const BATCH = 40;

/** 読み込んだフォルダの譜面。画面を移っても残し、ページを閉じると消える */
export const bmsSongs = new LiveStore<ReadonlyMap<string, BmsSong>>(new Map());
export const bmsScan = new LiveStore<string | null>(null);
let runId = 0;

export async function addBmsFiles(files: readonly File[]): Promise<void> {
  const targets = files.filter((f) => isBmsFileName(f.name));
  const run = ++runId;
  if (targets.length === 0) return bmsScan.set('BMS ファイル（.bms / .bme / .bml）が見つかりませんでした');
  const found = new Map(bmsSongs.get());
  let failed = 0;
  for (let i = 0; i < targets.length; i += BATCH) {
    const rows = await Promise.all(targets.slice(i, i + BATCH).map((f) => readBmsSong(f).catch(() => null)));
    if (run !== runId) return;
    for (const row of rows) {
      if (row) found.set(row.md5, row);
      else failed++;
    }
    bmsSongs.set(new Map(found));
    bmsScan.set(`${Math.min(i + BATCH, targets.length)} / ${targets.length} 譜面を読み込み中…`);
    await new Promise((r) => setTimeout(r));
  }
  bmsScan.set(failed > 0 ? `${failed} 譜面は読めませんでした` : null);
}

/** 手元にある譜面だけを読む。なければ null */
export async function loadOwnChart(md5: string): Promise<BmsChartData | null> {
  const song = bmsSongs.get().get(md5);
  return song ? readBmsChart(new Uint8Array(await song.file.arrayBuffer())).data : null;
}
