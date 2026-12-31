import { useState, useSyncExternalStore } from 'react';
import { bmsSongs, loadOwnChart, sourceOfSong } from '../bmsSongs';
import { ARENA_PLACEMENTS, HASH_PREFIX, MAX_SONG_COUNT, ROOM_SIZES } from '../engine/arena/protocol';
import type { ArenaChart, PlayerOptions, RoomChart } from '../engine/arena/protocol';
import type { BmsSong } from '../engine/bms/bmsFile';
import { storageKey } from '../engine/identity';
import type { PlacementOption, PlaySettings, SavedChartItem } from '../engine/types';
import { cleanName, loadProfile, saveProfile } from '../engine/versus/profile';
import type { Arena } from '../useArena';
import { StandingsTable } from './ArenaStandings';
import { BmsPicker } from './BmsPicker';
import { PLACEMENT_LABELS } from './placementOptions';
import { ClearRatesEditor, ratesText } from './ClearRatesEditor';
import { InlineNumberInput } from './InlineNumberInput';
import { MatchGauge } from './MatchGauge';
import type { MatchGaugeChoice } from './MatchGauge';
import { GAUGE_LABELS, MATCH_SHIFT_LABELS, TIMING_LABELS } from './ruleLabels';
import { storage } from '../platform/storage';

const SERVER_KEY = storageKey('arena-server');
const DEFAULT_SERVER = (import.meta.env.VITE_ARENA_URL as string | undefined) ?? 'localhost:8787';

export type ArenaSpec = Omit<ArenaChart, 'chartHash'>;

const optionsText = ({ placement, gaugeType, gaugeShift }: PlayerOptions): string =>
  [PLACEMENT_LABELS[placement], GAUGE_LABELS[gaugeType], ...(gaugeType === 'normal' && gaugeShift === 'freeze' ? [] : [`なくなったら${MATCH_SHIFT_LABELS[gaugeShift]}`])].join('・');

interface ArenaViewProps {
  arena: Arena;
  /** 今のトレーニング画面の譜面 */
  current: ArenaSpec;
  savedCharts: SavedChartItem[];
  settings: PlaySettings;
}

function Entrance({ arena: { client, state } }: { arena: Arena }) {
  const [server, setServer] = useState(() => storage.getItem(SERVER_KEY) ?? DEFAULT_SERVER);
  const [player, setPlayer] = useState(loadProfile);
  const [code, setCode] = useState('');
  const name = cleanName(player.name);
  const enter = (room: string) => {
    saveProfile({ ...player, name });
    try {
      storage.setItem(SERVER_KEY, server);
    } catch {
      // 覚えられなくても、つなぐことはできる
    }
    client.connect(server, room, name);
  };
  const busy = state.status === 'connecting';
  return (
    <>
      <p className="panel-sub">1人ずつ順番に選んだ譜面を、全員が同じ時刻に始めて EX スコアを競います。BMS は、持っていない人にだけ譜面の中身（ノーツの並び）が届きます。生成した譜面は、全員が手元で同じものを作ります。</p>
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
  received: '譜面を持っていないので、部屋から受け取りました（遊ぶと、ノーツの並びがリプレイ用にこの端末の記録へ残ります）',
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
        判定 {TIMING_LABELS[chart.judgeTiming]}{source.kind === 'bms' && ` ／ ${CHART_NOTES[status]}`}
      </div>
    </div>
  );
}

