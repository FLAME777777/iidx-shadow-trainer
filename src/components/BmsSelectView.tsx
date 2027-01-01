import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { addBmsFiles, bmsScan, bmsSongs } from '../bmsSongs';
import { bmsToChart, readBmsChart } from '../engine/bms/bmsChart';
import { analyzeBmsSong, isBmsFileName } from '../engine/bms/bmsFile';
import type { BmsDetail, BmsSong } from '../engine/bms/bmsFile';
import type { DifficultyTable, TableEntry } from '../engine/bms/difficultyTable';
import { BMS_OPTION_LABELS } from '../engine/bms/bmsPlay';
import type { ChartHistory } from '../engine/bms/bmsPlay';
import { requestLibrary } from '../engine/bms/library';
import { FOLDERS, NO_RECORD, SORTS, distribution, inFolder, recordOfHistory, recordsOfRuns, sortItems } from '../engine/bms/selectList';
import type { FolderId, SortId } from '../engine/bms/selectList';
import { storageKey } from '../engine/identity';
import type { RunRecord } from '../engine/runTypes';
import type { BmsChartData } from '../engine/bms/bmsChart';
import type { ChartData, ChartSource } from '../engine/types';
import { useBmsLibrary } from '../useBmsLibrary';
import { BmsPlayImport } from './BmsPlayImport';
import { BmsRadar } from './BmsRadar';
import { BmsTablePanel, useBmsTables } from './BmsTablePanel';
import { LAMP_COLORS, LampBar } from './LampBar';
import { SongPractice } from './SongPractice';
import { TraitTagList } from './ChartTraits';
import { storage } from '../platform/storage';
import { FolderPick, SongFolderList } from './SongFolderList';
import { SongLinkPanel } from './SongLinkPanel';
import { TableSongFetch } from './TableSongFetch';
import { fetchEntry, fetchMark, keyOf, ownedEntry, tableFetches } from '../tableSongs';
import { StoredSongList } from './StoredSongList';

const MAX_ROWS = 300;
const FOLDER_GROUPS = [...new Set(FOLDERS.map((f) => f.group))];
const FAVORITES_KEY = storageKey('bms-favorites');

function loadFavorites(): ReadonlySet<string> {
  try {
    const raw: unknown = JSON.parse(storage.getItem(FAVORITES_KEY) ?? '[]');
    return new Set(Array.isArray(raw) ? raw.filter((v) => typeof v === 'string') : []);
  } catch {
    return new Set();
  }
}
function saveFavorites(keys: ReadonlySet<string>): void {
  try {
    storage.setItem(FAVORITES_KEY, JSON.stringify([...keys]));
  } catch {
    // 保存できなくても、開いている間は使える
  }
}

interface Row {
  key: string;
  level: string;
  title: string;
  artist: string;
  song?: BmsSong;
  entry?: TableEntry;
}

function tableRows(table: DifficultyTable, level: string, owned: ReadonlyMap<string, BmsSong>): Row[] {
  const rank = new Map(table.levels.map((l, i) => [l, i]));
  return table.entries
    .map((entry, i) => ({
      key: `${entry.md5 || entry.sha256}-${i}`,
      level: `${table.symbol}${entry.level}`,
      title: entry.title,
      artist: entry.artist,
      song: ownedEntry(entry, owned),
      entry,
    }))
    .filter((r) => level === '' || r.entry.level === level)
    .sort((a, b) => rank.get(a.entry.level)! - rank.get(b.entry.level)! || a.title.localeCompare(b.title, 'ja'));
}

type Detail = { md5: string; result?: BmsDetail; error?: string };

