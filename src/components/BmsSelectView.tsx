import { useEffect, useMemo, useRef, useState } from 'react';
import { analyzeBmsSong, isBmsFileName, readBmsSong } from '../engine/bms/bmsFile';
import type { BmsDetail, BmsSong } from '../engine/bms/bmsFile';
import { BmsRadar } from './BmsRadar';
import { TraitTagList } from './ChartTraits';

const MAX_ROWS = 300;
/** 画面を止めないよう、この数ごとに一覧を更新する */
const BATCH = 40;

type Detail = { md5: string; result?: BmsDetail; error?: string };

function BmsDetailPanel({ song }: { song: BmsSong }) {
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
  const [selected, setSelected] = useState<BmsSong | null>(null);
  const runId = useRef(0);
  useEffect(() => () => void runId.current++, []);

  const addFiles = async (files: readonly File[]) => {
    const targets = files.filter((f) => isBmsFileName(f.name));
    const run = ++runId.current;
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
    return songs
      .filter((s) => words.every((w) => `${s.title} ${s.artist}`.toLowerCase().includes(w)))
      .sort((a, b) => a.title.localeCompare(b.title, 'ja'));
  }, [songs, query]);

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
        {progress && <span className="panel-sub" role="status">{progress}</span>}
      </div>
      <div className="bms-body">
        <div className="bms-list">
          {rows.slice(0, MAX_ROWS).map((s) => (
            <button
              key={s.md5}
              className={`bms-row ${selected?.md5 === s.md5 ? 'active' : ''}`}
              aria-pressed={selected?.md5 === s.md5}
              onClick={() => setSelected(s)}
            >
              <span className="bms-level">{s.level || '-'}</span>
              <span>{s.title}</span>
              <span className="panel-sub">{s.artist}</span>
            </button>
          ))}
          {songs.length === 0 && <p className="panel-sub">フォルダを選ぶと、中の譜面がここに並びます。ファイルは端末の外に送りません。</p>}
          {rows.length > MAX_ROWS && <p className="panel-sub">ほか {rows.length - MAX_ROWS} 譜面。絞り込むと表示されます。</p>}
        </div>
        {selected && <BmsDetailPanel song={selected} />}
      </div>
    </div>
  );
}
