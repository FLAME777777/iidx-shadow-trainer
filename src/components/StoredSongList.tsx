import { useState, useSyncExternalStore } from 'react';
import { megabytes } from '../engine/arena/songParts';
import { MAX_ARENA_BYTES } from '../engine/bms/songStore';
import type { StoredSong } from '../engine/bms/songStore';
import { keepsArenaSongs, removeSongs, setKeepsArenaSongs, storedSongs } from '../storedSongs';

function Group({ title, songs }: { title: string; songs: readonly StoredSong[] }) {
  if (songs.length === 0) return null;
  return (
    <div>
      <div className="bms-tools">
        <span>{title}（{songs.length}曲・{megabytes(songs.reduce((n, s) => n + s.bytes, 0))}）</span>
        <button className="btn btn-sm" onClick={() => window.confirm(`${title}を、${songs.length}曲すべて消しますか？（成績とリプレイは残ります）`) && void removeSongs(songs.map((s) => s.id))}>すべて消す</button>
      </div>
      <ul className="weak-retry">
        {[...songs].sort((a, b) => b.usedAt - a.usedAt).map((s) => (
          <li key={s.id}>
            {s.charts[0].title}{s.charts.length > 1 && ` ほか ${s.charts.length - 1} 譜面`} <span className="panel-sub">{megabytes(s.bytes)}</span>{' '}
            <button className="btn btn-sm" aria-label={`${s.charts[0].title} を消す`} onClick={() => void removeSongs([s.id])}>消す</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** アプリの中に置いてある曲（SHARE-002・LINK-003） */
export function StoredSongList() {
  const songs = useSyncExternalStore(storedSongs.subscribe, storedSongs.get);
  const [keeps, setKeeps] = useState(keepsArenaSongs);
  const toggle = (on: boolean) => {
    setKeepsArenaSongs(on);
    setKeeps(on);
  };
  return (
    <details>
      <summary>アプリの中に置いた曲（{songs.length}曲）</summary>
      <label className="panel-sub"><input type="checkbox" checked={keeps} onChange={(e) => toggle(e.target.checked)} /> アリーナで受け取った曲を、対戦のあとも残す（リプレイと再戦用。{MAX_ARENA_BYTES / 1024 ** 3}GB を超えたら、使っていない曲から消します）</label>
      <Group title="リンクや書庫から読み込んだ曲" songs={songs.filter((s) => s.origin === 'link')} />
      <Group title="アリーナで受け取った曲" songs={songs.filter((s) => s.origin === 'arena')} />
    </details>
  );
}
