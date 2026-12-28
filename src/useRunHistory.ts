import { useCallback, useEffect, useMemo, useState } from 'react';
import { clearPlayHistory, loadPlayHistory, savePlayHistory } from './engine/analytics';
import { exportRuns, importRuns } from './engine/runArchive';
import type { ImportReport } from './engine/runArchive';
import {
  bmsRuns,
  clearRuns,
  completeRuns,
  deleteRun,
  importLegacyHistory,
  loadRuns,
  saveRun,
  toPlayHistory,
} from './engine/runStore';
import type { RunBundle, RunRecord, StoredRun } from './engine/runTypes';
import type { PlayHistoryEntry } from './engine/types';

export interface RunHistory {
  /** 分析対象の成績（新しい順） */
  entries: PlayHistoryEntry[];
  /** 打鍵まで残っている通しプレイ（新しい順）。苦手の集計に使う */
  completeRuns: RunRecord[];
  /** 通しで遊んだ BMS（新しい順） */
  bmsRuns: RunRecord[];
  /** 途中で止めたものやループも含む、保存済みの全記録数 */
  storedCount: number;
  error: string | null;
  record: (bundle: RunBundle) => void;
  remove: (id: string) => void;
  clear: () => void;
  exportAll: () => Promise<Blob>;
  importAll: (text: string) => Promise<ImportReport>;
}

const SAVE_ERROR =
  'プレイ記録を保存できませんでした。ブラウザの空き容量やプライベートモードの設定を確認してください。';

export function useRunHistory(): RunHistory {
  const [runs, setRuns] = useState<StoredRun[]>([]);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => setRuns(await loadRuns()), []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const legacy = loadPlayHistory();
      try {
        await importLegacyHistory(legacy);
        const loaded = await loadRuns();
        // 読み込み中に終わったプレイを消さない
        if (alive) setRuns((prev) => mergeById(prev, loaded));
      } catch {
        if (!alive) return;
        setError(SAVE_ERROR);
        setRuns((prev) =>
          mergeById(
            prev,
            legacy.map((entry) => ({ kind: 'legacy', id: entry.id, startedAt: entry.playedAt, entry }))
          )
        );
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const record = useCallback((bundle: RunBundle) => {
    setRuns((prev) => mergeById([bundle.record], prev));
    saveRun(bundle).catch(() => setError(SAVE_ERROR));
  }, []);

  const remove = useCallback((id: string) => {
    setRuns((prev) => prev.filter((r) => r.id !== id));
    // 旧保存先にも控えが残っているので両方から消す
    savePlayHistory(loadPlayHistory().filter((e) => e.id !== id));
    deleteRun(id).catch(() => setError(SAVE_ERROR));
  }, []);

  const clear = useCallback(() => {
    setRuns([]);
    clearPlayHistory();
    clearRuns().catch(() => setError(SAVE_ERROR));
  }, []);

  const importAll = useCallback(
    async (text: string) => {
      try {
        return await importRuns(text);
      } finally {
        await reload();
      }
    },
    [reload]
  );

  const entries = useMemo(() => toPlayHistory(runs), [runs]);
  const complete = useMemo(() => completeRuns(runs), [runs]);
  const bms = useMemo(() => bmsRuns(runs), [runs]);
  return {
    entries,
    completeRuns: complete,
    bmsRuns: bms,
    storedCount: runs.length,
    error,
    record,
    remove,
    clear,
    exportAll: exportRuns,
    importAll,
  };
}

/** 先に渡した側を優先する。 */
function mergeById(first: StoredRun[], rest: StoredRun[]): StoredRun[] {
  const ids = new Set(first.map((r) => r.id));
  return [...first, ...rest.filter((r) => !ids.has(r.id))];
}
