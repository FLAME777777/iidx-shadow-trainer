import { useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { turnFocus, pressFocus } from '../app/focusNav';
import { addBmsFiles, bmsScan, bmsSongs, sourceOfSong } from '../bmsSongs';
import { editedCharts } from '../editedSongs';
import { courseRecords } from '../courseRecords';
import { bmsToChart, readBmsChart } from '../engine/bms/bmsChart';
import type { BmsSong } from '../engine/bms/bmsFile';
import { isBmsFileName } from '../engine/bms/bmsFile';
import type { TableEntry } from '../engine/bms/difficultyTable';
import { requestLibrary } from '../engine/bms/library';
import { NO_RECORD, SORTS, distribution, inFolder, recordOfHistory, recordsOfRuns, sortItems } from '../engine/bms/selectList';
import type { FolderId, SortId } from '../engine/bms/selectList';
import { courseEntries, foldersAt, labelOf, ownedRows, parentOf, placeKey, tableRows } from '../engine/bms/selectTree';
import type { Place, Row } from '../engine/bms/selectTree';
import { linkLabel } from '../engine/bms/songLink';
import { constraintText, courseKey } from '../engine/course';
import type { Course } from '../engine/course';
import { storageKey } from '../engine/identity';
import type { RunRecord } from '../engine/runTypes';
import type { ChartData } from '../engine/types';
import { takeMenu } from '../menuInput';
import { links } from '../platform/links';
import { storage } from '../platform/storage';
import { answerFetch, cancelFetch, fetchEntry, fetchMark, keyOf, ownedEntry, searchUrl, tableFetches } from '../tableSongs';
import { useBmsLibrary } from '../useBmsLibrary';
import { BarWheel } from './BarWheel';
import type { Bar } from './BarWheel';
import { BmsDetailPanel, MissingPanel } from './BmsDetail';
import { BmsPlayImport } from './BmsPlayImport';
import { BmsTablePanel, useBmsTables } from './BmsTablePanel';
import { CoursePanel } from './CoursePanel';
import { LAMP_COLORS, LampBar } from './LampBar';
import { FolderPick, SongFolderList } from './SongFolderList';
import { SongLinkPanel } from './SongLinkPanel';
import { StoredSongList } from './StoredSongList';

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

/** プレイから戻ったときに、同じ場所の同じ帯へ戻すためのもの（SEL-004） */
interface Memory {
  place: Place;
  /** 場所ごとの、選んでいた帯 */
  at: Map<string, string>;
  sort: SortId;
  filter: FolderId;
}
const memories = new Map<string, Memory>();

/** BMS の譜面を読んで、プレイ用にする */
export async function chartOfSong(song: BmsSong): Promise<ChartData> {
  const { data } = readBmsChart(new Uint8Array(await song.file.arrayBuffer()));
  return bmsToChart(data, await sourceOfSong(song));
}

interface BmsSelectViewProps {
  /** dan なら、段位のコースだけを並べる */
  top?: 'root' | 'dan';
  onPlay: (chart: ChartData) => void;
  /** 渡すと、遊ぶ代わりに、選んだ譜面を渡す（譜面創作モード） */
  onPick?: (song: BmsSong) => Promise<void>;
  onCourse: (course: Course, charts: ChartData[]) => void;
  /** このアプリで通しで遊んだ BMS */
  runs: readonly RunRecord[];
  onOpenRun: (record: RunRecord) => void;
}

/** BMS の選曲画面。輪のバー列と階層で選ぶ（docs/specs/controls.md の SEL）。譜面は端末の中だけで読み、どこにも送らない */
export function BmsSelectView({ top = 'root', onPlay, onPick, onCourse, runs, onOpenRun }: BmsSelectViewProps) {
  const root = useMemo((): Place => ({ kind: top }), [top]);
  const [memory] = useState((): Memory => {
    const known = memories.get(onPick ? 'edit' : top) ?? { place: root, at: new Map(), sort: 'default', filter: 'all' };
    memories.set(onPick ? 'edit' : top, known);
    return known;
  });
  const [place, setPlace] = useState(memory.place);
  const [selected, setSelected] = useState(memory.at.get(placeKey(memory.place)) ?? null);
  const [sort, setSort] = useState(memory.sort);
  const [filter, setFilter] = useState(memory.filter);
  const [query, setQuery] = useState('');
  const words = useDeferredValue(query).toLowerCase().split(/\s+/).filter(Boolean).join(' ');
  const [ownedOnly, setOwnedOnly] = useState(false);
  const [share, setShare] = useState<'lamp' | 'dj'>('lamp');
  const [from, setFrom] = useState<'import' | 'app' | 'both'>('both');
  const [favorites, setFavorites] = useState(loadFavorites);
  const [mode, setMode] = useState<'list' | 'practice' | 'manage'>('list');
  const [problem, setProblem] = useState<string | null>(null);

  const owned = useSyncExternalStore(bmsSongs.subscribe, bmsSongs.get);
  const progress = useSyncExternalStore(bmsScan.subscribe, bmsScan.get);
  const fetches = useSyncExternalStore(tableFetches.subscribe, tableFetches.get);
  const records = useSyncExternalStore(courseRecords.subscribe, courseRecords.get);
  const bmsTables = useBmsTables();
  const { tables } = bmsTables;
  const library = useBmsLibrary();
  const historyOf = (md5: string, sha256: string) => library?.histories.get(library.keyOf({ md5: md5 || null, sha256: sha256 || null }));
  const appRecords = useMemo(() => recordsOfRuns(runs), [runs]);

  const goTo = (next: Place, key: string | null = memory.at.get(placeKey(next)) ?? null) => {
    memory.place = next;
    setPlace(next);
    setSelected(key);
    setFilter('all');
    memory.filter = 'all';
    setProblem(null);
  };

  /** 成績を付けた譜面の一覧 */
  const withRecords = useMemo(() => (rows: Row[]) => rows.map((r) => {
    const md5 = r.song?.md5 ?? r.entry?.md5 ?? '';
    const sha256 = r.entry?.sha256 ?? '';
    const history = from === 'app' ? undefined : library?.histories.get(library.keyOf({ md5: md5 || null, sha256: sha256 || null }));
    const own = from === 'import' ? undefined : appRecords.get(md5);
    const imported = history && recordOfHistory(history);
    const rank = (x: typeof own) => (x ? Object.keys(LAMP_COLORS).indexOf(x.lamp) : -1);
    // 両方にあれば、ランプの上のほうを出す
    const record = (rank(own) > rank(imported) ? own : imported) ?? own ?? NO_RECORD;
    return { ...r, md5, record, favorite: favorites.has(md5 || sha256), radar: library?.analyses.get(md5)?.radar ?? null };
  }), [library, appRecords, from, favorites]);
  const mine = useMemo(() => withRecords(ownedRows(owned.values())), [owned, withRecords]);

  const edited = useSyncExternalStore(editedCharts.subscribe, editedCharts.get);
  const edits = useMemo(() => {
    const ids = new Set(edited.map((e) => `${e.id}.bms`));
    return mine.filter((r) => ids.has(r.song!.file.name));
  }, [edited, mine]);
  const folders = useMemo(() => {
    const now = Date.now();
    return foldersAt(place, tables, mine.length, edits.length, (id) => inFolder(mine, id, now).length);
  }, [place, tables, mine, edits]);
  const searching = words !== '' && folders !== null && place.kind !== 'dan';
  const courses = place.kind === 'courses' ? (tables.find((t) => t.source === place.source)?.courses ?? []) : null;

  /** 譜面の並ぶ場所なら、その一覧。フォルダの並ぶ場所で検索したときは、その下の全部から探す */
  const listed = useMemo(() => {
    const ownedOf = (e: TableEntry) => ownedEntry(e, owned);
    const fits = (r: Row) => (!ownedOnly || r.song !== undefined) && words.split(' ').every((w) => `${r.title} ${r.artist}`.toLowerCase().includes(w));
    const of = (source: string, level: string) => {
      const table = tables.find((t) => t.source === source);
      return table ? withRecords(tableRows(table, level, ownedOf).filter(fits)) : [];
    };
    if (place.kind === 'level') return of(place.source, place.level);
    if (place.kind === 'owned') return mine.filter(fits);
    if (place.kind === 'edits') return edits.filter(fits);
    if (place.kind === 'folder') return inFolder(mine, place.id, Date.now()).filter(fits);
    if (!searching) return [];
    if (place.kind === 'table') return of(place.source, '');
    const seen = new Set(mine.map((r) => r.md5));
    const others = tables.flatMap((t) => of(t.source, '')).filter((r) => r.md5 === '' || (!seen.has(r.md5) && seen.add(r.md5)));
    return [...mine.filter(fits), ...others];
  }, [place, tables, owned, mine, edits, ownedOnly, words, searching, withRecords]);
  const rows = useMemo(() => sortItems(inFolder(listed, filter, Date.now()), sort), [listed, filter, sort]);

  const inCourses = courses !== null;
  const showsRows = !inCourses && (folders === null || searching);
  /** 輪の最後に「ランダムに選ぶ」を置く。手元の譜面が2つ以上あるとき */
  const playable = showsRows ? rows.filter((r) => r.song) : [];
  const keys = showsRows ? [...rows.map((r) => r.key), ...(playable.length > 1 ? ['random'] : [])] : inCourses ? courses.map(courseKey) : [...folders!.map((n) => n.key), 'manage'];
  const at = Math.max(0, keys.indexOf(selected ?? ''));
  const pick = (key: string) => {
    memory.at.set(placeKey(place), key);
    setSelected(key);
    setProblem(null);
  };
  const row = showsRows ? rows[at] : undefined;
  const course = inCourses ? courses[at] : undefined;
  const entries = useMemo(() => (course ? courseEntries(course, tables) : []), [course, tables]);

  /** 取得を頼んだ譜面。別の譜面を選び直したら、終わっても勝手に始めない */
  const wantedRef = useRef<string | null>(null);
  useEffect(() => () => void (wantedRef.current = null), []);
  const here = keys[at] ?? null;
  useEffect(() => {
    if (wantedRef.current !== here) wantedRef.current = null;
  }, [here]);
  const say = (e: unknown) => setProblem(e instanceof Error ? e.message : String(e));
  const start = async (r: Row) => {
    wantedRef.current = r.key;
    try {
      const song = r.song ?? (await fetchEntry(r.entry!).catch(() => null));
      // 取得できなかった理由は、取得の欄に出ている
      if (!song || wantedRef.current !== r.key) return;
      if (onPick) return await onPick(song);
      const chart = await chartOfSong(song);
      if (wantedRef.current === r.key) onPlay(chart);
    } catch (e) {
      say(e);
    }
  };
  /** 足りない曲を取得してから、コースを始める */
  const startCourse = async (c: Course) => {
    const key = courseKey(c);
    wantedRef.current = key;
    try {
      const charts: ChartData[] = [];
      for (const entry of entries) {
        const song = ownedEntry(entry) ?? (await fetchEntry(entry).catch(() => null));
        if (!song || wantedRef.current !== key) return;
        charts.push(await chartOfSong(song));
      }
      if (wantedRef.current === key) onCourse(c, charts);
    } catch (e) {
      say(e);
    }
  };
  const favorite = (r: { md5: string; entry?: TableEntry }) => {
    const key = r.md5 || r.entry?.sha256;
    if (!key) return;
    const next = new Set(favorites);
    if (!next.delete(key)) next.add(key);
    setFavorites(next);
    saveFavorites(next);
  };
  const openLink = (url: string | undefined) => {
    if (url) void links().open(url).catch(say);
  };

  // 取得の途中で聞くこと。輪のバーとして並べ、同じ操作で答える（SEL-005）
  const asked = (row?.entry && !row.song ? [row.entry] : entries).map((entry) => ({ entry, f: fetches.get(keyOf(entry)) })).find(({ f }) => f && (f.state === 'drive' || f.state === 'choose' || f.state === 'failed'));
  const answers = useMemo((): { key: string; text: string; run: () => void }[] => {
    if (!asked?.f) return [];
    const { entry, f } = asked;
    const key = keyOf(entry);
    const close = { key: 'close', text: f.state === 'failed' ? '閉じる' : 'やめる', run: () => cancelFetch(key) };
    if (f.state === 'drive') return [{ key: 'yes', text: '読み込む（Google では大きすぎてウイルスを調べられません）', run: () => answerFetch(key, 'yes') }, { key: 'always', text: '今後も聞かずに読み込む', run: () => answerFetch(key, 'always') }, close];
    if (f.state === 'choose') return [...f.links.map((l) => ({ key: l.url, text: linkLabel(l), run: () => answerFetch(key, l) })), { key: 'none', text: 'この中にはない', run: () => answerFetch(key, null) }, close];
    return [
      { key: 'again', text: 'やり直す', run: () => (row ? void start(row) : course && void startCourse(course)) },
      ...f.links.map((l) => ({ key: l.url, text: `ブラウザで開く: ${l.text === '配布元のページ' ? l.text : linkLabel(l)}`, run: () => openLink(l.url) })),
      { key: 'search', text: 'ブラウザで検索する', run: () => openLink(searchUrl(entry)) },
      close,
    ];
    // start などは毎回作り直すが、中身は row と course で決まる
  }, [asked?.entry, asked?.f, row, course]);
  const [answerAt, setAnswerAt] = useState(0);
  const question = answers.length > 0 ? `${keyOf(asked!.entry)}-${asked!.f!.state}` : null;
  const [lastQuestion, setLastQuestion] = useState(question);
  if (lastQuestion !== question) {
    setLastQuestion(question);
    setAnswerAt(0);
  }

  const back = () => {
    if (query !== '') return setQuery('');
    const up = parentOf(place, root);
    if (!up) return;
    const name = place.kind === 'folder' ? place.id : place.kind === 'level' ? (place.level === '' ? 'all' : `level:${place.level}`) : place.kind === 'table' ? `table:${place.source}` : place.kind === 'courses' ? `courses:${place.source}` : place.kind;
    goTo(up, name);
  };
  const SORT_IDS = Object.keys(SORTS) as SortId[];
  const changeSort = (next: SortId) => {
    memory.sort = next;
    setSort(next);
  };
  const latest = row && runs.find((r) => r.source?.md5 === row.md5);
  const onKey = (lane: number) => {
    if (answers.length > 0) return lane % 2 === 1 ? answers[answerAt]?.run() : cancelFetch(keyOf(asked!.entry));
    if (lane === 2) return back();
    // すぐには始めず、選んだところで止まる
    if (here === 'random' && lane % 2 === 1) return pick(playable[Math.floor(Math.random() * playable.length)].key);
    if (lane === 4) return showsRows ? changeSort(SORT_IDS[(SORT_IDS.indexOf(sort) + 1) % SORT_IDS.length]) : back();
    if (lane === 6) return row && favorite(row);
    if (course) {
      if (lane === 5) return openLink(entries.find((e) => !ownedEntry(e, owned))?.url);
      return void startCourse(course);
    }
    if (row) {
      if (lane === 1) return void start(row);
      if (row.song) return lane === 3 ? setMode('practice') : latest && onOpenRun(latest);
      return openLink(lane === 5 ? row.entry?.url : lane === 7 ? row.entry?.urlDiff || row.entry?.url : searchUrl(row.entry!));
    }
    const node = folders?.[at];
    if (node && !inCourses) return goTo(node.to);
    if (!inCourses) setMode('manage');
  };

  // 難所の練習と、曲・表の管理では、ボタンを順に選ぶ操作にする
  useEffect(() => (mode === 'list' ? undefined : takeMenu({ turn: turnFocus, key: (lane) => pressFocus(lane, () => setMode('list')) })), [mode]);

  const bars = ((): Bar[] => {
    if (answers.length > 0) return answers.map((a) => ({ key: a.key, className: 'folder smart', body: <span className="wheel-title">{a.text}</span> }));
    if (showsRows) return [...rows.map((r): Bar => {
      const mark = r.entry && !r.song ? fetchMark(fetches.get(keyOf(r.entry))) || (r.entry.url || r.entry.urlDiff ? '未取得' : '入手先なし') : '';
      return {
        key: r.key, className: r.song ? '' : 'missing', color: LAMP_COLORS[r.record.lamp],
        body: <><span className="bms-level">{r.level || '-'}</span><span className="wheel-title">{r.favorite && '★ '}{r.title}</span>{mark && <span className="wheel-badge">{mark}</span>}<span className="wheel-badge">{r.record.lamp}</span></>,
      };
    }), ...(playable.length > 1 ? [{ key: 'random', className: 'folder smart', body: <span className="wheel-title">ランダムに選ぶ（{playable.length}）</span> }] : [])];
    if (courses) return courses.map((c) => {
      const record = records.get(courseKey(c));
      const has = courseEntries(c, tables).filter((e) => ownedEntry(e, owned)).length;
      return { key: courseKey(c), className: 'course', color: record?.passed ? LAMP_COLORS.CLEAR : record ? LAMP_COLORS.FAILED : undefined, body: <><span className="wheel-title">{c.name}</span>{has < c.charts.length && <span className="wheel-badge">手元 {has}/{c.charts.length}</span>}<span className="wheel-badge">{record ? (record.passed ? '合格' : '不合格') : '未挑戦'}</span></> };
    });
    return [
      ...folders!.map((n): Bar => ({ key: n.key, className: `folder ${n.smart ? 'smart' : ''}`, body: <><span className="wheel-title">{n.label}</span><span className="panel-sub">{n.count}</span></> })),
      { key: 'manage', className: 'folder', body: <span className="wheel-title">曲と難易度表を追加する・管理する</span> },
    ];
  })();

  // 皿で流している間は、詳しい計算をしない
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(here), 180);
    return () => window.clearTimeout(timer);
  }, [here]);

  const manage = (
    <div data-pad-scope className="home-stack">
      <button className="btn" onClick={() => setMode('list')}>← 選曲へ戻る（2鍵）</button>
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
      <BmsTablePanel {...bmsTables} />
      <SongLinkPanel />
      <StoredSongList />
      <BmsPlayImport playCount={library?.plays.length ?? 0} />
    </div>
  );
  if (mode === 'manage') return <div className="panel"><div className="panel-header"><h2 className="panel-title">曲と難易度表</h2></div>{manage}</div>;

  const empty = keys.length === 0;
  return (
    <div className="panel bms-select">
      <section className="bms-left">
        <div className="bms-tools">
          <input type="search" className="text-input" value={query} placeholder="曲名・アーティストで検索" aria-label="曲名・アーティストで検索" onChange={(e) => setQuery(e.target.value)} />
          {showsRows && (
            <>
              <select className="select-input" aria-label="並び" value={sort} onChange={(e) => changeSort(e.target.value as SortId)}>
                {Object.entries(SORTS).map(([id, label]) => <option key={id} value={id}>並び: {label}</option>)}
              </select>
              <select className="select-input" aria-label="成績" value={from} onChange={(e) => setFrom(e.target.value as typeof from)}>
                <option value="both">成績: よいほう</option>
                <option value="import">成績: BMSプレイヤーから取り込んだもの</option>
                <option value="app">成績: このアプリで遊んだもの</option>
              </select>
              <label className="panel-sub"><input type="checkbox" checked={ownedOnly} onChange={(e) => setOwnedOnly(e.target.checked)} /> 手元にある譜面だけ</label>
              <button className="btn btn-sm" onClick={() => setShare(share === 'lamp' ? 'dj' : 'lamp')}>内訳: {share === 'lamp' ? 'ランプ' : 'スコアランク'}</button>
            </>
          )}
        </div>
        {progress && <span className="panel-sub" role="status">{progress}</span>}
        {showsRows && <LampBar shares={distribution(listed, share)} active={filter} onPick={(id) => {
          memory.filter = id;
          setFilter(id);
        }} />}
        {problem && <div className="error-text" role="alert">{problem}</div>}
        {onPick && <p className="panel-sub">譜面を作る曲を選んでください。1鍵か Enter で、選んだ譜面から作り始めます。難易度表の曲は、持っていなくても取得して使えます。</p>}
        {row && (row.song ? (
          settled === row.key || mode === 'practice' ? <BmsDetailPanel key={row.song.md5} song={row.song} history={historyOf(row.song.md5, '')} runs={runs.filter((r) => r.source?.md5 === row.md5)} onPlay={onPick ? () => void start(row) : onPlay} playLabel={onPick ? 'この譜面から作り始める（1鍵）' : undefined} onOpenRun={onOpenRun} practice={mode === 'practice'} onPractice={(open) => setMode(open ? 'practice' : 'list')} /> : <div className="bms-detail"><h2 className="bms-title">{row.title}</h2><span className="panel-sub">{row.artist}</span></div>
        ) : <MissingPanel entry={row.entry!} history={historyOf(row.entry!.md5, row.entry!.sha256)} onFetch={() => void start(row)} />)}
        {row && <button className="btn btn-sm" aria-pressed={row.favorite} onClick={() => favorite(row)}>{row.favorite ? '★ お気に入りから外す' : '☆ お気に入りに入れる'}（6鍵）</button>}
        {course && <CoursePanel course={course} entries={entries} owned={(e) => ownedEntry(e, owned) !== undefined} record={records.get(courseKey(course))} onStart={() => void startCourse(course)} />}
        {!showsRows && !inCourses && (
          <div className="panel-sub">
            {top === 'dan'
              ? folders!.length > 0 ? '難易度表に入っている段位コースです。コースを選ぶと、4曲をゲージを引き継いで続けて遊びます。' : '読み込んだ難易度表に、段位コースがありません。「曲と難易度表を追加する・管理する」から、段位のある表（NEW GENERATION 通常・発狂難易度表など）を選んでください。'
              : '難易度表の譜面は、持っていなくても、選ぶとリンクから取得して遊べます。ファイルを端末の外に送るのは、アリーナであなたが曲を選んだときに、その曲を対戦相手へ渡すときだけです。'}
          </div>
        )}
      </section>
      <section className="bms-right">
        <div className="inline-row">
          {parentOf(place, root) && <button className="btn btn-sm" onClick={back}>← 戻る</button>}
          <strong>{answers.length > 0 ? `「${asked!.entry.title}」${asked!.f!.state === 'failed' ? `を取得できませんでした: ${asked!.f!.text}` : asked!.f!.state === 'choose' ? 'の書庫を選んでください' : ''}` : searching ? `「${query}」の検索` : labelOf(place, tables)}</strong>
          <span className="panel-sub">{empty ? 0 : at + 1} / {keys.length}</span>
        </div>
        {empty ? <p className="panel-sub">ここに入る譜面はありません。</p> : null}
        <BarWheel
          bars={bars}
          at={answers.length > 0 ? Math.min(answerAt, answers.length - 1) : at}
          onAt={(i) => (answers.length > 0 ? setAnswerAt(i) : keys[i] !== undefined && pick(keys[i]))}
          onKey={onKey}
          list={question ?? `${placeKey(place)}|${searching}`}
          label={labelOf(place, tables)}
          active={mode === 'list'}
          hint={answers.length > 0 ? '皿 選ぶ　白鍵 決める　黒鍵 やめる'
            : course ? '皿 選ぶ　白鍵 はじめる　5鍵 足りない曲の配布ページ　2鍵 戻る　START・SELECT オプション'
              : row ? (row.song ? '皿 選ぶ　1鍵 はじめる　3鍵 難所の練習　5・7鍵 記録とリプレイ　4鍵 並び　6鍵 お気に入り　2鍵 戻る　START・SELECT オプション' : '皿 選ぶ　1鍵 取得して遊ぶ　3鍵 検索　5鍵 曲の配布ページ　7鍵 差分の配布ページ　4鍵 並び　2鍵 戻る')
                : '皿 選ぶ　白鍵 開く　黒鍵 戻る　START・SELECT オプション'}
        />
        {course && <p className="panel-sub">{constraintText(course)}</p>}
      </section>
    </div>
  );
}
