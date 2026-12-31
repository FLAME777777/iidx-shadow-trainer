import { useEffect, useState, useSyncExternalStore } from 'react';
import { megabytes } from '../engine/arena/songParts';
import { MAX_ARENA_BYTES } from '../engine/bms/songStore';
import type { StoredSong } from '../engine/bms/songStore';
import { keepsArenaSongs, linkLimitGb, removeSongs, setKeepsArenaSongs, setLinkLimitGb, storedSongs } from '../storedSongs';
import { storageRoom } from '../platform/database';
import { InlineNumberInput } from './InlineNumberInput';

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

/** これより少なければ知らせる。ブラウザは実際の空きを隠し、多いときは約10GBとだけ返すので、普段は出さない */
const LOW = 2 * 1024 ** 3;

/** アプリの中に置いてある曲（SHARE-002・LINK-003） */
export function StoredSongList() {
  const songs = useSyncExternalStore(storedSongs.subscribe, storedSongs.get);
  const [keeps, setKeeps] = useState(keepsArenaSongs);
  const [limit, setLimit] = useState(linkLimitGb);
  const [room, setRoom] = useState<number | null>(null);
  useEffect(() => void storageRoom().then(setRoom), [songs]);
  const toggle = (on: boolean) => {
    setKeepsArenaSongs(on);
    setKeeps(on);
  };
  return (
    <details>
      <summary>アプリの中に置いた曲（{songs.length}曲）</summary>
      <label className="panel-sub"><input type="checkbox" checked={keeps} onChange={(e) => toggle(e.target.checked)} /> アリーナで受け取った曲を、対戦のあとも残す（初めは残しません。リプレイの音と再戦用。{MAX_ARENA_BYTES / 1024 ** 3}GB を超えたら、使っていない曲から消します）</label>
      <div className="panel-sub">
        リンクから読み込む曲の上限 <InlineNumberInput value={limit} min={1} max={2000} unit="GB" onChange={(gb) => { setLinkLimitGb(gb); setLimit(gb); }} />（勝手には消しません。超えたら、次の取得の前に知らせます）{room !== null && room < LOW && <span className="error-text">　この端末の残りが少なくなっています（約{megabytes(room)}）</span>}
      </div>
      <Group title="リンクや書庫から読み込んだ曲" songs={songs.filter((s) => s.origin === 'link')} />
      <Group title="アリーナで受け取った曲" songs={songs.filter((s) => s.origin === 'arena')} />
    </details>
  );
}
