import { useState } from 'react';
import { STORAGE_NAMESPACE, storageKey } from '../engine/identity';
import { libraryChanged } from '../engine/bms/library';
import type { RunHistory } from '../useRunHistory';
import { storage } from '../platform/storage';
import { askToKeepRecords, saveFile } from '../platform/files';
import { FilePick } from './FilePick';

const LAST_KEY = storageKey('last-backup');
/** これだけ増えたら、書き出しを勧める */
const REMIND_AFTER = 100;

interface LastBackup {
  at: string;
  count: number;
}
function loadLast(): LastBackup | null {
  try {
    const raw = JSON.parse(storage.getItem(LAST_KEY) ?? 'null') as LastBackup | null;
    return raw && typeof raw.count === 'number' && !Number.isNaN(Date.parse(raw.at)) ? raw : null;
  } catch {
    return null;
  }
}

export function BackupPanel({ runHistory }: { runHistory: RunHistory }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const [replace, setReplace] = useState<(() => Promise<void>) | null>(null);
  const [last, setLast] = useState(loadLast);
  const added = runHistory.storedCount - (last?.count ?? 0);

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
      saveFile(await runHistory.exportAll(), `${STORAGE_NAMESPACE}-backup-${new Date().toISOString().slice(0, 10)}.jsonl`);
      const done = { at: new Date().toISOString(), count: runHistory.storedCount };
      storage.setItem(LAST_KEY, JSON.stringify(done));
      setLast(done);
      await askToKeepRecords();
      return `設定と、${runHistory.storedCount} 件の記録を書き出しました。`;
    });

  const handleImport = (file: File) =>
    void run(async () => {
      const r = await runHistory.importAll(await file.text());
      libraryChanged();
      setReplace(() => r.replaceSettings);
      return `${r.added} 件を追加しました（保存済み ${r.skipped} 件、読めなかった記録 ${r.rejected} 件）。`;
    });

  /** 画面が持っている前の設定で上書きされないよう、すぐに開き直す */
  const handleReplace = () =>
    void run(async () => {
      await replace!();
      await storage.settled?.();
      location.reload();
      return '開き直しています…';
    });

  return (
    <div className="panel">
      <div className="panel-header">
        <h2 className="panel-title">記録と設定のバックアップ</h2>
        <div className="inline-row">
          <button
            className="btn btn-sm"
            disabled={busy}
            onClick={() => void handleExport()}
          >
            ファイルに書き出す
          </button>
          <FilePick focusable label="ファイルから読み込む" accept=".jsonl" disabled={busy} onPick={([file]) => handleImport(file)} />
        </div>
      </div>
      <p className="panel-sub">
        譜面・打鍵の記録を {runHistory.storedCount}{' '}
        件保存しています。書き出すファイルには、設定・緑数字・割り当て・保存した譜面・お気に入り・カバー画像・持ち込みの音・取り込んだ成績も入ります。別の端末やPC版へ移すときも、このファイルを使います（途中で止めたプレイや区間ループも含みます。得意・不得意の集計に使うのは最初から最後まで通したプレイだけです）。
      </p>
      <p className={added >= REMIND_AFTER ? 'status-wait' : 'panel-sub'}>
        {last ? `最後に書き出した日: ${new Date(last.at).toLocaleDateString('ja-JP')}（その後 ${Math.max(0, added)} 件増えました）` : 'まだ書き出していません。'}
        {added >= REMIND_AFTER && ' 記録はこの端末の中にしかないので、書き出しておくことをおすすめします。'}
      </p>
      {busy && <div className="status-wait">処理中…</div>}
      {message && <div className="status-ok">{message}</div>}
      {replace && !busy && (
        <div className="inline-row">
          <span>設定・割り当て・カバー画像・音も、ファイルのものに置き換えますか？ 今の設定は残りません。</span>
          <button className="btn btn-sm btn-primary" onClick={handleReplace}>置き換えて開き直す</button>
          <button className="btn btn-sm" onClick={() => setReplace(null)}>今の設定のままにする</button>
        </div>
      )}
      {(failed ?? runHistory.error) && (
        <div className="error-text">{failed ?? runHistory.error}</div>
      )}
    </div>
  );
}
