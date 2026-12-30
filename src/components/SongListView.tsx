import { useContext, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { KeyboardEvent, RefObject } from 'react';
import { bmsSongs, loadOwnChart } from '../bmsSongs';
import { RULERS } from '../engine/ability/domains';
import type { Domain } from '../engine/ability/domains';
import type { BmsChartData } from '../engine/bms/bmsChart';
import { recordsOfRuns } from '../engine/bms/selectList';
import type { RunRecord } from '../engine/runTypes';
import { LOAD_LABELS, analyzeSong } from '../engine/song/analyzeSong';
import { noteOfChart, songTitle } from '../engine/song/catalog';
import type { Catalog, CatalogChart, GapPart } from '../engine/song/catalog';
import { STRENGTH_LABELS } from '../engine/song/scale';
import { COLUMNS, NO_FILTERS, RECENT_DAYS, filterCharts, foldersOf, levelsOf, sortCharts, withAppRecords } from '../engine/song/songList';
import type { ColumnId, Filters, Sort } from '../engine/song/songList';
import { blueprintOfNote, pendingOf } from '../engine/song/songNotes';
import type { SongNote } from '../engine/song/songNotes';
import type { ChartData, ChartSource, CountermeasureLaunchSpec } from '../engine/types';
import { takeMenuInput } from '../menuInput';
import type { MenuMove } from '../menuInput';
import { DomainContext, useAbility } from '../useAbility';
import { FolderPick } from './SongFolderList';
import { requestLibrary } from '../engine/bms/library';
import { BmsRadar } from './BmsRadar';
import { CHART_COLORS } from './chartColors';
import { LAMP_COLORS } from './LampBar';
import { DrillPage } from './DrillPage';
import { WeakPractice } from './WeakPractice';
import { glide, nearest, useWheelPosition } from './useGlide';

const MAX_ROWS = 200;
/** ホイールで、選んだ曲の上下に見せる数 */
const AROUND = 14;
/** 1曲の帯の高さ（px）と、選んでいない帯を右へ下げる幅 */
const BAR = 34;
const INDENT = 28;
/** 枠の下の余白（px）と、リストの下に置く操作の説明の高さ */
const EDGE = 30;
const HINT = 34;

/** その場所から、下に below を残して使える高さ（px）。上にある操作欄の行数が変わっても、画面の大きさが変わっても測り直す */
function useRoom(ref: RefObject<HTMLElement | null>, below = EDGE): number {
  const [room, setRoom] = useState(480);
  useLayoutEffect(() => {
    const measure = () => {
      const box = ref.current;
      const home = box?.closest('.home-container');
      if (box && home) setRoom(Math.max(240, Math.floor(home.getBoundingClientRect().bottom - box.getBoundingClientRect().top - home.scrollTop - below)));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(document.documentElement);
    const above = ref.current?.closest('.panel');
    if (above) watch.observe(above);
    return () => watch.disconnect();
  }, [ref, below]);
  return room;
}
const WORTH = ['－', '△', '○', '◎'];
const KIND_NAMES = { A: 'ANOTHER', L: 'LEGGENDARIA' } as const;
const day = (at: number) => new Date(at).toLocaleDateString('ja-JP');
const percent = (v: number) => `${Math.round(v * 100)}%`;
const partLabel = (domain: Domain, part: GapPart) => (part === 'overall' ? '総合の地力' : RULERS[domain].axisLabels[part]);

/** ドリルを作れる譜面か。作れなければ、難しさを選ぶ画面へは進めない */
const canPractice = (chart: CatalogChart): boolean => {
  const note = noteOfChart(chart.ids.chart);
  return bmsSongs.get().has(chart.md5) || (!!note && blueprintOfNote(note) !== null);
};

type ViewMode = 'table' | 'wheel';
interface Place { /** choose は、難しさを選ぶ画面 */ page: 'list' | 'choose'; domain: Domain; mode: ViewMode; filters: Filters; sort: Sort; selected: string | null; folder: string | null }
/** 練習から戻ったときに、同じ所から続けられるように覚えておく。ページを閉じると消える */
let lastPlace: Place = { page: 'list', domain: 'bms', mode: 'table', filters: NO_FILTERS, sort: { column: 'worth', descending: true }, selected: null, folder: null };

interface SongListViewProps {
  /** このアプリで通しで遊んだ BMS（難所ドリルも含む） */
  runs: readonly RunRecord[];
  /** 生成した譜面の記録 */
  practiceRuns: readonly RunRecord[];
  onPlay: (chart: ChartData) => void;
  onLaunchSpec: (spec: CountermeasureLaunchSpec) => void;
}

/** 曲を選んで、難所の練習を始める画面。BMS と IIDX を同じ形で扱う */
export function SongListView(props: SongListViewProps) {
  const [domain, setDomain] = useState(lastPlace.domain);
  const pick = (d: Domain) => {
    if (d === domain) return;
    lastPlace = { ...lastPlace, page: 'list', domain: d, filters: NO_FILTERS, selected: null, folder: null };
    setDomain(d);
  };
  return (
    <DomainContext.Provider value={domain}>
      <div className="panel">
        <Browser key={domain} domain={domain} onDomain={pick} {...props} />
      </div>
    </DomainContext.Provider>
  );
}

function Browser({ domain, onDomain, runs, practiceRuns, onPlay, onLaunchSpec }: SongListViewProps & { domain: Domain; onDomain: (domain: Domain) => void }) {
  const { data: catalog, busy, error } = useAbility('songs', null);
  const [filters, setFilters] = useState(lastPlace.filters);
  const [sort, setSort] = useState(lastPlace.sort);
  const [mode, setMode] = useState(lastPlace.mode);
  const [selectedId, setSelectedId] = useState(lastPlace.selected);
  const [folderId, setFolderId] = useState(lastPlace.folder);
  const [page, setPage] = useState(lastPlace.page);
  const [now] = useState(Date.now);
  useEffect(() => {
    lastPlace = { page, domain, mode, filters, sort, selected: selectedId, folder: folderId };
  }, [page, domain, mode, filters, sort, selectedId, folderId]);
  const change = (next: Partial<Filters>) => setFilters((f) => ({ ...f, ...next }));

  const charts = useMemo(() => withAppRecords(catalog?.charts ?? [], recordsOfRuns(runs), runs), [catalog, runs]);
  const levels = useMemo(() => levelsOf(charts), [charts]);
  const wanted = useDeferredValue(filters);
  const shown = useMemo(() => filterCharts(charts, wanted), [charts, wanted]);
  const selected = useMemo(() => shown.find((c) => c.ids.chart === selectedId) ?? null, [shown, selectedId]);

  const domains = (
    <span className="inline-row" role="group" aria-label="対象">
      {(['bms', 'iidx'] as const).map((d) => (
        <button key={d} className={`pill ${domain === d ? 'active' : ''}`} aria-pressed={domain === d} onClick={() => onDomain(d)}>{d === 'bms' ? 'BMS' : 'IIDX'}</button>
      ))}
    </span>
  );
  if (error) return <>{domains}<div className="error-text" role="alert">{error}</div></>;
  if (!catalog) return <>{domains}<p className="panel-sub" role="status">{busy ? '一覧を作っています…' : ''}</p></>;
  if (charts.length === 0) {
    return (
      <div className="home-stack">
        {domains}
        <p className="panel-sub">まだ譜面がありません。BMS のフォルダを解析すると、ここに並びます。難易度表と記録は「BMS 選曲」から取り込めます。</p>
        <div><FolderPick look="btn-sm btn-primary" label="BMS フォルダを解析する" onPick={(files) => void requestLibrary('scan', files)} /></div>
      </div>
    );
  }
  const hasFit = catalog.capacity !== null;
  const start = (c: CatalogChart) => {
    if (canPractice(c)) setPage('choose');
  };
  const chosen = page === 'choose' ? charts.find((c) => c.ids.chart === selectedId) : undefined;
  if (chosen) {
    const note = noteOfChart(chosen.ids.chart);
    return <DrillPage key={chosen.ids.chart} chart={chosen} source={sourceOf(chosen)} onPlay={onPlay} onBack={() => setPage('list')}>{note && <NotePanel note={note} />}</DrillPage>;
  }
  return (
    <>
      <div className="song-tools">
        <div className="inline-row">
          {domains}
          <input type="search" className="text-input" value={filters.query} placeholder="曲名・アーティスト・通称" aria-label="曲名・アーティスト・通称で探す" onChange={(e) => change({ query: e.target.value })} />
          <select className="select-input" aria-label="難易度" value={filters.level ?? ''} onChange={(e) => change({ level: e.target.value || null })}>
            <option value="">難易度: すべて</option>
            {levels.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
          {(['table', 'wheel'] as const).map((m) => (
            <button key={m} className={`pill ${mode === m ? 'active' : ''}`} aria-pressed={mode === m} onClick={() => setMode(m)}>{m === 'table' ? '一覧' : 'IIDX風'}</button>
          ))}
        </div>
        <div className="song-chips" role="group" aria-label="絞り込み">
          {domain === 'iidx' && (['A', 'L'] as const).map((k) => (
            <button key={k} className={`pill ${filters.kind === k ? 'active' : ''}`} aria-pressed={filters.kind === k} onClick={() => change({ kind: filters.kind === k ? null : k })}>{KIND_NAMES[k]}</button>
          ))}
          <button className={`pill ${filters.weakOnly ? 'active' : ''}`} aria-pressed={filters.weakOnly} disabled={!hasFit} title={hasFit ? '言い切れる苦手が濃く、CLEAR の見込みが 20% 以上の譜面' : 'プレイ記録から力を推定できると使えます'} onClick={() => change({ weakOnly: !filters.weakOnly })}>自分の弱点に刺さる曲</button>
          {RULERS[domain].axes.map((a) => (
            <button key={a} className={`pill ${filters.tag === a ? 'active' : ''}`} aria-pressed={filters.tag === a} onClick={() => change({ tag: filters.tag === a ? null : a })}>{RULERS[domain].axisLabels[a]}</button>
          ))}
          <span className="panel-sub" role="status">{shown.length} 譜面</span>
          {filters !== NO_FILTERS && <button className="btn btn-sm" onClick={() => setFilters(NO_FILTERS)}>絞り込みを外す</button>}
        </div>
      </div>
      {!hasFit && <p className="panel-sub">プレイ記録が足りないので、ボトルネック・練習推奨度・最初に勧める難しさは出していません。記録は「リコメンド」から取り込めます。</p>}
      {domain === 'iidx' && charts.length < 10 && <p className="panel-sub">IIDX の曲は、「リコメンド」で IIDX のスコアデータ（CSV）やレーダー値の一覧を読み込むと、ここに並びます。今は、曲メモのある曲だけを出しています。</p>}
      <div className={`song-body ${mode}`}>
        {mode === 'table'
          ? <SongTable charts={shown} sort={sort} onSort={setSort} selected={selectedId} onSelect={setSelectedId} onStart={start} domain={domain} />
          : <Wheel charts={shown} now={now} folderId={folderId} onFolder={setFolderId} selected={selectedId} onSelect={setSelectedId} onStart={start} />}
        {selected
          ? <Detail key={selected.ids.chart} chart={selected} catalog={catalog} siblings={charts.filter((c) => c.ids.song === selected.ids.song && c !== selected)} onSelect={setSelectedId} practiceRuns={practiceRuns} onStart={start} onLaunchSpec={onLaunchSpec} />
          : <p className="panel-sub song-detail">曲を選ぶと、難しさの内訳と練習の始め方がここに出ます。</p>}
      </div>
    </>
  );
}

const sourceOf = (c: CatalogChart): ChartSource => ({ kind: 'bms', md5: c.md5, title: c.title, artist: c.artist, level: c.level });

function KindBadge({ chart }: { chart: CatalogChart }) {
  return chart.kind && <span className={`song-kind ${chart.kind}`} title={KIND_NAMES[chart.kind]}>{chart.kind}</span>;
}

interface SongTableProps {
  charts: readonly CatalogChart[];
  sort: Sort;
  onSort: (sort: Sort) => void;
  selected: string | null;
  onSelect: (id: string) => void;
  onStart: (chart: CatalogChart) => void;
  domain: Domain;
}

function SongTable({ charts, sort, onSort, selected, onSelect, onStart, domain }: SongTableProps) {
  const sorted = useMemo(() => sortCharts(charts, sort), [charts, sort]);
  const rows = sorted.slice(0, MAX_ROWS);
  const at = rows.findIndex((c) => c.ids.chart === selected);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const room = useRoom(boxRef);
  // 描き直しの前に続けて届いた皿の入力も、取りこぼさずに数える
  const atRef = useRef(at);
  const move = (m: MenuMove) => {
    if (rows.length === 0) return;
    if (m === 'open') {
      if (at >= 0) onStart(rows[at]);
    } else if (m !== 'back') {
      const now = atRef.current;
      atRef.current = now < 0 ? 0 : Math.min(rows.length - 1, Math.max(0, now + (m === 'down' ? 1 : -1)));
      onSelect(rows[atRef.current].ids.chart);
    }
  };
  const moveRef = useRef(move);
  useEffect(() => {
    moveRef.current = move;
    atRef.current = at;
  });
  useEffect(() => takeMenuInput((m) => moveRef.current(m)), []);
  // 選んだ行が見えるように、表の中だけを動かす。画面全体は動かさない
  useEffect(() => {
    const box = boxRef.current;
    const row = box?.querySelector<HTMLElement>('tbody tr.active');
    if (!box || !row) return;
    const head = box.querySelector('thead')!.offsetHeight;
    const low = row.offsetTop - head - row.offsetHeight * 2;
    const high = row.offsetTop + row.offsetHeight * 3 - box.clientHeight;
    const to = Math.max(0, Math.min(box.scrollHeight - box.clientHeight, Math.min(low, Math.max(high, box.scrollTop))));
    return glide(box.scrollTop, to, (v) => (box.scrollTop = v), 1);
  }, [at]);
  const onKeyDown = (e: KeyboardEvent) => {
    const key = ({ ArrowUp: 'up', ArrowDown: 'down' } as Partial<Record<string, MenuMove>>)[e.key];
    if (!key) return;
    e.preventDefault();
    move(key);
  };
  const columns = (Object.keys(COLUMNS) as ColumnId[]).filter((c) => c !== 'kind' || domain === 'iidx');
  const labels = RULERS[domain].axisLabels;
  const cell = (c: CatalogChart, column: ColumnId) => {
    switch (column) {
      case 'title': return <button className="song-pick" onClick={() => (c.ids.chart === selected ? onStart(c) : onSelect(c.ids.chart))}><strong>{c.title}</strong> <span className="panel-sub">{c.artist}</span>{c.tags.length > 0 && <span className="song-tags">{c.tags.slice(0, 3).map((t) => labels[t]).join('・')}</span>}</button>;
      case 'kind': return <KindBadge chart={c} />;
      case 'level': return c.level;
      case 'density': return c.density?.toFixed(1) ?? '-';
      case 'peak': return c.peak?.toFixed(1) ?? '-';
      case 'sofran': return c.sofran === null ? '-' : c.sofran ? 'あり' : 'なし';
      case 'lamp': return <span className="song-lamp"><i style={{ background: LAMP_COLORS[c.lamp] }} />{c.lamp}</span>;
      case 'recent': return c.lastPlayedAt === null ? '-' : day(c.lastPlayedAt);
      case 'worth': return c.fit ? WORTH[c.fit.worth] : '-';
    }
  };
  return (
    <div ref={boxRef} className="song-table" style={{ maxHeight: room }} onKeyDown={onKeyDown}>
      <table className="lane-table">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c} aria-sort={sort.column === c ? (sort.descending ? 'descending' : 'ascending') : 'none'}>
                <button onClick={() => onSort({ column: c, descending: sort.column === c ? !sort.descending : c !== 'title' && c !== 'kind' })}>
                  {COLUMNS[c].label}{sort.column === c ? (sort.descending ? ' ▼' : ' ▲') : ''}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <tr key={c.ids.chart} className={c.ids.chart === selected ? 'active' : ''} aria-selected={c.ids.chart === selected} onClick={() => onSelect(c.ids.chart)}>
              {columns.map((column) => <td key={column}>{cell(c, column)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      {sorted.length === 0 && <p className="panel-sub">当てはまる譜面はありません。</p>}
      {sorted.length > MAX_ROWS && <p className="panel-sub">ほか {sorted.length - MAX_ROWS} 譜面。絞り込むと表示されます。</p>}
      <p className="panel-sub">密度は1秒あたりのノーツ数の目安。練習推奨度は、◎ すぐ狙えて苦手にも効く、○ どちらか、△ 手の届く範囲、－ 易しすぎるか難しすぎる。皿か ↑↓ で選ぶ、白鍵か Enter で難しさを選ぶ画面へ</p>
    </div>
  );
}

interface WheelProps {
  charts: readonly CatalogChart[];
  now: number;
  folderId: string | null;
  onFolder: (id: string | null) => void;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onStart: (chart: CatalogChart) => void;
}

/** フォルダを開いて、縦に回る曲の列から選ぶ。端まで行くと反対側に続く */
function Wheel({ charts, now, folderId, onFolder, selected, onSelect, onStart }: WheelProps) {
  const folders = useMemo(() => foldersOf(charts, now), [charts, now]);
  const folder = folders.find((f) => f.id === folderId) ?? null;
  const [folderAt, setFolderAt] = useState(0);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const songAt = folder ? Math.max(0, folder.charts.findIndex((c) => c.ids.chart === selected)) : 0;
  const count = folder ? folder.charts.length : folders.length;
  const at = folder ? songAt : Math.min(folderAt, Math.max(0, count - 1));

  const atRef = useRef(at);
  const goTo = (i: number) => {
    const next = ((i % count) + count) % count;
    atRef.current = next;
    if (folder) onSelect(folder.charts[next].ids.chart);
    else setFolderAt(next);
  };
  const open = (i: number) => {
    if (folder) return i === at && selected === folder.charts[i].ids.chart ? onStart(folder.charts[i]) : goTo(i);
    setFolderAt(i);
    onFolder(folders[i].id);
    onSelect(folders[i].charts[0].ids.chart);
  };
  const back = () => {
    if (!folder) return;
    setFolderAt(folders.indexOf(folder));
    onFolder(null);
    onSelect(null);
  };
  const move = (m: MenuMove) => {
    if (count === 0) return;
    if (m === 'open') open(at);
    else if (m === 'back') back();
    else goTo(atRef.current + (m === 'down' ? 1 : -1));
  };
  const moveRef = useRef(move);
  useEffect(() => {
    moveRef.current = move;
    atRef.current = at;
  });
  useEffect(() => takeMenuInput((m) => moveRef.current(m)), []);
  useEffect(() => boxRef.current?.focus({ preventScroll: true }), []);

  const onKeyDown = (e: KeyboardEvent) => {
    const keys: Record<string, () => void> = {
      ArrowUp: () => move('up'), ArrowDown: () => move('down'), Enter: () => move('open'), ArrowRight: () => !folder && move('open'),
      ArrowLeft: back, Escape: back, Backspace: back, PageUp: () => goTo(Math.max(0, at - 10)), PageDown: () => goTo(Math.min(count - 1, at + 10)), Home: () => goTo(0), End: () => goTo(count - 1),
    };
    if (!keys[e.key] || count === 0) return;
    e.preventDefault();
    keys[e.key]();
  };
  const most = Math.min(AROUND, Math.max(2, Math.floor((useRoom(boxRef, EDGE + HINT) / BAR - 1) / 2)));
  const position = useWheelPosition(at, count, folder?.id ?? '', most);
  // 真ん中から、画面に収まる本数ずつ。数が少ないときは、同じ曲を2度見せない
  const reach = Math.min(most, Math.floor(count / 2));
  const seen = Array.from({ length: count }, (_, i) => ({ i, off: nearest(((position % count) + count) % count, i, count) })).filter((x) => Math.abs(x.off) < reach + 1);
  const place = (off: number, color?: string) => ({
    transform: `translateY(${((off + reach) * BAR).toFixed(2)}px)`, left: Math.min(1, Math.abs(off)) * INDENT, height: BAR - 2, ...(color ? { borderLeftColor: color } : {}),
  });
  return (
    <div className="song-wheel-box">
      <div className="inline-row">
        {folder ? <button className="btn btn-sm" onClick={back}>← フォルダへ</button> : <strong>フォルダ</strong>}
        {folder && <strong>{folder.label}</strong>}
        <span className="panel-sub">{count === 0 ? 0 : at + 1} / {count}</span>
      </div>
      <div ref={boxRef} className="song-wheel" style={{ height: (reach * 2 + 1) * BAR - 2 }} role="listbox" tabIndex={0} aria-label={folder ? `${folder.label} の曲` : 'フォルダ'} aria-activedescendant={count > 0 ? `wheel-${at}` : undefined} onKeyDown={onKeyDown}>
        {seen.map(({ i, off }) => {
          const current = i === at;
          if (!folder) {
            const f = folders[i];
            return (
              <div key={f.id} id={`wheel-${i}`} role="option" aria-selected={current} className={`wheel-item folder ${f.smart ? 'smart' : ''} ${current ? 'current' : ''}`} style={place(off)} onClick={() => open(i)}>
                <span className="wheel-title">{f.label}</span><span className="panel-sub">{f.charts.length}</span>
              </div>
            );
          }
          const c = folder.charts[i];
          return (
            <div key={c.ids.chart} id={`wheel-${i}`} role="option" aria-selected={current} className={`wheel-item ${c.kind ?? ''} ${current ? 'current' : ''}`} style={place(off, LAMP_COLORS[c.lamp])} onClick={() => goTo(i)}>
              <span className="bms-level">{c.level}</span>
              <span className="wheel-title">{c.title}</span>
              <KindBadge chart={c} />
              <span className="wheel-badge">{c.next ? `${c.lamp} → ${c.next.lamp}` : c.lamp}</span>
              {c.lastPlayedAt !== null && <span className="wheel-badge">{now - c.lastPlayedAt <= RECENT_DAYS * 86_400_000 ? '最近 ' : ''}{day(c.lastPlayedAt)}</span>}
            </div>
          );
        })}
      </div>
      <p className="panel-sub">皿か ↑↓ で選ぶ、白鍵か Enter でフォルダを開く・難しさを選ぶ画面へ、黒鍵か Esc で戻る</p>
    </div>
  );
}

const CURVE_POINTS = 120;
/** 曲の中での難しさの移り変わりを、小さく1本で見せる */
function DifficultyLine({ data }: { data: BmsChartData }) {
  const analysis = useMemo(() => analyzeSong(data), [data]);
  const { curve, sections } = analysis;
  if (curve.length < 2) return null;
  const start = curve[0].timeMs;
  const span = curve.at(-1)!.timeMs - start;
  const top = Math.max(...curve.map((p) => p.total), 1);
  // 点を間引くときは、山が消えないように大きいほうを残す
  const size = Math.max(1, Math.ceil(curve.length / CURVE_POINTS));
  const points = Array.from({ length: Math.ceil(curve.length / size) }, (_, i) => curve.slice(i * size, (i + 1) * size).reduce((a, b) => (b.total > a.total ? b : a)));
  const x = (ms: number) => ((ms - start) / span) * 300;
  return (
    <figure className="song-line">
      <svg viewBox="0 0 300 48" preserveAspectRatio="none" role="img" aria-label={`難しさの移り変わり。難所は ${sections.length} か所`}>
        {sections.map((s) => <rect key={s.fromBeat} x={x(s.fromMs)} width={Math.max(1, x(s.toMs) - x(s.fromMs))} y={0} height={48} fill={CHART_COLORS.best} opacity={0.25} />)}
        <polyline points={points.map((p) => `${x(p.timeMs).toFixed(1)},${(46 - (p.total / top) * 42).toFixed(1)}`).join(' ')} fill="none" stroke={CHART_COLORS.mine} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </svg>
      <figcaption className="panel-sub">曲の中の難しさ（色の帯が難所、{sections.length} か所）</figcaption>
    </figure>
  );
}

function NotePanel({ note }: { note: SongNote }) {
  const blueprint = useMemo(() => blueprintOfNote(note), [note]);
  const pending = pendingOf(note);
  const roles = { hard: '難所', sustained: '休みなし', rest: '回復' } as const;
  return (
    <section>
      <h4 className="analysis-sub">曲メモ（{note.analysis ? '機械で解析したもの' : '解説から書き起こしたもの'}）</h4>
      {note.analysis && <p className="panel-sub">譜面データを数えた結果だけで書いてあります。1秒に平均{note.analysis.nps.mean}ノーツ、いちばん濃い1秒は{note.analysis.nps.peak}ノーツ、長さは{note.analysis.seconds}秒。解説での裏付けは、下の「要確認の項目」が残っています。</p>}
      {note.practice && <p className="panel-sub">{note.practice}</p>}
      <ul className="weak-retry">
        {note.sections.map((s) => (
          <li key={s.where}><strong>{roles[s.role]}・{s.where}</strong> {s.why}{s.main.length > 0 && <span className="panel-sub">　主役: {s.main.map((l) => LOAD_LABELS[l]).join('＋')}{s.loads.length > s.main.length && `（ほかに ${s.loads.filter((l) => !s.main.includes(l)).map((l) => LOAD_LABELS[l]).join('・')}）`}</span>}</li>
        ))}
      </ul>
      {!blueprint && <p className="panel-sub">解説だけでは数値が決まらないので、この曲のドリルはまだ作れません。</p>}
      {!note.analysis && note.sections.some((s) => s.numbersFrom === 'measured') && <p className="panel-sub">区間の長さ・BPM・密度などの数値は、解説には書かれていないので、実測候補に基づいています。</p>}
      {pending.length > 0 && (
        <details>
          <summary>要確認の項目（{pending.reduce((s, p) => s + p.items.length, 0)}）</summary>
          <ul className="weak-retry">{pending.map((p) => <li key={p.section}>{p.where}: {p.items.join('、')}</li>)}</ul>
        </details>
      )}
      {note.unconfirmed && note.unconfirmed.length > 0 && (
        <details>
          <summary>要確認の項目（{note.unconfirmed.length}）</summary>
          <ul className="weak-retry">{note.unconfirmed.map((u) => <li key={u}>{u}</li>)}</ul>
        </details>
      )}
      <details>
        <summary>もとにした資料</summary>
        <ul className="weak-retry">
          {note.sources.map((s) => (
            <li key={s.title}>{s.url ? <a href={s.url} target="_blank" rel="noreferrer noopener">{s.title}</a> : s.title} <span className="panel-sub">{{ full: '読んだ', digest: '要点を受け取った', excerpt: '検索の抜粋だけ', unread: 'まだ読めていない' }[s.read]}（{s.checkedOn}）</span></li>
          ))}
        </ul>
      </details>
    </section>
  );
}

interface DetailProps {
  chart: CatalogChart;
  catalog: Catalog;
  siblings: readonly CatalogChart[];
  onSelect: (id: string) => void;
  practiceRuns: readonly RunRecord[];
  onStart: (chart: CatalogChart) => void;
  onLaunchSpec: (spec: CountermeasureLaunchSpec) => void;
}

function Detail({ chart, catalog, siblings, onSelect, practiceRuns, onStart, onLaunchSpec }: DetailProps) {
  const domain = useContext(DomainContext);
  const { data: points } = useAbility('weakPoints', null);
  const owned = useSyncExternalStore(bmsSongs.subscribe, bmsSongs.get).has(chart.md5);
  const [data, setData] = useState<BmsChartData | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // 素早く選び替えている間は、読み込みを始めない
  useEffect(() => {
    if (!owned) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      loadOwnChart({ md5: chart.md5 }).then((d) => alive && setData(d), (e: Error) => alive && setProblem(e.message));
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [chart.md5, owned]);
  const { fit, radar } = chart;
  const { axes, axisLabels } = RULERS[domain];
  const note = noteOfChart(chart.ids.chart);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const room = useRoom(boxRef);
  const lacking = points?.filter((p) => fit?.weak.includes(p.axis)) ?? [];
  return (
    <div ref={boxRef} className="song-detail" style={{ maxHeight: room }}>
      <div>
        <KindBadge chart={chart} /> <strong>{chart.title}</strong> <span className="bms-level">{chart.level}</span>
        <div className="panel-sub">{chart.artist}</div>
        <div className="panel-sub">
          {[chart.noteCount !== null && `${chart.noteCount} ノーツ`, chart.bpm && `BPM ${chart.bpm.min === chart.bpm.max ? Math.round(chart.bpm.min) : `${Math.round(chart.bpm.min)}〜${Math.round(chart.bpm.max)}`}`, chart.lamp, chart.playCount > 0 && `${chart.playCount} 回`, chart.lastPlayedAt !== null && `最後 ${day(chart.lastPlayedAt)}`].filter(Boolean).join('・')}
        </div>
      </div>
      {fit && (
        <div className="song-fit">
          <strong>あなたのボトルネック：{fit.gap.bottleneck ? `${partLabel(domain, fit.gap.bottleneck.part)}（不足 ${fit.gap.bottleneck.steps.toFixed(1)}）` : `なし（${fit.gap.lamp} まで力は足りています）`}</strong>
          <span className="panel-sub">
            {fit.gap.bottleneck && `不足は、${fit.gap.lamp} を半分の確率で取るのに足りない段数（${catalog.unit}）。`}
            {fit.gap.drag && `苦手な${axisLabels[fit.gap.drag.axis]}が濃く、${fit.gap.drag.steps.toFixed(1)}段ぶん難しくなっています。`}
            見込みは CLEAR {percent(fit.clear)}{chart.next && chart.next.lamp !== 'CLEAR' && `、${chart.next.lamp} ${percent(chart.next.chance)}`}
          </span>
          <span>最初に勧める難しさ：<strong>{STRENGTH_LABELS[fit.strength]}</strong></span>
        </div>
      )}
      <div className="inline-row">
        <button className="btn btn-primary" disabled={!canPractice(chart)} onClick={() => onStart(chart)}>難しさを選ぶ →</button>
      </div>
      {domain === 'bms' && !owned && <div className="panel-sub">譜面のファイルが開かれていません。「BMS 選曲」でフォルダを読み込むと、練習と難所ドリルが使えます。</div>}
      {problem && <div className="error-text" role="alert">この譜面は読めません: {problem}</div>}
      {data && <DifficultyLine data={data} />}
      {note && <NotePanel note={note} />}
      {domain === 'iidx' && !note && <p className="panel-sub">この曲の曲メモは、まだありません。</p>}
      {domain === 'iidx' && lacking.length > 0 && <WeakPractice points={lacking.map((p) => ({ ...p, retry: [] }))} runs={practiceRuns} onLaunchSpec={onLaunchSpec} />}
      {radar && (
        <figure className="song-radar">
          <BmsRadar radar={radar} axes={axes} labels={axisLabels} capacity={catalog.capacity} />
          <figcaption className="panel-sub">
            <span className="song-key need" />この譜面{catalog.capacity && <> <span className="song-key own" />あなたの力で届く譜面の、濃いめの量（点のない軸は、比べる基準がありません）</>}
          </figcaption>
          {catalog.capacity && (
            <details>
              <summary>数字で見る</summary>
              <table className="lane-table">
                <thead><tr><th>傾向</th><th>この譜面</th><th>自分</th></tr></thead>
                <tbody>{axes.map((a) => <tr key={a}><td>{axisLabels[a]}</td><td>{radar[a] === undefined ? '-' : Math.round(radar[a])}</td><td>{catalog.capacity![a] ? Math.round(catalog.capacity![a]!) : '基準なし'}</td></tr>)}</tbody>
              </table>
            </details>
          )}
        </figure>
      )}
      {siblings.length > 0 && (
        <details>
          <summary>「{songTitle(chart.title)}」のほかの譜面（{siblings.length}）</summary>
          <div className="song-chips">{siblings.slice(0, 20).map((s) => <button key={s.ids.chart} className="pill" onClick={() => onSelect(s.ids.chart)}>{s.level} {s.kind ?? s.title}</button>)}</div>
        </details>
      )}
    </div>
  );
}
