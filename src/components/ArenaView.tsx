import { useMemo, useState, useSyncExternalStore } from 'react';
import { addBmsFiles, bmsSongs, loadOwnChart } from '../bmsSongs';
import { ARENA_PLACEMENTS, HASH_PREFIX, MAX_PLAYERS } from '../engine/arena/protocol';
import type { ArenaChart, RoomChart } from '../engine/arena/protocol';
import type { BmsSong } from '../engine/bms/bmsFile';
import { storageKey } from '../engine/identity';
import type { PlacementOption, PlaySettings, SavedChartItem } from '../engine/types';
import { cleanName, loadProfile, saveProfile } from '../engine/versus/profile';
import type { Arena } from '../useArena';
import { StandingsTable } from './ArenaStandings';
import { PLACEMENT_LABELS } from './placementOptions';

const SERVER_KEY = storageKey('arena-server');
const DEFAULT_SERVER = (import.meta.env.VITE_ARENA_URL as string | undefined) ?? 'localhost:8787';
const GAUGES = { normal: 'NORMAL', hard: 'HARD', 'ex-hard': 'EX-HARD' } as const;
const TIMINGS = { easy: 'EASY', normal: 'NORMAL', hard: 'HARD' } as const;
const SHOWN = 50;

export type ArenaSpec = Omit<ArenaChart, 'chartHash'>;

interface ArenaViewProps {
  arena: Arena;
  /** 今のトレーニング画面の譜面 */
  current: ArenaSpec;
  savedCharts: SavedChartItem[];
  settings: PlaySettings;
}

function Entrance({ arena: { client, state } }: { arena: Arena }) {
  const [server, setServer] = useState(() => localStorage.getItem(SERVER_KEY) ?? DEFAULT_SERVER);
  const [player, setPlayer] = useState(loadProfile);
  const [code, setCode] = useState('');
  const name = cleanName(player.name);
  const enter = (room: string) => {
    saveProfile({ ...player, name });
    try {
      localStorage.setItem(SERVER_KEY, server);
    } catch {
      // 覚えられなくても、つなぐことはできる
    }
    client.connect(server, room, name);
  };
  const busy = state.status === 'connecting';
  return (
    <>
      <p className="panel-sub">部屋主が選んだ譜面を、全員が同じ時刻に始めて EX スコアを競います。BMS は、持っていない人にだけ譜面の中身（ノーツの並び）が届きます。生成した譜面は、全員が手元で同じものを作ります。</p>
      <div className="bms-tools">
        <label className="panel-sub">名前 <input type="text" maxLength={24} value={player.name} onChange={(e) => setPlayer({ ...player, name: e.target.value })} /></label>
        <label className="panel-sub">中継サーバー <input type="text" value={server} onChange={(e) => setServer(e.target.value)} /></label>
      </div>
      <div className="bms-tools">
        <button className="btn btn-sm btn-primary" disabled={busy || !name} onClick={() => enter('')}>部屋を作る</button>
        <label className="panel-sub">部屋番号 <input type="text" maxLength={6} size={8} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} /></label>
        <button className="btn btn-sm" disabled={busy || !name || code.length !== 6} onClick={() => enter(code)}>入る</button>
        {busy && <span className="panel-sub">つないでいます…</span>}
        {!name && <span className="panel-sub">名前を入れると、部屋を作れます</span>}
      </div>
    </>
  );
}

const CHART_NOTES = {
  none: '',
  loading: '譜面を用意しています…',
  own: '手元の譜面を使います',
  received: '譜面を持っていないので、部屋から受け取りました（保存はせず、部屋を出ると消えます）',
  failed: 'この譜面を用意できませんでした',
} as const;