function MissingPanel({ entry, history, onFetch }: { entry: TableEntry; history?: ChartHistory; onFetch: () => void }) {
  return (
    <div className="bms-detail">
      <strong>{entry.title}</strong>
      <span className="panel-sub">{entry.artist}</span>
      {history && <PlayRecord history={history} />}
      <span className="panel-sub">{entry.url || entry.urlDiff ? 'この譜面は手元にありません。難易度表のリンクから取得して、そのまま遊べます。' : 'この譜面は手元になく、表に入手先も書かれていません。同じ曲がほかの表にあれば、そのリンクから探します。'}</span>
      {entry.url && <a href={entry.url} target="_blank" rel="noreferrer noopener">曲の配布ページ</a>}
      {entry.urlDiff && <a href={entry.urlDiff} target="_blank" rel="noreferrer noopener">差分の配布ページ</a>}
      <TableSongFetch key={keyOf(entry)} entry={entry} label="取得して練習する" onStart={onFetch} />
    </div>
  );
}

function PlayRecord({ history }: { history: ChartHistory }) {
  const { best } = history;
  return (
    <dl className="bms-record">
      <dt>ランプ</dt>
      <dd>{best.lamp}{best.achievedAt !== null && `（${new Date(best.achievedAt).toLocaleDateString('ja-JP')}）`}</dd>
      <dt>最小BP</dt>
      <dd>{history.bestBp ?? '-'}</dd>
      <dt>EXスコア</dt>
      <dd>{history.bestExScore ?? '-'}</dd>
      <dt>MAXコンボ</dt>
      <dd>{history.maxCombo ?? '-'}</dd>
      <dt>プレイ回数</dt>
      <dd>{history.playCount}{history.lastPlayedAt !== null && `（最後 ${new Date(history.lastPlayedAt).toLocaleDateString('ja-JP')}）`}</dd>
      <dt>オプション</dt>
      <dd>{history.lastOption ? BMS_OPTION_LABELS[history.lastOption] : '-'}</dd>
    </dl>
  );
}

