import { useEffect, useMemo, useRef, useState } from 'react';
import { analyzeBmsSong, isBmsFileName, readBmsSong } from '../engine/bms/bmsFile';
import type { BmsDetail, BmsSong } from '../engine/bms/bmsFile';
import type { DifficultyTable, TableEntry } from '../engine/bms/difficultyTable';
import { BMS_OPTION_LABELS } from '../engine/bms/bmsPlay';
import type { ChartHistory } from '../engine/bms/bmsPlay';
import { requestLibrary } from '../engine/bms/library';
import { useBmsLibrary } from '../useBmsLibrary';
import { BmsPlayImport } from './BmsPlayImport';
import { BmsRadar } from './BmsRadar';
import { BmsTablePanel, useBmsTables } from './BmsTablePanel';
import { TraitTagList } from './ChartTraits';

const MAX_ROWS = 300;
/** 画面を止めないよう、この数ごとに一覧を更新する */
const BATCH = 40;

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
      song: owned.get(entry.md5),
      entry,
    }))
    .filter((r) => level === '' || r.entry.level === level)
    .sort((a, b) => rank.get(a.entry.level)! - rank.get(b.entry.level)! || a.title.localeCompare(b.title, 'ja'));
}

type Detail = { md5: string; result?: BmsDetail; error?: string };

function MissingPanel({ entry, history }: { entry: TableEntry; history?: ChartHistory }) {
  return (
    <div className="bms-detail">
      <strong>{entry.title}</strong>
      <span className="panel-sub">{entry.artist}</span>
      {history && <PlayRecord history={history} />}
      <span className="panel-sub">この譜面は、読み込んだフォルダにありません。入手すると、レーダーを表示できます。</span>
      {entry.url && <a href={entry.url} target="_blank" rel="noreferrer noopener">曲の配布ページ</a>}
      {entry.urlDiff && <a href={entry.urlDiff} target="_blank" rel="noreferrer noopener">差分の配布ページ</a>}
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

function BmsDetailPanel({ song, history }: { song: BmsSong; history?: ChartHistory }) {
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
          <BmsRadar radar={shown.result.radar} />
          <div>
            <TraitTagList traits={shown.result.traits} />
          </div>
          <span className="panel-sub">
            {shown.result.noteCount} ノーツ。値は譜面から計算した本アプリ独自の目安で、上限はありません
          </span>
          {shown.result.warnings.map((w) => (
            <span key={w} className="panel-sub">{w}</span>
          ))}
        </>
      )}
    </div>
  );
}

/** BMS の選曲画面。譜面は端末の中だけで読み、どこにも送らない */
export function BmsSelectView() {
  const [songs, setSongs] = useState<BmsSong[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [source, setSource] = useState('');
  const [level, setLevel] = useState('');
  const [ownedOnly, setOwnedOnly] = useState(false);
  const bmsTables = useBmsTables();
  const library = useBmsLibrary();
  const historyOf = (md5: string, sha256: string) =>
    library?.histories.get(library.keyOf({ md5: md5 || null, sha256: sha256 || null }));
  const table = bmsTables.tables.find((t) => t.source === source);
  const runId = useRef(0);
  useEffect(() => () => void runId.current++, []);

  const addFiles = async (files: readonly File[]) => {
    const targets = files.filter((f) => isBmsFileName(f.name));
    const run = ++runId.current;
    if (targets.length > 0) requestLibrary('scan', targets);
    if (targets.length === 0) return setProgress('BMS ファイル（.bms / .bme / .bml）が見つかりませんでした');
    const found = new Map(songs.map((s) => [s.md5, s]));
    let failed = 0;
    for (let i = 0; i < targets.length; i += BATCH) {
      const rows = await Promise.all(targets.slice(i, i + BATCH).map((f) => readBmsSong(f).catch(() => null)));
      if (run !== runId.current) return;
      for (const row of rows) {
        if (row) found.set(row.md5, row);
        else failed++;
      }
      setSongs([...found.values()]);
      setProgress(`${Math.min(i + BATCH, targets.length)} / ${targets.length} 譜面を読み込み中…`);
      await new Promise((r) => setTimeout(r));
    }
    setProgress(failed > 0 ? `${failed} 譜面は読めませんでした` : null);
  };

  const rows = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const owned = new Map(songs.map((s) => [s.md5, s]));
    const all: Row[] = table
      ? tableRows(table, level, owned)
      : songs
          .map((song) => ({ key: song.md5, level: song.level, title: song.title, artist: song.artist, song }))
          .sort((a, b) => a.title.localeCompare(b.title, 'ja'));
    return all.filter(
      (r) => (!ownedOnly || r.song) && words.every((w) => `${r.title} ${r.artist}`.toLowerCase().includes(w))
    );
  }, [songs, query, table, level, ownedOnly]);
  const selected = rows.find((r) => r.key === selectedKey);

  return (
    <div className="panel">
      <div className="panel-header">
        <span>BMS 選曲</span>
        <span className="panel-sub">譜面ごとのノーツレーダーを表示します（再生は準備中）</span>
      </div>
      <div className="bms-tools">
        <label className="btn btn-primary">
          BMS フォルダを読み込む
          <input
            type="file"
            hidden
            ref={(el) => el?.setAttribute('webkitdirectory', '')}
            onChange={(e) => {
              void addFiles([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
        </label>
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
      <div className="bms-body">
        <div className="bms-list">
          {rows.slice(0, MAX_ROWS).map((s) => (
            <button
              key={s.key}
              className={`bms-row ${selected?.key === s.key ? 'active' : ''} ${s.song ? '' : 'missing'}`}
              aria-pressed={selected?.key === s.key}
              onClick={() => setSelectedKey(s.key)}
            >
              <span className="bms-level">{s.level || '-'}</span>
              <span>{s.title}</span>
              <span className="panel-sub">{s.artist}</span>
            </button>
          ))}
          {!table && songs.length === 0 && <p className="panel-sub">フォルダを選ぶと、中の譜面がここに並びます。ファイルは端末の外に送りません。</p>}
          {rows.length > MAX_ROWS && <p className="panel-sub">ほか {rows.length - MAX_ROWS} 譜面。絞り込むと表示されます。</p>}
        </div>
        {selected?.song ? (
          <BmsDetailPanel song={selected.song} history={historyOf(selected.song.md5, '')} />
        ) : (
          selected?.entry && <MissingPanel entry={selected.entry} history={historyOf(selected.entry.md5, selected.entry.sha256)} />
        )}
      </div>
    </div>
  );
}
