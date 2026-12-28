import { libraryChanged, requestLibrary } from '../engine/bms/library';
import { clearPlays } from '../engine/bms/playStore';
import { useLibraryStatus } from '../useBmsLibrary';

/** beatoraja・LR2 のプレイ記録を取り込む。ファイルは端末の中だけで読む */
export function BmsPlayImport({ playCount }: { playCount?: number }) {
  const status = useLibraryStatus();
  return (
    <details className="bms-tables">
      <summary>プレイ記録の取り込み{playCount !== undefined && `（${playCount}）`}</summary>
      <p className="panel-sub">
        beatoraja は player フォルダの scoredatalog.db・scorelog.db・score.db と、songdata.db を選びます。LR2 は LR2files/Database/Score の .db を選びます。
        まとめて選べます。ファイルは端末の外に送りません。何度取り込んでも、同じ記録は増えません。
      </p>
      <div className="bms-tools">
        <label className="btn btn-sm btn-primary">
          記録ファイルを選ぶ
          <input
            type="file"
            accept=".db"
            multiple
            hidden
            onChange={(e) => {
              requestLibrary('import', [...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
        </label>
        {(playCount ?? 0) > 0 && (
          <button
            className="btn btn-sm btn-danger"
            onClick={() => {
              if (window.confirm('取り込んだ BMS のプレイ記録をすべて消しますか？（元のファイルは変わりません）')) void clearPlays().then(libraryChanged);
            }}
          >
            取り込んだ記録を消す
          </button>
        )}
      </div>
      {status.progress && <div className="panel-sub" role="status">処理中… {status.progress.done} / {status.progress.total}</div>}
      {status.message && <div className="panel-sub" role="status">{status.message}</div>}
      {status.warnings.map((w) => <div key={w} className="panel-sub">{w}</div>)}
      {status.error && <div className="error-text" role="alert">{status.error}</div>}
    </details>
  );
}