function ChartLine({ chart, status }: { chart: RoomChart; status: keyof typeof CHART_NOTES }) {
  const { source } = chart;
  return (
    <div>
      {source.kind === 'bms' ? (
        <><span className="bms-level">{source.level || 'BMS'}</span> <strong>{source.title}</strong> <span className="panel-sub">{source.artist}</span></>
      ) : (
        <>生成した譜面 Lv.{source.config.level} ／ {source.config.bpm} BPM ／ {source.config.measures} 小節 <span className="panel-sub">Seed {source.config.seed}</span></>
      )}
      <div className="panel-sub">
        ゲージ {GAUGES[chart.gaugeType]} ／ 判定 {TIMINGS[chart.judgeTiming]}{source.kind === 'bms' && ` ／ ${CHART_NOTES[status]}`}
      </div>
    </div>
  );
}

/** 手元の BMS から対戦する譜面を選ぶ */
function BmsPicker({ shared, onPick }: { shared: readonly string[]; onPick: (song: BmsSong) => void }) {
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
        <label className="btn btn-sm">
          フォルダを読み込む
          <input type="file" hidden ref={(el) => el?.setAttribute('webkitdirectory', '')} onChange={(e) => void addBmsFiles([...(e.target.files ?? [])])} />
        </label>
        {songs.size > 0 && <input type="search" value={query} placeholder="曲名・アーティスト" aria-label="曲名・アーティストで絞り込み" onChange={(e) => setQuery(e.target.value)} />}
        {common.size > 0 && <label className="panel-sub"><input type="checkbox" checked={sharedOnly} onChange={(e) => setSharedOnly(e.target.checked)} /> 全員が持っている譜面だけ</label>}
      </div>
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

export function ArenaView({ arena, current, savedCharts, settings }: ArenaViewProps) {
  const { client, state } = arena;
  const { room, myId } = state;
  const [placement, setPlacement] = useState<PlacementOption>(ARENA_PLACEMENTS.includes(settings.placement) ? settings.placement : 'regular');
  const [problem, setProblem] = useState<string | null>(null);
  const songs = useSyncExternalStore(bmsSongs.subscribe, bmsSongs.get);

  const attempt = (task: () => void) => {
    setProblem(null);
    try {
      task();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
  };
  const me = room?.players.find((p) => p.id === myId);
  const isHost = room?.hostId === myId;
  const everyoneReady = room?.players.every((p) => p.state === 'ready');
  const chart = room?.chart;
  const { chartStatus } = state;
  const usable = chartStatus === 'own' || chartStatus === 'received';
  const propose = (spec: ArenaSpec) => attempt(() => client.proposeChart(spec));
  const proposeBms = async (song: BmsSong) => {
    setProblem(null);
    try {
      const data = await loadOwnChart(song.md5);
      if (!data) throw new Error('この譜面を読めません');
      const { md5, title, artist, level } = song;
      client.proposeChart({ ...current, source: { kind: 'bms', md5, title, artist, level } }, data);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="panel">
      <div className="panel-header">
        <span>アリーナ</span>
        {room && <span className="panel-sub">{state.rttMs !== null && `通信の往復 ${Math.round(state.rttMs)}ms／開始のずれ 最大 ${Math.ceil(state.clockErrorMs!)}ms`}</span>}
      </div>
      {(problem ?? state.error) && <div className="error-text" role="alert">{problem ?? state.error}</div>}
      {!room ? (
        <Entrance arena={arena} />
      ) : (
        <>
          <div className="bms-tools">
            <span>部屋番号 <strong className="arena-code">{room.code}</strong></span>
            <span className="panel-sub">{room.players.length} / {MAX_PLAYERS} 人</span>
            <button className="btn btn-sm" onClick={() => client.disconnect()}>部屋を出る</button>
          </div>

          {room.phase !== 'lobby' ? (
            <>
              <h3 className="folder-heading">{room.phase === 'result' ? '結果' : '対戦中'}</h3>
              <StandingsTable room={room} myId={myId} />
              <p className="panel-sub">成績は、サーバーが打鍵から採点し直して確かめたものです。確かめられない成績には、順位を付けません。</p>
              {room.phase === 'result' && (isHost ? <button className="btn btn-sm btn-primary" onClick={() => client.send({ type: 'lobby' })}>次の対戦へ</button> : <p className="panel-sub">部屋主が次の対戦へ進めるのを待っています。</p>)}
            </>
          ) : (
            <>
              <ul className="weak-retry">
                {room.players.map((p) => (
                  <li key={p.id}>
                    {p.name}{p.id === room.hostId && '（部屋主）'}{p.id === myId && '（あなた）'} — {p.state === 'ready' ? `準備完了${p.placement ? `（${PLACEMENT_LABELS[p.placement]}）` : ''}` : '準備中'}
                  </li>
                ))}
              </ul>
              <h3 className="folder-heading">対戦する譜面</h3>
              {chart ? (
                <ChartLine chart={chart} status={chartStatus} />
              ) : (
                <p className="panel-sub">{isHost ? '下から譜面を選んでください。' : '部屋主が譜面を選ぶのを待っています。'}</p>
              )}
              {isHost && (
                <div className="bms-tools">
                  <button className="btn btn-sm" onClick={() => propose(current)}>今のトレーニング設定の譜面にする</button>
                  {savedCharts.length > 0 && (
                    <select
                      value=""
                      aria-label="保存した譜面から選ぶ"
                      onChange={(e) => {
                        const item = savedCharts.find((c) => c.id === e.target.value);
                        if (item) propose({ ...current, source: { kind: 'generated', config: item.config } });
                      }}
                    >
                      <option value="">保存した譜面から選ぶ…</option>
                      {savedCharts.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                    </select>
                  )}
                </div>
              )}
              {isHost && <BmsPicker shared={room.library.shared} onPick={(song) => void proposeBms(song)} />}
              <div className="bms-tools" role="group" aria-label="自分の配置">
                <span className="panel-sub">自分の配置</span>
                {ARENA_PLACEMENTS.map((p) => (
                  <button key={p} className={`pill ${p === placement ? 'active' : ''}`} aria-pressed={p === placement} disabled={me?.state === 'ready'} onClick={() => setPlacement(p)}>{PLACEMENT_LABELS[p]}</button>
                ))}
              </div>
              <p className="panel-sub">同じ配置を選んだ人どうしは、RANDOM や S-RAN でも同じ並びになります。並びは部屋が対戦ごとに決めます。アシスト扱いになる配置（H-RAN、ALL-SCR、皿抜きなど）は選べません。</p>
              <div className="bms-tools">
                <button className="btn btn-sm btn-primary" disabled={!usable} onClick={() => attempt(() => client.ready(me?.state !== 'ready', placement))}>
                  {me?.state === 'ready' ? '準備を取り消す' : '準備完了'}
                </button>
                {isHost && <button className="btn btn-sm btn-primary" disabled={!everyoneReady} onClick={() => client.send({ type: 'start' })}>対戦を始める</button>}
              </div>
              <p className="panel-sub">始まると、ゲージ・判定幅は部屋の設定に、速度は等倍に変わります。途中で止めたり、別のタブに移ったりすると棄権になります。</p>

              <details>
                <summary>全員が持っている BMS を探す</summary>
                <p className="panel-sub">
                  読み込んだフォルダの譜面のハッシュ（曲名は含みません）を部屋に知らせます。持っていない譜面でも対戦できるので、しなくてもかまいません。
                </p>
                <div className="bms-tools">
                  <button className="btn btn-sm" disabled={songs.size === 0} onClick={() => client.send({ type: 'library', hashes: [...songs.keys()].map((h) => h.slice(0, HASH_PREFIX)) })}>所持譜面を知らせる（{songs.size}）</button>
                  <span className="panel-sub">{room.library.players} 人が知らせていて、共通は {room.library.count} 譜面</span>
                </div>
              </details>
            </>
          )}
        </>
      )}
    </div>
  );
}
