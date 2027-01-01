import { useDeferredValue, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { turnFocus, pressFocus } from '../app/focusNav';
import type { Guide } from '../app/keyGuide';
import { TOOL_GUIDE } from '../app/keyGuide';
import { bmsScan, bmsSongs, sourceOfSong } from '../bmsSongs';
import { editedCharts } from '../editedSongs';
import { courseRecords } from '../courseRecords';
import { bmsToChart, readBmsChart } from '../engine/bms/bmsChart';
import type { BmsSong } from '../engine/bms/bmsFile';
import type { TableEntry } from '../engine/bms/difficultyTable';
import { NO_RECORD, SORTS, distribution, inFolder, recordOfHistory, recordsOfRuns, sortItems } from '../engine/bms/selectList';
import type { FolderId, SortId } from '../engine/bms/selectList';
import { courseEntries, foldersAt, labelOf, ownedRows, parentOf, placeKey, tableRows } from '../engine/bms/selectTree';
import type { Place, Row } from '../engine/bms/selectTree';
import { linkLabel } from '../engine/bms/songLink';
import { courseKey } from '../engine/course';
import type { Course } from '../engine/course';
import { askAbility } from '../engine/ability/client';
import type { FolderItem } from '../engine/ability/folders';
import { difficultyLabel } from '../engine/ability/difficulty';
import { loadRivals } from '../engine/versus/rivalStore';
import type { RivalCard } from '../engine/versus/rivalCard';
import { storageKey } from '../engine/identity';
import type { RunRecord } from '../engine/runTypes';
import type { ChartData, PlaySettings } from '../engine/types';
import { takeMenu } from '../menuInput';
import { links } from '../platform/links';
import { storage } from '../platform/storage';
import { answerFetch, cancelFetch, fetchEntry, fetchMark, keyOf, ownedEntry, percentOf, searchUrl, tableFetches } from '../tableSongs';
import { useBmsLibrary, useLibraryStatus } from '../useBmsLibrary';
import { BarWheel } from './BarWheel';
import type { Bar } from './BarWheel';
import { BmsDetailPanel, MissingPanel } from './BmsDetail';
import { useBmsTables } from './BmsTablePanel';
import { CoursePanel } from './CoursePanel';
import { SongCard } from './SongCard';
import type { RivalBest } from './SongCard';
import { GameFrame } from './game/GameFrame';
import { LAMP_COLORS, LampBar } from './LampBar';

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
  /** 区間の繰り返しなどを使う、練習の画面で開く */
  onPractice: (chart: ChartData) => void;
  /** 渡すと、遊ぶ代わりに、選んだ譜面を渡す（譜面創作モード） */
  pick?: { title: string; info: string; run: (song: BmsSong) => Promise<void>; /** 選んでいた場所を、ほかと分けて覚える名前 */ memory?: string; /** 選んだ曲を取得している間の知らせ。null なら終わり */ onWait?: (title: string | null, percent: number) => void };
  settings: PlaySettings;
  onCourse: (course: Course, charts: ChartData[]) => void;
  /** このアプリで通しで遊んだ BMS */
  runs: readonly RunRecord[];
  onOpenRun: (record: RunRecord) => void;
  /** 曲と難易度表を追加する画面へ */
  onLibrary: () => void;
  /** いちばん上の階層から、さらに戻る */
  onExit: () => void;
}

/** フォルダを選んでいる間に出す説明 */
const PLACE_TEXT: Partial<Record<Place['kind'], string>> = {
  owned: '登録したフォルダの曲と、リンクから取得した曲です。',
  edits: '譜面創作モードで作った譜面です。',
  picks: 'プレイ記録から、今遊ぶとよい譜面を選びます。持っていない譜面も、選ぶと取得して遊べます。',
  folders: '手元の譜面を、成績・最近遊んだ順・特徴で分けたフォルダです。',
  table: '持っていない譜面も、選ぶとリンクから取得して遊べます。',
  courses: 'コースを選ぶと、4曲をゲージを引き継いで続けて遊びます。',
};
const PICK_TEXT = { fifty: '今遊んだら、ランプを更新できる見込みが 45〜85% の譜面です。', recover: '今なら 85% より高い見込みで取れるのに、90日以上そのままの譜面です。' };
const OPTIONS: Guide = { keys: 'START・SELECT', text: 'オプション' };

