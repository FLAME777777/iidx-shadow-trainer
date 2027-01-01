import { useEffect, useState, useSyncExternalStore } from 'react';
import { songFolders } from '../platform/files';
import type { SongFolders } from '../platform/files';
import { movies } from '../platform/movies';
import { FilePick } from './FilePick';

/** 曲フォルダを足すボタン。覚えておける端末では、選んだフォルダを次からも使う */
export function FolderPick({ label, look, onPick }: { label: string; look?: string; onPick: (files: File[]) => void }) {
  const folders = songFolders();
  if (!folders) return <FilePick label={label} look={look} folder onPick={onPick} />;
  return <button className={`btn ${look ?? 'btn-sm'}`} onClick={() => void folders.add()}>BMS フォルダを足す</button>;
}

/** 覚えている曲フォルダ。覚えられない端末では出さない */
export function SongFolderList() {
  const folders = songFolders();
  return folders && <List folders={folders} />;
}

/** 旧い映像の変換の進み具合（MED-005） */
function Converted() {
  const [now, setNow] = useState<{ left: number; bytes: number } | null>(null);
  useEffect(() => {
    const look = () => void movies()?.state().then(setNow, () => undefined);
    look();
    const timer = window.setInterval(look, 2000);
    return () => window.clearInterval(timer);
  }, []);
  if (!now || (now.left === 0 && now.bytes === 0)) return null;
  return <p className="hint-text">再生できない映像（mpg・wmv・avi）の変換: {now.left > 0 ? `残り ${now.left} 本` : '済み'}・使っている大きさ {(now.bytes / 1024 ** 3).toFixed(1)}GB</p>;
}

function List({ folders }: { folders: SongFolders }) {
  const list = useSyncExternalStore(folders.subscribe, folders.list);
  if (list.length === 0) return <p className="hint-text">足したフォルダは、次に開いたときも自動で読みます。元のファイルは変更しません。</p>;
  return (
    <div>
      {list.map(({ id, path, state, charts, broken }) => (
        <div key={id} className="inline-row">
          <span>{path}</span>
          <span className={state === 'missing' ? 'error-text' : 'panel-sub'} role="status">
            {state === 'missing' ? '見つかりません（つなぎ直して「読み直す」を押すと戻ります）' : state === 'reading' ? '読み込み中…' : `${charts} 譜面${broken > 0 ? `／読めなかった譜面 ${broken}` : ''}`}
          </span>
          <button className="btn btn-sm" onClick={() => void folders.remove(id)}>登録を外す</button>
        </div>
      ))}
      <button className="btn btn-sm" onClick={() => void folders.reload()}>読み直す</button>
      <Converted />
    </div>
  );
}
