import { useMemo, useState, useSyncExternalStore } from 'react';
import { addBmsFiles, bmsSongs } from '../bmsSongs';
import { HASH_PREFIX } from '../engine/arena/protocol';
import type { BmsSong } from '../engine/bms/bmsFile';
import { FolderPick } from './SongFolderList';

const SHOWN = 50;

/** 手元の BMS から譜面を1つ選ぶ */
export function BmsPicker({ shared, onPick }: { shared: readonly string[]; onPick: (song: BmsSong) => void }) {
  const songs = useSyncExternalStore(bmsSongs.subscribe, bmsSongs.get);
  const [query, setQuery] = useState('');
  const [sharedOnly, setSharedOnly] = useState(false);
  const common = useMemo(() => new Set(shared), [shared]);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const isShared = (s: BmsSong) => common.has(s.md5.slice(0, HASH_PREFIX));
  const found = [...songs.values()]
    .filter((s) => (!sharedOnly || isShared(s)) && words.every((w) => `${s.title} ${s.artist}`.toLowerCase().includes(w)))
    .sort((a, b) => a.title.localeCompare(b.title, 'ja'));
  return (
    <div>
      <div className="bms-tools">
        <span>BMS から選ぶ</span>
        <FolderPick label="フォルダを読み込む" onPick={(files) => void addBmsFiles(files)} />
        {songs.size > 0 && <input type="search" value={query} placeholder="曲名・アーティスト" aria-label="曲名・アーティストで絞り込み" onChange={(e) => setQuery(e.target.value)} />}
        {common.size > 0 && <label className="panel-sub"><input type="checkbox" checked={sharedOnly} onChange={(e) => setSharedOnly(e.target.checked)} /> 全員が持っている譜面だけ</label>}
      </div>
      {songs.size > 0 && <p className="hint-text">選ぶと、この曲を持っていない参加者にだけ、譜面とその譜面が鳴らす音を渡します（画像・動画・ほかの難易度は渡しません）。この対戦のためのもので、相手の選曲の一覧には入りません。</p>}
      {songs.size > 0 && (
        <div className="arena-songs">
          {found.slice(0, SHOWN).map((s) => (
            <button key={s.md5} className="bms-row" onClick={() => onPick(s)}>
              <span className="bms-level">{s.level || '-'}</span>
              <span>{s.title}</span>
              <span className="panel-sub">{s.artist}{isShared(s) && ' ／ 全員が所持'}</span>
            </button>
          ))}
          {found.length > SHOWN && <p className="panel-sub">ほか {found.length - SHOWN} 譜面。絞り込むと表示されます。</p>}
        </div>
      )}
    </div>
  );
}
