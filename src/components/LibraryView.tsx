import { useSyncExternalStore } from 'react';
import { addBmsFiles, bmsScan } from '../bmsSongs';
import { isBmsFileName } from '../engine/bms/bmsFile';
import { requestLibrary } from '../engine/bms/library';
import { useBmsLibrary } from '../useBmsLibrary';
import { BmsPlayImport } from './BmsPlayImport';
import { BmsTablePanel, useBmsTables } from './BmsTablePanel';
import { FolderPick, SongFolderList } from './SongFolderList';
import { SongLinkPanel } from './SongLinkPanel';
import { StoredSongList } from './StoredSongList';

/** 曲のフォルダ、難易度表、取得した曲の管理 */
export function LibraryView() {
  const progress = useSyncExternalStore(bmsScan.subscribe, bmsScan.get);
  const tables = useBmsTables();
  const library = useBmsLibrary();
  return (
    <div className="home-stack">
      <div className="panel">
        <div className="panel-header"><h2 className="panel-title">曲のフォルダ</h2></div>
        <div className="bms-tools">
          <FolderPick
            look="btn-primary"
            label="BMS フォルダを読み込む"
            onPick={(files) => {
              const charts = files.filter((f) => isBmsFileName(f.name));
              if (charts.length > 0) void requestLibrary('scan', charts);
              void addBmsFiles(files);
            }}
          />
          {progress && <span className="panel-sub" role="status">{progress}</span>}
        </div>
        <SongFolderList />
      </div>
      <div className="panel"><BmsTablePanel {...tables} /></div>
      <div className="panel"><SongLinkPanel /><StoredSongList /></div>
      <div className="panel"><BmsPlayImport playCount={library?.plays.length ?? 0} /></div>
    </div>
  );
}