export function ArenaView({ arena, current, savedCharts, settings }: ArenaViewProps) {
  const { client, state } = arena;
  const { room, myId } = state;
  const [placement, setPlacement] = useState<PlacementOption>(ARENA_PLACEMENTS.includes(settings.placement) ? settings.placement : 'regular');
  const [gauge, setGauge] = useState<MatchGaugeChoice>({ gaugeType: settings.gaugeType, gaugeShift: 'freeze' });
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
  const isPicker = room?.pickerId === myId;
  const picker = room?.players.find((p) => p.id === room.pickerId)?.name;
  const over = room ? room.songs >= room.songTotal : false;
  const everyoneReady = room?.players.every((p) => p.state === 'ready');
  const chart = room?.chart;
  const { chartStatus } = state;
  const usable = chartStatus === 'own' || chartStatus === 'received';
  const propose = (spec: ArenaSpec) => attempt(() => client.proposeChart(spec));
  const proposeBms = async (song: BmsSong) => {
    setProblem(null);
    try {
      const data = await loadOwnChart(song);
      if (!data) throw new Error('この譜面を読めません');
      client.proposeChart({ ...current, source: await sourceOfSong(song) }, data);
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
            <span className="panel-sub">{room.players.length} / {room.size} 人</span>
            <button className="btn btn-sm" onClick={() => client.disconnect()}>部屋を出る</button>
          </div>

          {room.phase !== 'lobby' ? (
            <>
              <h3 className="folder-heading">{room.phase !== 'result' ? `対戦中（${room.songs + 1}/${room.songTotal}曲目）` : over ? '最終結果' : `結果（${room.songs}/${room.songTotal}曲）`}</h3>
              <StandingsTable room={room} myId={myId} />
              <p className="panel-sub">成績は、サーバーが打鍵から採点し直して確かめたものです。確かめられない成績には、順位を付けません。順位は{room.ratesOn ? `、EX スコアに倍率（${ratesText(room.rates)}）を掛けた点数` : ' EX スコア'}だけで決め、同点なら同じ順位です。</p>
              {room.phase === 'result' && (isHost ? <button className="btn btn-sm btn-primary" onClick={() => client.send({ type: 'lobby' })}>{over ? '次の試合へ' : '次の曲へ'}</button> : <p className="panel-sub">部屋主が次へ進めるのを待っています。</p>)}
            </>
          ) : (
            <>
              <ul className="weak-retry">
                {room.players.map((p) => (
                  <li key={p.id}>
                    {p.name}{p.id === room.hostId && '（部屋主）'}{p.id === myId && '（あなた）'} — {p.state === 'ready' ? `準備完了${p.options ? `（${optionsText(p.options)}）` : ''}` : '準備中'}{room.songs > 0 && `　合計 ${p.total}点（${p.place}位）`}
                  </li>
                ))}
              </ul>
              <p className="panel-sub">
                曲ごとに1位は2点、2位は1点、3位から下は0点です。同じ順位なら同じ点が入り、全曲の合計点で順位が決まります。{room.songs > 0 && (over ? '全員が選び終えたので、これが最終結果です。次に始めると、新しい試合になります。' : `いまは ${room.songs}/${room.songTotal}曲の合計です。`)}
                {isHost && room.songs > 0 && <button className="btn btn-sm" onClick={() => client.send({ type: 'restart' })}>試合を最初からやり直す</button>}
              </p>
              <h3 className="folder-heading">対戦の条件</h3>
              {isHost ? (
                <>
                  <div className="bms-tools" role="group" aria-label="部屋の人数">
                    <span className="panel-sub">部屋の人数</span>
                    {ROOM_SIZES.map((n) => <button key={n} className={`pill ${n === room.size ? 'active' : ''}`} aria-pressed={n === room.size} disabled={n < room.players.length} onClick={() => client.send({ type: 'size', size: n })}>{n}人</button>)}
                  </div>
                  <div className="bms-tools" role="group" aria-label="1試合の曲数">
                    <span className="panel-sub">1試合の曲数</span>
                    <button className={`pill ${room.songCount === null ? 'active' : ''}`} aria-pressed={room.songCount === null} onClick={() => client.send({ type: 'song-count', count: null })}>人数分（1人1曲ずつ選ぶ）</button>
                    <button className={`pill ${room.songCount !== null ? 'active' : ''}`} aria-pressed={room.songCount !== null} onClick={() => client.send({ type: 'song-count', count: Math.max(room.songs + 1, room.songTotal) })}>決めた曲数</button>
                    {room.songCount !== null && <InlineNumberInput value={room.songCount} min={room.songs + 1} max={MAX_SONG_COUNT} unit="曲" onChange={(count) => client.send({ type: 'song-count', count })} />}
                  </div>
                  <ClearRatesEditor on={room.ratesOn} rates={room.rates} onChange={(on, rates) => client.send({ type: 'rates', on, rates })} />
                </>
              ) : (
                <p className="panel-sub">1試合 {room.songTotal}曲{room.songCount === null && '（人数分。1人1曲ずつ選ぶ）'} ／ 倍率: {ratesText(room.ratesOn ? room.rates : null)}</p>
              )}
              <h3 className="folder-heading">{over ? 1 : room.songs + 1}曲目の譜面（{isPicker ? 'あなた' : picker}が選ぶ番）</h3>
              {chart ? (
                <ChartLine chart={chart} status={chartStatus} />
              ) : (
                <p className="panel-sub">{isPicker ? '下から譜面を選んでください。' : `${picker} が譜面を選ぶのを待っています。${isHost ? '代わりに下から選ぶこともできます。' : ''}`}</p>
              )}
              {(isPicker || isHost) && (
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
              {(isPicker || isHost) && <BmsPicker shared={room.library.shared} onPick={(song) => void proposeBms(song)} />}
              <div className="bms-tools" role="group" aria-label="自分の配置">
                <span className="panel-sub">自分の配置</span>
                {ARENA_PLACEMENTS.map((p) => (
                  <button key={p} className={`pill ${p === placement ? 'active' : ''}`} aria-pressed={p === placement} disabled={me?.state === 'ready'} onClick={() => setPlacement(p)}>{PLACEMENT_LABELS[p]}</button>
                ))}
              </div>
              <MatchGauge value={gauge} disabled={me?.state === 'ready'} onChange={setGauge} />
              <p className="panel-sub">同じ配置を選んだ人どうしは、RANDOM や S-RAN でも同じ並びになります。並びは部屋が対戦ごとに決めます。アシスト扱いになる配置（H-RAN、ALL-SCR、皿抜きなど）は選べません。</p>
              <div className="bms-tools">
                <button className="btn btn-sm btn-primary" disabled={!usable || !chart} onClick={() => attempt(() => client.ready(me?.state !== 'ready', { placement, ...gauge }))}>
                  {me?.state === 'ready' ? '準備を取り消す' : '準備完了'}
                </button>
                {isHost && <button className="btn btn-sm btn-primary" disabled={!everyoneReady} onClick={() => client.send({ type: 'start' })}>対戦を始める</button>}
              </div>
              <p className="panel-sub">始まると、判定幅は部屋の設定に、速度は等倍に変わり、終わると自分の設定に戻ります。途中で止めると棄権です。別のタブに移っても曲は止まらず、その間のノーツは見逃しになります。</p>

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