/** このアプリでのプレイ */
function OwnRuns({ runs, onOpenRun }: { runs: readonly RunRecord[]; onOpenRun: (record: RunRecord) => void }) {
  return (
    <div>
      <h4 className="analysis-sub">このアプリでの記録（{runs.length} 回）</h4>
      <ul className="weak-retry">
        {runs.slice(0, 5).map((r) => (
          <li key={r.id}>
            {new Date(r.startedAt).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} {r.entry.clearLamp} EX {r.digest.exScore} BP {r.digest.counts.BAD + r.digest.counts.POOR}{' '}
            <button className="btn btn-sm" onClick={() => onOpenRun(r)}>リザルト</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface BmsDetailProps extends BmsSelectViewProps {
  song: BmsSong;
  history?: ChartHistory;
}

function BmsDetailPanel({ song, history, runs, onPlay, onOpenRun }: BmsDetailProps) {
  const [playError, setPlayError] = useState<string | null>(null);
  const [practiceData, setPracticeData] = useState<BmsChartData | null>(null);
  const source = useMemo((): ChartSource => ({ kind: 'bms', md5: song.md5, title: song.title, artist: song.artist, level: song.level }), [song]);
  const withData = async (then: (data: BmsChartData) => void) => {
    try {
      const { data } = readBmsChart(new Uint8Array(await song.file.arrayBuffer()));
      then(data);
    } catch (e) {
      setPlayError(e instanceof Error ? e.message : String(e));
    }
  };
  const [detail, setDetail] = useState<Detail | null>(null);
  useEffect(() => {
    let alive = true;
    analyzeBmsSong(song)
      .then((result) => alive && setDetail({ md5: song.md5, result }))
      .catch((e: unknown) => alive && setDetail({ md5: song.md5, error: e instanceof Error ? e.message : String(e) }));
    return () => {
      alive = false;
    };
  }, [song]);
  const shown = detail?.md5 === song.md5 ? detail : null;
  return (
    <div className="bms-detail">
      <strong>{song.title}</strong>
      <span className="panel-sub">{song.artist}</span>
      {history && <PlayRecord history={history} />}
      {!shown && <span className="panel-sub">計算中…</span>}
      {shown?.error && <div className="error-text">この譜面は読めません: {shown.error}</div>}
      {shown?.result && (
        <>
          <button className="btn btn-primary" onClick={() => void withData((data) => onPlay(bmsToChart(data, source)))}>この譜面を練習する</button>
          {practiceData ? <SongPractice data={practiceData} source={source} onPlay={onPlay} /> : <button className="btn" onClick={() => void withData(setPracticeData)}>難所を調べて、専用の練習譜面を作る</button>}
          {playError && <div className="error-text" role="alert">{playError}</div>}
          <BmsRadar radar={shown.result.radar} />
          <div>
            <TraitTagList traits={shown.result.traits} />
          </div>
          <span className="panel-sub">
            {shown.result.noteCount} ノーツ。値は譜面から計算した本アプリ独自の目安で、上限はありません
          </span>
          {runs.length > 0 && <OwnRuns runs={runs} onOpenRun={onOpenRun} />}
          {shown.result.warnings.map((w) => (
            <span key={w} className="panel-sub">{w}</span>
          ))}
        </>
      )}
    </div>
  );
}

interface BmsSelectViewProps {
  onPlay: (chart: ChartData) => void;
  /** このアプリで通しで遊んだ BMS */
  runs: readonly RunRecord[];
  onOpenRun: (record: RunRecord) => void;
}

/** BMS の選曲画面。譜面は端末の中だけで読み、どこにも送らない */
export function BmsSelectView({ onPlay, runs, onOpenRun }: BmsSelectViewProps) {
  const owned = useSyncExternalStore(bmsSongs.subscribe, bmsSongs.get);
  const songs = useMemo(() => [...owned.values()], [owned]);
  const progress = useSyncExternalStore(bmsScan.subscribe, bmsScan.get);
  const [query, setQuery] = useState('');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [source, setSource] = useState('');
  const [level, setLevel] = useState('');
  const [ownedOnly, setOwnedOnly] = useState(false);
  const [folder, setFolder] = useState<FolderId>('all');
  const [sort, setSort] = useState<SortId>('default');
  const [share, setShare] = useState<'lamp' | 'dj'>('lamp');
  const [from, setFrom] = useState<'import' | 'app'>('import');
  const [favorites, setFavorites] = useState(loadFavorites);
  const bmsTables = useBmsTables();
  const library = useBmsLibrary();
  const historyOf = (md5: string, sha256: string) =>
    library?.histories.get(library.keyOf({ md5: md5 || null, sha256: sha256 || null }));
  const table = bmsTables.tables.find((t) => t.source === source);

  const fetches = useSyncExternalStore(tableFetches.subscribe, tableFetches.get);
  /** 取得を頼んだ譜面。別の譜面を選び直したら、終わっても勝手に始めない */
  const wantedRef = useRef<string | null>(null);
  useEffect(() => () => void (wantedRef.current = null), []);
  const fetchAndPlay = async (row: Row, entry: TableEntry) => {
    wantedRef.current = row.key;
    try {
      const song = await fetchEntry(entry);
      if (wantedRef.current !== row.key) return;
      wantedRef.current = null;
      const { data } = readBmsChart(new Uint8Array(await song.file.arrayBuffer()));
      onPlay(bmsToChart(data, { kind: 'bms', md5: song.md5, title: song.title, artist: song.artist, level: song.level }));
    } catch {
      // 理由は、取得の欄に出ている
    }
  };

  const listRef = useRef<HTMLDivElement | null>(null);
  const appRecords = useMemo(() => recordsOfRuns(runs), [runs]);
  const toggleFavorite = (key: string) => {
    const next = new Set(favorites);
    if (!next.delete(key)) next.add(key);
    setFavorites(next);
    saveFavorites(next);
  };

  /** 検索と難易度で絞った一覧。フォルダの中身と内訳は、ここから作る */
  const listed = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const all: Row[] = table
      ? tableRows(table, level, owned)
      : songs
          .map((song) => ({ key: song.md5, level: song.level, title: song.title, artist: song.artist, song }))
          .sort((a, b) => a.title.localeCompare(b.title, 'ja'));
    return all
      .filter((r) => (!ownedOnly || r.song) && words.every((w) => `${r.title} ${r.artist}`.toLowerCase().includes(w)))
      .map((r) => {
        const md5 = r.song?.md5 ?? r.entry?.md5 ?? '';
        const sha256 = r.entry?.sha256 ?? '';
        const history = from === 'import' ? library?.histories.get(library.keyOf({ md5: md5 || null, sha256: sha256 || null })) : undefined;
        const record = (history ? recordOfHistory(history) : from === 'app' ? appRecords.get(md5) : undefined) ?? NO_RECORD;
        return { ...r, md5, record, favorite: favorites.has(md5 || sha256), radar: library?.analyses.get(md5)?.radar ?? null };
      });
  }, [songs, owned, query, table, level, ownedOnly, library, appRecords, from, favorites]);
  const rows = useMemo(() => sortItems(inFolder(listed, folder, Date.now()), sort), [listed, folder, sort]);
  const playable = rows.filter((r) => r.song);
  const pickRandom = () => {
    const next = playable[Math.floor(Math.random() * playable.length)];
    setSelectedKey(next.key);
    listRef.current?.querySelector(`[data-key="${next.key}"]`)?.scrollIntoView({ block: 'center' });
  };
  const selected = rows.find((r) => r.key === selectedKey);

  return (
    <div className="panel">
      <div className="panel-header">
        <span>BMS 選曲</span>
        <span className="panel-sub">選んだ譜面を、そのまま練習できます。難易度表の譜面は、持っていなくても取得して遊べます（音のファイルがあれば、曲とキー音が鳴ります）</span>
      </div>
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
        <input
          type="search"
          value={query}
          placeholder="曲名・アーティストで絞り込み"
          aria-label="曲名・アーティストで絞り込み"
          onChange={(e) => setQuery(e.target.value)}
        />
        {table && (
          <label className="panel-sub">
            <input type="checkbox" checked={ownedOnly} onChange={(e) => setOwnedOnly(e.target.checked)} /> 手元にある譜面だけ
          </label>
        )}
        {progress && <span className="panel-sub" role="status">{progress}</span>}
      </div>
      <SongFolderList />
      <details>
        <summary>リンクや、保存した書庫から曲を読み込む</summary>
        <SongLinkPanel />
      </details>
      <StoredSongList />
      <BmsTablePanel {...bmsTables} />
      <BmsPlayImport playCount={library?.plays.length ?? 0} />
      <div className="mode-pills" role="group" aria-label="並べる譜面">
        <button className={`pill ${table ? '' : 'active'}`} aria-pressed={!table} onClick={() => setSource('')}>
          手元の譜面（{songs.length}）
        </button>
        {bmsTables.tables.map((t) => (
          <button
            key={t.source}
            className={`pill ${t === table ? 'active' : ''}`}
            aria-pressed={t === table}
            onClick={() => {
              setSource(t.source);
              setLevel('');
            }}
          >
            {t.symbol} {t.name}
          </button>
        ))}
      </div>
      {table && (
        <div className="bms-levels" role="group" aria-label="難易度">
          {['', ...table.levels].map((l) => (
            <button key={l} className={`pill ${l === level ? 'active' : ''}`} aria-pressed={l === level} onClick={() => setLevel(l)}>
              {l === '' ? 'すべて' : `${table.symbol}${l}`}
            </button>
          ))}
        </div>
      )}
      <div className="bms-tools">
        <label className="panel-sub">
          フォルダ{' '}
          <select className="select-input" value={folder} onChange={(e) => setFolder(e.target.value)}>
            {FOLDER_GROUPS.map((group) => {
              const options = FOLDERS.filter((f) => f.group === group).map((f) => <option key={f.id} value={f.id}>{f.label}</option>);
              return group === '' ? options : <optgroup key={group} label={group}>{options}</optgroup>;
            })}
          </select>
        </label>
        <label className="panel-sub">
          並び{' '}
          <select className="select-input" value={sort} onChange={(e) => setSort(e.target.value as SortId)}>
            {Object.entries(SORTS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label className="panel-sub">
          成績{' '}
          <select className="select-input" value={from} onChange={(e) => setFrom(e.target.value as 'import' | 'app')}>
            <option value="import">BMSプレイヤーから取り込んだもの</option>
            <option value="app">このアプリで遊んだもの</option>
          </select>
        </label>
        <button className="btn btn-sm" disabled={playable.length === 0} title="今の一覧の、手元にある譜面から1つ選びます" onClick={pickRandom}>ランダムに選ぶ（{playable.length}）</button>
        <button className="btn btn-sm" onClick={() => setShare(share === 'lamp' ? 'dj' : 'lamp')}>内訳: {share === 'lamp' ? 'ランプ' : 'スコアランク'}</button>
      </div>
      <LampBar shares={distribution(listed, share)} active={folder} onPick={setFolder} />
      <div className="bms-body">
        <div className="bms-list" ref={listRef}>
          {rows.slice(0, MAX_ROWS).map((s) => (
            <button
              key={s.key}
              data-key={s.key}
              style={{ borderLeftColor: LAMP_COLORS[s.record.lamp] }}
              title={s.record.lamp}
              className={`bms-row ${selected?.key === s.key ? 'active' : ''} ${s.song ? '' : 'missing'}`}
              aria-pressed={selected?.key === s.key}
              onClick={() => {
                if (wantedRef.current !== s.key) wantedRef.current = null;
                setSelectedKey(s.key);
              }}
            >
              <span className="bms-level">{s.level || '-'}</span>
              <span>{s.favorite && '★ '}{s.title}</span>
              <span className="panel-sub">{s.artist}{!s.song && s.entry && (fetchMark(fetches.get(keyOf(s.entry))) ? ` ／ ${fetchMark(fetches.get(keyOf(s.entry)))}` : s.entry.url || s.entry.urlDiff ? ' ／ 未取得' : ' ／ 入手先なし')}</span>
            </button>
          ))}
          {!table && songs.length === 0 && <p className="panel-sub">フォルダを選ぶと、中の譜面がここに並びます。難易度表を足すと、持っていない曲も選んで取得できます。ファイルを端末の外に送るのは、アリーナであなたが曲を選んだときに、その曲を対戦相手へ渡すときだけです。</p>}
          {listed.length > 0 && rows.length === 0 && <p className="panel-sub">このフォルダに入る譜面はありません。</p>}
          {rows.length > MAX_ROWS && <p className="panel-sub">ほか {rows.length - MAX_ROWS} 譜面。絞り込むと表示されます。</p>}
        </div>
        {selected && (
          <button className="btn btn-sm" aria-pressed={selected.favorite} onClick={() => toggleFavorite(selected.md5 || selected.entry!.sha256)}>{selected.favorite ? '★ お気に入りから外す' : '☆ お気に入りに入れる'}</button>
        )}
        {selected?.song ? (
          <BmsDetailPanel key={selected.song.md5} song={selected.song} history={historyOf(selected.song.md5, '')} runs={runs.filter((r) => r.source?.md5 === selected.song!.md5)} onPlay={onPlay} onOpenRun={onOpenRun} />
        ) : (
          selected?.entry && <MissingPanel entry={selected.entry} history={historyOf(selected.entry.md5, selected.entry.sha256)} onFetch={() => void fetchAndPlay(selected, selected.entry!)} />
        )}
      </div>
    </div>
  );
}
