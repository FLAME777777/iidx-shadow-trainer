import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { addBmsFiles, bmsSongs } from '../bmsSongs';
import { HASH_PREFIX } from '../engine/arena/protocol';
import type { BmsSong } from '../engine/bms/bmsFile';
import type { TableEntry } from '../engine/bms/difficultyTable';
import { fetchEntry, fetchMark, keyOf, ownedEntry, percentOf, tableFetches } from '../tableSongs';
import { useBmsTables } from './BmsTablePanel';
import { FolderPick } from './SongFolderList';
import { TableSongFetch } from './TableSongFetch';

const SHOWN = 50;

interface Row {
  key: string;
  level: string;
  title: string;
  artist: string;
  song?: BmsSong;
  entry?: TableEntry;
}

interface Props {
  shared: readonly string[];
  /** 選ぶと、ほかの参加者へ曲を渡す */
  share?: boolean;
  /** 選ぶ場面の印。取得している間に変わったら、終わっても選んだことにしない */
  turn?: string;
  onPick: (song: BmsSong) => void;
  /** 選んだ曲を取得している間の知らせ。title が null なら終わり */
  onFetching?: (title: string | null, percent: number) => void;
}

/** 手元の BMS か、難易度表から、譜面を1つ選ぶ。持っていない譜面は、表のリンクから取得してから選ぶ */
export function BmsPicker({ shared, share = false, turn = '', onPick, onFetching }: Props) {
  const songs = useSyncExternalStore(bmsSongs.subscribe, bmsSongs.get);
  const fetches = useSyncExternalStore(tableFetches.subscribe, tableFetches.get);
  const { tables } = useBmsTables();
  const [source, setSource] = useState('');
  const [level, setLevel] = useState('');
  const [query, setQuery] = useState('');
  const [sharedOnly, setSharedOnly] = useState(false);
  const [wanted, setWanted] = useState<TableEntry | null>(null);
  const latest = useRef({ turn, onPick, onFetching, wanted: null as TableEntry | null });
  useEffect(() => {
    Object.assign(latest.current, { turn, onPick, onFetching });
  });
  useEffect(() => {
    const now = latest.current;
    return () => {
      if (now.wanted) now.onFetching?.(null, 0);
      now.wanted = null;
    };
  }, []);

  const fetching = wanted && fetches.get(keyOf(wanted));
  const percent = (fetching && percentOf(fetching)) ?? 0;
  const running = fetching && fetching.state !== 'failed';
  const title = running ? wanted.title : null;
  useEffect(() => {
    if (title === null) return;
    // 送りすぎないよう、少し待ってまとめる
    const id = setTimeout(() => latest.current.onFetching?.(title, percent), 300);
    return () => clearTimeout(id);
  }, [title, percent]);

  const pick = async (entry: TableEntry) => {
    const now = latest.current;
    const at = now.turn;
    now.wanted = entry;
    setWanted(entry);
    try {
      const song = await fetchEntry(entry);
      if (now.wanted === entry && now.turn === at) now.onPick(song);
      if (now.wanted === entry) setWanted(null);
    } catch {
      // 理由は、取得の欄に出ている
    } finally {
      if (now.wanted === entry) {
        now.wanted = null;
        now.onFetching?.(null, 0);
      }
    }
  };

  const table = tables.find((t) => t.source === source);
  const common = useMemo(() => new Set(shared), [shared]);
  const isShared = (md5: string) => md5 !== '' && common.has(md5.slice(0, HASH_PREFIX));
  const all = useMemo((): Row[] => {
    if (!table) return [...songs.values()].map((song) => ({ key: song.md5, level: song.level, title: song.title, artist: song.artist, song })).sort((a, b) => a.title.localeCompare(b.title, 'ja'));
    const rank = new Map(table.levels.map((l, i) => [l, i]));
    return table.entries
      .filter((e) => level === '' || e.level === level)
      .map((entry, i) => ({ key: `${keyOf(entry)}-${i}`, level: `${table.symbol}${entry.level}`, title: entry.title, artist: entry.artist, song: ownedEntry(entry, songs), entry }))
      .sort((a, b) => rank.get(a.entry.level)! - rank.get(b.entry.level)! || a.title.localeCompare(b.title, 'ja'));
  }, [songs, table, level]);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = all.filter((r) => (!sharedOnly || isShared(r.song?.md5 ?? r.entry?.md5 ?? '')) && words.every((w) => `${r.title} ${r.artist}`.toLowerCase().includes(w)));
  return (
    <div>
      <div className="bms-tools">
        <span>BMS から選ぶ</span>
        <select value={source} aria-label="選ぶ一覧" onChange={(e) => { setSource(e.target.value); setLevel(''); }}>
          <option value="">手元の譜面（{songs.size}）</option>
          {tables.map((t) => <option key={t.source} value={t.source}>{t.name}（{t.entries.length}）</option>)}
        </select>
        {table && (
          <select value={level} aria-label="難易度" onChange={(e) => setLevel(e.target.value)}>
            <option value="">すべての難易度</option>
            {table.levels.map((l) => <option key={l} value={l}>{table.symbol}{l}</option>)}
          </select>
        )}
        <FolderPick label="フォルダを読み込む" onPick={(files) => void addBmsFiles(files)} />
        {all.length > 0 && <input type="search" value={query} placeholder="曲名・アーティスト" aria-label="曲名・アーティストで絞り込み" onChange={(e) => setQuery(e.target.value)} />}
        {common.size > 0 && <label className="panel-sub"><input type="checkbox" checked={sharedOnly} onChange={(e) => setSharedOnly(e.target.checked)} /> 全員が持っている譜面だけ</label>}
      </div>
      {share && all.length > 0 && <p className="hint-text">選ぶと、この曲を持っていない参加者にだけ、譜面とその譜面が鳴らす音を渡します（画像・動画・ほかの難易度は渡しません）。この対戦のためのもので、相手の選曲の一覧には入りません。</p>}
      {table && <p className="hint-text">持っていない譜面も選べます。選ぶと、難易度表のリンクから取得してから決まります。</p>}
      {wanted && fetching && <TableSongFetch entry={wanted} onStart={() => void pick(wanted)} />}
      {all.length > 0 && (
        <div className="arena-songs">
          {found.slice(0, SHOWN).map((r) => (
            <button key={r.key} className={`bms-row ${r.song ? '' : 'missing'}`} onClick={() => (r.song ? onPick(r.song) : void pick(r.entry!))}>
              <span className="bms-level">{r.level || '-'}</span>
              <span>{r.title}</span>
              <span className="panel-sub">{r.artist}{isShared(r.song?.md5 ?? '') && ' ／ 全員が所持'}{!r.song && r.entry && ` ／ ${fetchMark(fetches.get(keyOf(r.entry))) || (r.entry.url || r.entry.urlDiff ? '未取得' : '入手先なし')}`}</span>
            </button>
          ))}
          {found.length > SHOWN && <p className="panel-sub">ほか {found.length - SHOWN} 譜面。絞り込むと表示されます。</p>}
        </div>
      )}
    </div>
  );
}
