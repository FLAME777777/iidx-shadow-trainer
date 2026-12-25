import { useState } from 'react';
import type { ChangeEvent } from 'react';
import { STORAGE_NAMESPACE } from '../engine/identity';
import type { RunHistory } from '../useRunHistory';

export function BackupPanel({ runHistory }: { runHistory: RunHistory }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const run = async (task: () => Promise<string>) => {
    setBusy(true);
    setMessage(null);
    setFailed(null);
    try {
      setMessage(await task());
    } catch (err) {
      setFailed(err instanceof Error ? err.message : '処理に失敗しました。');
    } finally {
      setBusy(false);
    }
  };

  const handleExport = () =>
    run(async () => {
      const url = URL.createObjectURL(await runHistory.exportAll());
      const a = document.createElement('a');
      a.href = url;
      a.download = `${STORAGE_NAMESPACE}-runs-${new Date().toISOString().slice(0, 10)}.jsonl`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      return `${runHistory.storedCount} 件を書き出しました。`;
    });

  const handleImport = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void run(async () => {
      const r = await runHistory.importAll(await file.text());
      return `${r.added} 件を追加しました（保存済み ${r.skipped} 件、読めなかった記録 ${r.rejected} 件）。`;
    });
  };

  return (
    <div className="panel">
      <div className="panel-header">
        <h2 className="panel-title">プレイ記録のバックアップ</h2>
        <div className="inline-row">
          <button
            className="btn btn-sm"
            disabled={busy || runHistory.storedCount === 0}
            onClick={() => void handleExport()}
          >
            ファイルに書き出す
          </button>
          <label className="btn btn-sm file-btn">
            ファイルから読み込む
            <input type="file" accept=".jsonl" disabled={busy} onChange={handleImport} />
          </label>
        </div>
      </div>
      <p className="panel-sub">
        譜面・打鍵の記録を {runHistory.storedCount}{' '}
        件保存しています（途中で止めたプレイや区間ループも含みます。得意・不得意の集計に使うのは最初から最後まで通したプレイだけです）。
      </p>
      {busy && <div className="status-wait">処理中…</div>}
      {message && <div className="status-ok">{message}</div>}
      {(failed ?? runHistory.error) && (
        <div className="error-text">{failed ?? runHistory.error}</div>
      )}
    </div>
  );
}
