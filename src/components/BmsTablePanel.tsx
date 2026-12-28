import { useCallback, useEffect, useState } from 'react';
import { tableFromFiles } from '../engine/bms/difficultyTable';
import type { DifficultyTable } from '../engine/bms/difficultyTable';
import { requestTable, subscribeTables, tableProgress } from '../engine/bms/tableLoader';
import { libraryChanged } from '../engine/bms/library';
import { TABLE_PRESETS, resolveTableUrl } from '../engine/bms/tablePresets';
import { listTables, loadAutoUpdate, removeTable, saveAutoUpdate, saveTable } from '../engine/bms/tableStore';
import { TableChooser } from './TableChooser';

const ORDER = new Map(TABLE_PRESETS.map((t, i) => [t.url, i]));

/** 保存済みの難易度表。リストの表を先に、追加した表を後に並べる */
export function useBmsTables() {
  const [tables, setTables] = useState<DifficultyTable[]>([]);
  const [progress, setProgress] = useState(tableProgress);
  const refresh = useCallback(async () => {
    const all = await listTables();
    const rank = (t: DifficultyTable) => ORDER.get(t.source) ?? ORDER.size;
    setTables(all.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'ja')));
  }, []);
  useEffect(() => {
    void refresh().catch(() => {});
    return subscribeTables((next) => {
      setProgress(next);
      if ([...next.values()].some((p) => p.state === 'done')) void refresh().catch(() => {});
    });
  }, [refresh]);
  return { tables, progress, refresh };
}

export function BmsTablePanel({ tables, progress, refresh }: ReturnType<typeof useBmsTables>) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [autoUpdate, setAutoUpdate] = useState(true);
  useEffect(() => void loadAutoUpdate().then(setAutoUpdate).catch(() => {}), []);
  const [choosing, setChoosing] = useState(false);
  const failed = [...progress.values()].filter((p) => p.state === 'failed');
  const loading = [...progress.values()].filter((p) => p.state === 'loading');
  const nameOf = (source: string) =>
    tables.find((t) => t.source === source)?.name ?? TABLE_PRESETS.find((t) => t.url === source)?.name ?? source;

  const addFiles = async (files: readonly File[]) => {
    setError(null);
    try {
      await saveTable(tableFromFiles(await Promise.all(files.map(async (f) => ({ name: f.name, text: await f.text() })))));
      libraryChanged();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <details className="bms-tables">
      <summary>難易度表の追加・更新（{tables.length}）</summary>
      <button className="btn btn-sm btn-primary" onClick={() => setChoosing(true)}>リストから選ぶ（足す・外す）</button>
      {choosing && (
        <TableChooser
          first={false}
          initial={TABLE_PRESETS.map((t) => t.url).filter((u) => tables.some((t) => t.source === u))}
          onClose={() => {
            setChoosing(false);
            void refresh().catch(() => {});
          }}
        />
      )}
      <form
        className="bms-tools"
        onSubmit={(e) => {
          e.preventDefault();
          if (url.trim() === '') return;
          setError(null);
          try {
            requestTable(resolveTableUrl(url));
            setUrl('');
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : String(reason));
          }
        }}
      >
        <input
          type="url"
          value={url}
          placeholder="難易度表のページの URL"
          aria-label="難易度表のページの URL"
          onChange={(e) => setUrl(e.target.value)}
        />
        <button className="btn btn-sm btn-primary" type="submit">URL から追加</button>
        <label className="btn btn-sm">
          JSON ファイルから追加
          <input
            type="file"
            accept=".json,application/json"
            multiple
            hidden
            onChange={(e) => {
              void addFiles([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
        </label>
      </form>
      {error && <div className="error-text" role="alert">{error}</div>}
      {loading.length > 0 && <div className="panel-sub" role="status">読み込み中: {loading.map((p) => nameOf(p.url)).join('、')}</div>}
      {failed.map((p) => (
        <div key={p.url} className={p.update ? 'panel-sub' : 'error-text'}>
          {nameOf(p.url)}: {p.error}{p.update && '（前に読んだ内容を使います）'}
        </div>
      ))}
      <label className="bms-auto">
        <input
          type="checkbox"
          checked={autoUpdate}
          onChange={(e) => {
            setAutoUpdate(e.target.checked);
            void saveAutoUpdate(e.target.checked).catch(() => {});
          }}
        />
        起動したときに、前の取得から1日以上たった表を自動で更新する
      </label>
      <ul className="bms-table-list">
        {tables.map((t) => (
          <li key={t.source}>
            <span>{t.symbol} {t.name}</span>
            <span className="panel-sub">{t.entries.length} 譜面・{new Date(t.fetchedAt).toLocaleDateString('ja-JP')} 取得</span>
            {!t.source.startsWith('file:') && (
              <button className="btn btn-sm" onClick={() => requestTable(t.source)}>更新</button>
            )}
            <button className="btn btn-sm" onClick={() => void removeTable(t.source).then(refresh).then(libraryChanged)}>外す</button>
          </li>
        ))}
      </ul>
    </details>
  );
}