/** BMS の選曲画面。輪のバー列と階層で選ぶ（docs/specs/controls.md の SEL）。譜面は端末の中だけで読み、どこにも送らない */
export function BmsSelectView({ top = 'root', onPlay, onPractice, pick: picking, settings, onCourse, runs, onOpenRun, onLibrary, onExit }: BmsSelectViewProps) {
  const root = useMemo((): Place => ({ kind: top }), [top]);
  const [memory] = useState((): Memory => {
    const known = memories.get(picking ? (picking.memory ?? 'edit') : top) ?? { place: root, at: new Map(), sort: 'default', filter: 'all' };
    memories.set(picking ? (picking.memory ?? 'edit') : top, known);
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
  const [mode, setMode] = useState<'list' | 'practice'>('list');
  const [problem, setProblem] = useState<string | null>(null);

  const owned = useSyncExternalStore(bmsSongs.subscribe, bmsSongs.get);
  const progress = useSyncExternalStore(bmsScan.subscribe, bmsScan.get);
  const fetches = useSyncExternalStore(tableFetches.subscribe, tableFetches.get);
  const records = useSyncExternalStore(courseRecords.subscribe, courseRecords.get);
  const { tables } = useBmsTables();
  const { revision } = useLibraryStatus();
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
  // おすすめは、開いたときに選ぶ。計算は裏で進む
  const [picks, setPicks] = useState<{ id: string; items: readonly FolderItem[] } | null>(null);
  const pickId = place.kind === 'pick' ? place.id : null;
  useEffect(() => {
    if (!pickId) return;
    let alive = true;
    askAbility(pickId, { includeMissing: true }, revision, 'bms').then((items) => alive && setPicks({ id: pickId, items }), (e: Error) => alive && setProblem(e.message));
    return () => {
      alive = false;
    };
  }, [pickId, revision]);
  const why = useMemo(() => new Map(picks?.items.map((i) => [i.chart.key, i])), [picks]);

  const [rivals, setRivals] = useState<readonly RivalCard[]>([]);
  useEffect(() => void loadRivals().then(setRivals, () => undefined), []);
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
    if (place.kind === 'pick') {
      const all = tables.flatMap((t) => t.entries.map((entry) => ({ t, entry })));
      return withRecords((picks?.id === place.id ? picks.items : []).flatMap(({ chart: c }): Row[] => {
        const found = all.find(({ entry: e }) => (c.md5 !== '' && e.md5 === c.md5) || (c.sha256 !== '' && e.sha256 === c.sha256));
        const song = owned.get(c.md5);
        return found || song ? [{ key: c.key, level: c.features.levelLabel ?? `≒${difficultyLabel(c.features.difficulty)}`, title: c.title, artist: c.artist, song, entry: found?.entry }] : [];
      }).filter(fits));
    }
    if (!searching) return [];
    if (place.kind === 'table') return of(place.source, '');
    const seen = new Set(mine.map((r) => r.md5));
    const others = tables.flatMap((t) => of(t.source, '')).filter((r) => r.md5 === '' || (!seen.has(r.md5) && seen.add(r.md5)));
    return [...mine.filter(fits), ...others];
  }, [place, tables, owned, mine, edits, ownedOnly, words, searching, withRecords, picks]);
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
  // 取得している曲を、部屋の人に知らせる
  const waiting = picking?.onWait && row?.entry && !row.song ? fetches.get(keyOf(row.entry)) : undefined;
  const waitTitle = waiting && waiting.state !== 'failed' ? row!.title : null;
  const waitPercent = (waiting && percentOf(waiting)) ?? 0;
  const tell = useEffectEvent((title: string | null, percent: number) => picking?.onWait?.(title, percent));
  useEffect(() => {
    if (waitTitle === null) return;
    // 送りすぎないよう、少し待ってまとめる
    const timer = window.setTimeout(() => tell(waitTitle, waitPercent), 300);
    return () => window.clearTimeout(timer);
  }, [waitTitle, waitPercent]);
  useEffect(() => (waitTitle === null ? undefined : () => tell(null, 0)), [waitTitle]);
  const say = (e: unknown) => setProblem(e instanceof Error ? e.message : String(e));
  const start = async (r: Row) => {
    wantedRef.current = r.key;
    try {
      const song = r.song ?? (await fetchEntry(r.entry!).catch(() => null));
      // 取得できなかった理由は、取得の欄に出ている
      if (!song || wantedRef.current !== r.key) return;
      if (picking) return await picking.run(song);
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
    if (!up) return onExit();
    const name = place.kind === 'folder' || place.kind === 'pick' ? place.id : place.kind === 'level' ? (place.level === '' ? 'all' : `level:${place.level}`) : place.kind === 'table' ? `table:${place.source}` : place.kind === 'courses' ? `courses:${place.source}` : place.kind;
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
    const open = folders?.[at];
    if (open && !inCourses) return goTo(open.to);
    if (!inCourses) onLibrary();
  };

  // くわしいページでは、ボタンを順に選ぶ操作にする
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
      ...folders!.map((n): Bar => ({ key: n.key, className: `folder ${n.smart ? 'smart' : ''}`, body: <><span className="wheel-title">{n.label}</span>{n.count !== null && <span className="wheel-badge">{n.count}</span>}</> })),
      { key: 'manage', className: 'folder', body: <span className="wheel-title">曲と難易度表を追加する・管理する</span> },
    ];
  })();

  // 皿で流している間は、詳しい計算をしない
  const [settled, setSettled] = useState<string | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(here), 180);
    return () => window.clearTimeout(timer);
  }, [here]);

  const node = !showsRows && !inCourses ? folders?.[at] : undefined;
  /** 選んでいるフォルダの中身の内訳。選び終えてから数える */
  const inside = useMemo(() => {
    if (!node || settled !== node.key) return null;
    const { to } = node;
    const ownedOf = (e: TableEntry) => ownedEntry(e, owned);
    const table = 'source' in to ? tables.find((t) => t.source === to.source) : undefined;
    if (to.kind === 'owned') return mine;
    if (to.kind === 'edits') return edits;
    if (to.kind === 'folder') return inFolder(mine, to.id, Date.now());
    if (table && (to.kind === 'table' || to.kind === 'level')) return withRecords(tableRows(table, to.kind === 'level' ? to.level : '', ownedOf));
    return null;
  }, [node, settled, mine, edits, tables, owned, withRecords]);
  const rivalsOf = (md5: string, sha256: string): RivalBest[] => rivals.flatMap((c) => {
    const found = c.records.find((x) => (md5 !== '' && x.md5 === md5) || (sha256 !== '' && x.sha256 === sha256));
    return found ? [{ name: c.name, lamp: found.lamp, exScore: found.exScore, bp: found.bp }] : [];
  }).slice(0, 3);

  const asking = answers.length > 0 ? asked! : null;
  const where = searching ? `「${query}」の検索` : labelOf(place, tables);
  const title = picking?.title ?? (top === 'dan' ? 'DAN COURSE' : 'MUSIC SELECT');

  if (mode === 'practice' && row?.song) {
    return (
      <GameFrame title={title} info={`${row.title} のくわしい情報と練習`} guide={TOOL_GUIDE} onBack={() => setMode('list')} tool>
        <div data-pad-scope>
          <BmsDetailPanel song={row.song} history={historyOf(row.song.md5, '')} runs={runs.filter((r) => r.source?.md5 === row.md5)} onPlay={onPlay} onPractice={onPractice} onOpenRun={onOpenRun} />
        </div>
      </GameFrame>
    );
  }

  const guide: Guide[] = asking ? [{ keys: '皿', text: '選ぶ' }, { keys: '白鍵', text: '決める' }, { keys: '黒鍵', text: 'やめる' }]
    : course ? [{ keys: '皿', text: '選ぶ' }, { keys: '白鍵', text: 'はじめる' }, { keys: '5鍵', text: '足りない曲の配布ページ' }, { keys: '黒鍵', text: '戻る' }, OPTIONS]
      : row ? (row.song
        ? [{ keys: '皿', text: '選ぶ' }, { keys: '1鍵', text: picking ? 'この譜面から作る' : 'はじめる' }, { keys: '2鍵', text: '戻る' }, { keys: '3鍵', text: 'くわしく・練習' }, { keys: '4鍵', text: '並び' }, { keys: '5・7鍵', text: '記録とリプレイ' }, { keys: '6鍵', text: 'お気に入り' }, OPTIONS]
        : [{ keys: '皿', text: '選ぶ' }, { keys: '1鍵', text: picking ? '取得して作る' : '取得して遊ぶ' }, { keys: '2鍵', text: '戻る' }, { keys: '3鍵', text: '検索' }, { keys: '4鍵', text: '並び' }, { keys: '5鍵', text: '曲の配布ページ' }, { keys: '7鍵', text: '差分の配布ページ' }, OPTIONS])
        : [{ keys: '皿', text: '選ぶ' }, { keys: '白鍵', text: '開く' }, { keys: '黒鍵', text: '戻る' }, OPTIONS];
  const empty = keys.length === 0;
  const recommended = row && place.kind === 'pick' ? why.get(row.key) : undefined;

  return (
    <GameFrame
      title={title}
      info={picking && place.kind === 'root' ? picking.info : where}
      aside={<>{progress && <span role="status">{progress}　</span>}<b>{empty ? 0 : at + 1}</b> / {keys.length}</>}
      guide={guide}
      onBack={back}
      className="select"
    >
      <section className="select-info">
        {asking && (
          <div className="select-ask" role="status">
            <strong>{asking.entry.title}</strong>
            <p>{asking.f!.state === 'failed' ? `取得できませんでした。${asking.f!.text}` : asking.f!.state === 'choose' ? '配布ページに、書庫がいくつもあります。どれを使うか選んでください。' : 'Google Drive が、大きすぎてウイルスを調べられないと知らせています。'}</p>
          </div>
        )}
        {!asking && problem && <div className="error-text" role="alert">{problem}</div>}
        {!asking && row && (
          <SongCard
            key={row.key}
            row={row}
            settled={settled === row.key}
            rivals={rivalsOf(row.md5, row.entry?.sha256 ?? '')}
            note={recommended && `${recommended.why}（${recommended.lamp} の見込み ${Math.round(recommended.chance * 100)}%）`}
            preview={settings.previewEnabled}
          />
        )}
        {!asking && row && !row.song && <MissingPanel entry={row.entry!} onFetch={() => void start(row)} />}
        {course && <CoursePanel course={course} entries={entries} owned={(e) => ownedEntry(e, owned) !== undefined} record={records.get(courseKey(course))} />}
        {node && (
          <div className="folder-card">
            <h2>{node.label}</h2>
            <p>{node.to.kind === 'pick' ? PICK_TEXT[node.to.id] : (PLACE_TEXT[node.to.kind] ?? '')}</p>
            {inside && (
              <>
                <dl className="facts">
                  <div><dt>譜面</dt><dd>{inside.length}</dd></div>
                  <div><dt>手元</dt><dd>{inside.filter((r) => r.song).length}</dd></div>
                  <div><dt>遊んだ</dt><dd>{inside.filter((r) => r.record.lamp !== 'NO PLAY').length}</dd></div>
                </dl>
                <LampBar shares={distribution(inside, share)} active="all" />
              </>
            )}
          </div>
        )}
        {here === 'manage' && !showsRows && (
          <div className="folder-card">
            <h2>曲と難易度表</h2>
            <p>曲のフォルダを登録し、難易度表を選びます。ファイルを端末の外に送るのは、アリーナであなたが選んだ曲を、対戦相手へ渡すときだけです。</p>
            {top === 'dan' && folders?.length === 0 && <p>読み込んだ難易度表に、段位コースがありません。段位のある表（NEW GENERATION 通常・発狂難易度表など）を選んでください。</p>}
          </div>
        )}
        {here === 'random' && <div className="folder-card"><h2>ランダムに選ぶ</h2><p>この一覧の、手元にある {playable.length} 譜面から1つ選んで止まります。すぐには始まりません。</p></div>}
        {empty && <p className="select-empty">{place.kind === 'pick' && picks?.id !== place.id ? '選んでいます…' : 'ここに入る譜面はありません。'}</p>}
        {showsRows && !asking && <LampBar shares={distribution(listed, share)} active={filter} onPick={(id) => {
          memory.filter = id;
          setFilter(id);
        }} />}
      </section>
      <section className="select-list">
        <div className="select-tools">
          <input type="search" value={query} placeholder="曲名・アーティストで検索" aria-label="曲名・アーティストで検索" onChange={(e) => setQuery(e.target.value)} />
          {showsRows && (
            <>
              <select aria-label="並び" value={sort} onChange={(e) => changeSort(e.target.value as SortId)}>
                {Object.entries(SORTS).map(([id, label]) => <option key={id} value={id}>並び: {label}</option>)}
              </select>
              <select aria-label="成績" value={from} onChange={(e) => setFrom(e.target.value as typeof from)}>
                <option value="both">成績: よいほう</option>
                <option value="import">成績: 取り込んだもの</option>
                <option value="app">成績: このアプリ</option>
              </select>
              <label><input type="checkbox" checked={ownedOnly} onChange={(e) => setOwnedOnly(e.target.checked)} />手元だけ</label>
              <button onClick={() => setShare(share === 'lamp' ? 'dj' : 'lamp')}>内訳: {share === 'lamp' ? 'ランプ' : 'ランク'}</button>
            </>
          )}
        </div>
        <BarWheel
          bars={bars}
          at={asking ? Math.min(answerAt, answers.length - 1) : at}
          onAt={(i) => (asking ? setAnswerAt(i) : keys[i] !== undefined && pick(keys[i]))}
          onKey={onKey}
          list={question ?? `${placeKey(place)}|${searching}`}
          label={where}
          active={mode === 'list'}
          once={asking !== null}
        />
      </section>
    </GameFrame>
  );
}
