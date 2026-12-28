import { useMemo, useState } from 'react';
import { askAbility } from '../engine/ability/client';
import { MAX_PLAYERS } from '../engine/arena/protocol';
import type { ArenaChart } from '../engine/arena/protocol';
import { storageKey } from '../engine/identity';
import type { PlaySettings, SavedChartItem } from '../engine/types';
import { cleanName, loadProfile, saveProfile } from '../engine/versus/profile';
import type { Arena } from '../useArena';
import { useLibraryStatus } from '../useBmsLibrary';
import { StandingsTable } from './ArenaStandings';
import { PLACEMENT_OPTIONS } from './placementOptions';

const SERVER_KEY = storageKey('arena-server');
const DEFAULT_SERVER = (import.meta.env.VITE_ARENA_URL as string | undefined) ?? 'localhost:8787';
const GAUGES = { normal: 'NORMAL', hard: 'HARD', 'ex-hard': 'EX-HARD' } as const;
const TIMINGS = { easy: 'EASY', normal: 'NORMAL', hard: 'HARD' } as const;
const SHOWN = 50;

type Owned = { hash: string; title: string; level: string };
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
      <p className="panel-sub">同じ設定と Seed から、全員がまったく同じ譜面を手元で作り、同じ時刻に始めます。曲のファイルは要りません。判定は各自の端末で行い、点数とゲージだけをやり取りします。</p>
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

export function ArenaView({ arena, current, savedCharts, settings }: ArenaViewProps) {
  const { client, state } = arena;
  const { room, myId } = state;
  const { revision } = useLibraryStatus();
  const [owned, setOwned] = useState<Owned[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const titles = useMemo(() => new Map(owned?.map((c) => [c.hash, c])), [owned]);

  const attempt = (task: () => void) => {
    setProblem(null);
    try {
      task();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
  };
  const shareLibrary = () =>
    askAbility('owned', null, revision).then(
      (list) => {
        setOwned(list);
        client.send({ type: 'library', hashes: list.map((c) => c.hash) });
      },
      (e: Error) => setProblem(e.message)
    );

  const me = room?.players.find((p) => p.id === myId);
  const isHost = room?.hostId === myId;
  const everyoneReady = room?.players.every((p) => p.state === 'ready');
  const chart = room?.chart;
  const propose = (spec: ArenaSpec) => attempt(() => client.proposeChart(spec));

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
                    {p.name}{p.id === room.hostId && '（部屋主）'}{p.id === myId && '（あなた）'} — {p.state === 'ready' ? '準備完了' : '準備中'}
                  </li>
                ))}
              </ul>
              <h3 className="folder-heading">対戦する譜面</h3>
              {chart ? (
                <p>
                  Lv.{chart.config.level} ／ {chart.config.bpm} BPM ／ {chart.config.measures} 小節 ／ {PLACEMENT_OPTIONS.find((o) => o.id === chart.placement)?.label} ／ ゲージ {GAUGES[chart.gaugeType]} ／ 判定 {TIMINGS[chart.judgeTiming]}{' '}
                  <span className="panel-sub">Seed {chart.config.seed}</span>
                </p>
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
                        if (item) propose({ ...current, config: item.config, placement: item.placement ?? 'regular', placementSeed: item.placementSeed ?? settings.placementSeed });
                      }}
                    >
                      <option value="">保存した譜面から選ぶ…</option>
                      {savedCharts.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                    </select>
                  )}
                </div>
              )}
              <div className="bms-tools">
                <button className="btn btn-sm btn-primary" disabled={!chart} onClick={() => attempt(() => client.ready(me?.state !== 'ready'))}>
                  {me?.state === 'ready' ? '準備を取り消す' : '準備完了'}
                </button>
                {isHost && <button className="btn btn-sm btn-primary" disabled={!everyoneReady} onClick={() => client.send({ type: 'start' })}>対戦を始める</button>}
              </div>
              <p className="panel-sub">始まると、ゲージ・判定幅・配置は部屋の設定に、速度は等倍に変わります。途中で止めたり、別のタブに移ったりすると棄権になります。</p>

              <details>
                <summary>共通で持っている BMS</summary>
                <p className="panel-sub">
                  所持譜面のハッシュ（曲名は含みません）を部屋に知らせて、全員が持っている譜面を探します。このアプリはまだ BMS を再生できないので、ここから対戦を始めることはできません。
                </p>
                <div className="bms-tools">
                  <button className="btn btn-sm" onClick={() => void shareLibrary()}>所持譜面を知らせる</button>
                  {owned && <span className="panel-sub">{owned.length} 譜面を知らせました。{room.library.players} 人が知らせていて、共通は {room.library.count} 譜面</span>}
                </div>
                <ul className="weak-retry">
                  {room.library.shared.slice(0, SHOWN).flatMap((h) => {
                    const c = titles.get(h);
                    return c ? [<li key={h}><span className="bms-level">{c.level}</span> {c.title}</li>] : [];
                  })}
                </ul>
              </details>
            </>
          )}
        </>
      )}
    </div>
  );
}
