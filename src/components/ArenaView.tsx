import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { pressFocus, turnFocus } from '../app/focusNav';
import { TOOL_GUIDE } from '../app/keyGuide';
import { MATCH_SHIFTS, SELECT_GAUGES } from '../engine/gaugeShift';
import { takeMenu } from '../menuInput';
import { BmsSelectView } from './BmsSelectView';
import { GameFrame } from './game/GameFrame';
import { ROW_GUIDE, RowMenu } from './game/RowMenu';
import type { MenuRow } from './game/RowMenu';
import { RoomCode } from './game/RoomCode';
import { bmsSongs, loadOwnChart, sourceOfSong } from '../bmsSongs';
import { ARENA_PLACEMENTS, HASH_PREFIX, MAX_ROOM, MAX_SONG_COUNT, MIN_ROOM } from '../engine/arena/protocol';
import type { ArenaChart, ArenaPlayer, PlayerOptions, RoomChart } from '../engine/arena/protocol';
import type { ArenaClient, SongProgress } from '../engine/arena/client';
import { megabytes } from '../engine/arena/songParts';
import type { BmsSong } from '../engine/bms/bmsFile';
import { storageKey } from '../engine/identity';
import type { PlacementOption, PlaySettings, SavedChartItem } from '../engine/types';
import { cleanName, loadProfile, saveProfile } from '../engine/versus/profile';
import type { Arena } from '../useArena';
import { StandingsTable } from './ArenaStandings';
import { BmsPicker } from './BmsPicker';
import { useBmsTables } from './BmsTablePanel';
import { PointsEditor, pointsText } from './PointsEditor';
import { SongLinkPanel } from './SongLinkPanel';
import { TableSongFetch } from './TableSongFetch';
import { fetchEntry, findEntry } from '../tableSongs';
import { PLACEMENT_LABELS } from './placementOptions';
import { ClearRatesEditor, ratesText } from './ClearRatesEditor';
import { InlineNumberInput } from './InlineNumberInput';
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
  onBack: () => void;
  onLibrary: () => void;
}

/** 名前を決めていない人の、仮の名前 */
const NO_NAME = 'PLAYER';

function Entrance({ arena: { client, state }, onBack }: { arena: Arena; onBack: () => void }) {
  const [server, setServer] = useState(() => storage.getItem(SERVER_KEY) ?? DEFAULT_SERVER);
  const [player, setPlayer] = useState(loadProfile);
  const [typing, setTyping] = useState(false);
  const name = cleanName(player.name) || NO_NAME;
  const enter = (room: string) => {
    saveProfile({ ...player, name });
    try {
      storage.setItem(SERVER_KEY, server);
    } catch {
      // 覚えられなくても、つなぐことはできる
    }
    setTyping(false);
    client.connect(server, room, name);
  };
  const busy = state.status === 'connecting';
  const rows: MenuRow[] = [
    { key: 'make', name: '部屋を作る', main: true, disabled: busy, note: '部屋番号が出るので、対戦する人に伝えてください。', run: () => enter('') },
    { key: 'join', name: '部屋に入る', disabled: busy, note: '伝えてもらった部屋番号を入れます。皿と鍵だけでも入れられます。', run: () => setTyping(true) },
  ];
  return (
    <GameFrame title="ARENA" info={busy ? 'つないでいます…' : '同じ曲を、全員が同じ時刻に始めて競います'} guide={typing ? [{ keys: '皿', text: '文字を選ぶ' }, { keys: '白鍵', text: '次の文字へ' }, { keys: '黒鍵', text: '1つ戻る' }] : ROW_GUIDE} onBack={typing ? () => setTyping(false) : onBack} className="arena">
      {typing ? <RoomCode onEnter={enter} onBack={() => setTyping(false)} /> : <RowMenu name="arena-entrance" rows={rows} onBack={onBack} />}
      <div className="arena-info">
        {state.error && <div className="error-text" role="alert">{state.error}</div>}
        <p>1人ずつ順番に選んだ譜面で、EX スコアを競います。BMS は、持っていない人にだけ、選んだ人の手元から譜面と音を渡します。</p>
        <label>名前 <input type="text" maxLength={24} value={player.name} placeholder={NO_NAME} onChange={(e) => setPlayer({ ...player, name: e.target.value })} /></label>
        <label>中継サーバー <input type="text" value={server} onChange={(e) => setServer(e.target.value)} /></label>
      </div>
    </GameFrame>
  );
}

const CHART_NOTES = {
  none: '',
  loading: '譜面を用意しています…',
  own: '手元の譜面を使います',
  received: 'この譜面は手元にないので、選んだ人から受け取ります（遊ぶと、ノーツの並びがリプレイ用にこの端末の記録へ残ります）',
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

const songText = ({ song }: ArenaPlayer): string => {
  if (!song || song.state === 'own') return '';
  return `　曲: ${{ asking: '用意を待っています', receiving: `受信中 ${song.percent}%`, ready: '受け取り済み', failed: '受け取れず', skipped: '音なしで遊ぶ' }[song.state]}`;
};

/** 曲の受け取りのようす。やり直すか、音なしで遊ぶかは、左の行で選ぶ（SHARE-003） */
function SongLine({ song: { state, done, total, reason } }: { song: SongProgress }): ReactNode {
  const percent = total > 0 ? Math.floor((done / total) * 100) : 0;
  const text = { none: '', own: '', asking: '曲（音）: 選んだ人が用意するのを待っています…', receiving: `曲（音）を受け取っています… ${percent}%（${megabytes(done)} / ${megabytes(total)}）`, ready: `曲（音）を受け取りました（${megabytes(total)}）`, skipped: '曲（音）なしで、手拍子と皿の音で遊びます', failed: `曲（音）を受け取れませんでした: ${reason}` }[state];
  return text && <p role="status" className={state === 'failed' ? 'error-text' : ''}>{text}</p>;
}

/** 受け取る代わりに、配布元から自分で入手する */
function OwnCopy({ client, md5 }: { client: ArenaClient; md5: string }) {
  const { tables } = useBmsTables();
  const entry = findEntry(tables, md5);
  return (
    <details>
      <summary>自分で配布元から読み込む</summary>
      {entry && <TableSongFetch entry={entry} label="難易度表のリンクから取得する" onStart={() => void fetchEntry(entry).then(() => client.lookAgain(), () => undefined)} />}
      <SongLinkPanel onAdded={() => client.lookAgain()} />
    </details>
  );
}

export function ArenaView({ arena, current, savedCharts, settings, onBack, onLibrary }: ArenaViewProps) {
  const { client, state } = arena;
  const { room, myId } = state;
  const [placement, setPlacement] = useState<PlacementOption>(ARENA_PLACEMENTS.includes(settings.placement) ? settings.placement : 'regular');
  const [gauge, setGauge] = useState<MatchGaugeChoice>({ gaugeType: settings.gaugeType, gaugeShift: 'freeze' });
  const [problem, setProblem] = useState<string | null>(null);
  const songs = useSyncExternalStore(bmsSongs.subscribe, bmsSongs.get);
  const [page, setPage] = useState<'lobby' | 'song' | 'rules'>('lobby');
  useEffect(() => (page === 'rules' ? takeMenu({ turn: turnFocus, key: (lane) => pressFocus(lane, () => setPage('lobby')) }) : undefined), [page]);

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
  const songReady = chart?.source.kind !== 'bms' || ['own', 'ready', 'skipped'].includes(state.song.state);
  const usable = (chartStatus === 'own' || chartStatus === 'received') && songReady;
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

  const step = <T,>(list: readonly T[], now: T, by: 1 | -1): T => list[(Math.max(0, list.indexOf(now)) + by + list.length) % list.length];
  if (!room) return <Entrance arena={arena} onBack={onBack} />;
  const ready = me?.state === 'ready';
  const mayPick = isPicker || isHost;
  const back = () => (page === 'lobby' ? onBack() : setPage('lobby'));
  const head = { info: <>部屋番号 <b className="arena-code">{room.code}</b></>, aside: `${room.players.length} / ${room.size} 人${state.rttMs === null ? '' : `　往復 ${Math.round(state.rttMs)}ms`}` };

  if (page === 'song' && mayPick && room.phase === 'lobby') {
    return (
      <BmsSelectView
        key="arena"
        pick={{
          title: 'ARENA', info: `${room.songs + 1}曲目の譜面を選んでください`, memory: 'arena',
          run: async (song) => {
            await proposeBms(song);
            setPage('lobby');
          },
          onWait: (title, percent) => client.send({ type: 'picking', title, percent }),
        }}
        settings={settings}
        onPlay={() => undefined}
        onPractice={() => undefined}
        onCourse={() => undefined}
        runs={[]}
        onOpenRun={() => undefined}
        onLibrary={onLibrary}
        onExit={() => setPage('lobby')}
      />
    );
  }

  const problems = (problem ?? state.error) && <div className="error-text" role="alert">{problem ?? state.error}</div>;
  if (page === 'rules' && room.phase === 'lobby') {
    return (
      <GameFrame title="ARENA" {...head} guide={TOOL_GUIDE} onBack={back} tool>
        <div className="panel" data-pad-scope>
          {problems}
              <ul className="weak-retry">
                {room.players.map((p) => (
                  <li key={p.id}>
                    {p.name}{p.id === room.hostId && '（部屋主）'}{p.id === myId && '（あなた）'} — {p.state === 'ready' ? `準備完了${p.options ? `（${optionsText(p.options)}）` : ''}` : '準備中'}{room.songs > 0 && `　合計 ${p.total}点（${p.place}位）`}{songText(p)}
                  </li>
                ))}
              </ul>
              <p className="panel-sub">
                1曲ごとの得点は、{pointsText(room.players.length, room.points)}（いまの{room.players.length}人のとき）です。同じ順位なら同じ点が入り、次の順位は人数分とびます。全曲の合計点で最終順位が決まります。{room.songs > 0 && (over ? '全員が選び終えたので、これが最終結果です。次に始めると、新しい試合になります。' : `いまは ${room.songs}/${room.songTotal}曲の合計です。`)}
                {isHost && room.songs > 0 && <button className="btn btn-sm" onClick={() => client.send({ type: 'restart' })}>試合を最初からやり直す</button>}
              </p>
              <h3 className="folder-heading">対戦の条件</h3>
              {isHost ? (
                <>
                  <div className="bms-tools" role="group" aria-label="部屋の人数">
                    <label className="panel-sub">部屋に入れる人数 <InlineNumberInput value={room.size} min={Math.max(MIN_ROOM, room.players.length)} max={MAX_ROOM} unit="人まで" onChange={(size) => client.send({ type: 'size', size: Math.round(size) })} /></label>
                  </div>
                  <PointsEditor points={room.points} players={room.players.length} size={room.size} onChange={(points) => client.send({ type: 'points', points })} />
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
              {chart?.source.kind === 'bms' && chartStatus === 'received' && me?.state !== 'ready' && <OwnCopy key={chart.chartHash} client={client} md5={chart.source.md5} />}
              {room.picking && !(isPicker && room.picking.name === me?.name) && <p className="panel-sub" role="status">{room.picking.name} が「{room.picking.title}」を配布元から取得しています… {room.picking.percent}%</p>}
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
              {(isPicker || isHost) && <BmsPicker shared={room.library.shared} share turn={`${room.songs}/${chart?.chartHash ?? ''}`} onPick={(song) => void proposeBms(song)} onFetching={(title, percent) => client.send({ type: 'picking', title, percent })} />}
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
        </div>
      </GameFrame>
    );
  }

  const leave: MenuRow = { key: 'leave', name: '部屋を出る', note: 'ほかの人は、そのまま続けられます。', run: () => client.disconnect() };
  const rows: MenuRow[] = room.phase !== 'lobby'
    ? [
        ...(room.phase === 'result' ? [{ key: 'next', name: over ? '次の試合へ' : '次の曲へ', main: true, disabled: !isHost, note: isHost ? '全員が、曲を選ぶ画面に戻ります。' : '部屋主が進めるのを待っています。', run: () => client.send({ type: 'lobby' }) }] : []),
        leave,
      ]
    : [
        { key: 'ready', name: ready ? '準備を取り消す' : '準備完了', main: true, on: ready, disabled: !usable || !chart, note: !chart ? '曲が決まると、準備できます。' : usable ? '配置とゲージを決めてから押してください。' : '譜面と音がそろうのを待っています。', run: () => attempt(() => client.ready(!ready, { placement, ...gauge })) },
        ...(isHost ? [{ key: 'go', name: '対戦を始める', main: true, disabled: !everyoneReady, note: everyoneReady ? '全員が同じ時刻に始まります。' : '全員の準備ができると、始められます。', run: () => client.send({ type: 'start' }) }] : []),
        { key: 'song', name: '曲を選ぶ', disabled: !mayPick, note: isPicker ? 'あなたが選ぶ番です。' : isHost ? `${picker} の番です。代わりに選ぶこともできます。` : `${picker} が選ぶのを待っています。`, run: () => setPage('song') },
        ...(state.song.state === 'failed' || state.song.state === 'skipped' ? [{ key: 'again', name: state.song.state === 'failed' ? '曲を受け取り直す' : '曲を受け取る', disabled: ready, run: () => client.requestSong() }] : []),
        ...(chart?.source.kind === 'bms' && ['asking', 'receiving', 'failed'].includes(state.song.state) ? [{ key: 'silent', name: '音なしで遊ぶ', note: '手拍子と皿の音で流れます。', run: () => client.skipSong() }] : []),
        { key: 'placement', name: '配置', value: PLACEMENT_LABELS[placement], disabled: ready, note: '同じ配置を選んだ人どうしは、RANDOM や S-RAN でも同じ並びになります。', change: (by) => setPlacement(step(ARENA_PLACEMENTS, placement, by)) },
        { key: 'gauge', name: 'ゲージ', value: GAUGE_LABELS[gauge.gaugeType], disabled: ready, change: (by) => setGauge({ ...gauge, gaugeType: step(SELECT_GAUGES, gauge.gaugeType, by) }) },
        { key: 'shift', name: 'ゲージがなくなったら', value: MATCH_SHIFT_LABELS[gauge.gaugeShift], disabled: ready, change: (by) => setGauge({ ...gauge, gaugeShift: step(MATCH_SHIFTS, gauge.gaugeShift, by) }) },
        { key: 'rules', name: isHost ? '対戦の条件を変える' : '対戦の条件を見る', note: '人数、得点、曲数、倍率、生成した譜面での対戦、持っている曲の照らし合わせ。', run: () => setPage('rules') },
        leave,
      ];
  return (
    <GameFrame title="ARENA" {...head} guide={ROW_GUIDE} onBack={back} className="arena">
      <RowMenu name={`arena-${room.phase}`} rows={rows} onBack={back} />
      <div className="arena-info">
        {problems}
        <h2>{room.phase === 'playing' ? `対戦中（${room.songs + 1} / ${room.songTotal}曲目）` : room.phase === 'result' ? (over ? '最終結果' : `結果（${room.songs} / ${room.songTotal}曲）`) : `${over ? 1 : room.songs + 1}曲目`}</h2>
        {room.phase === 'lobby' && (chart ? <ChartLine chart={chart} status={chartStatus} /> : <p>{isPicker ? 'あなたが曲を選ぶ番です。' : `${picker} が曲を選ぶのを待っています。`}</p>)}
        {room.phase === 'lobby' && chart?.source.kind === 'bms' && <SongLine song={state.song} />}
        {room.phase === 'lobby' && room.picking && <p role="status">{room.picking.name} が「{room.picking.title}」を配布元から取得しています… {room.picking.percent}%</p>}
        {room.phase === 'lobby' ? (
          <ul className="arena-players">
            {room.players.map((p) => (
              <li key={p.id} className={`${p.state === 'ready' ? 'on' : ''} ${p.id === myId ? 'mine' : ''}`}>
                <b>{p.name}</b>
                <span>{[p.id === room.hostId && '部屋主', p.id === room.pickerId && '曲を選ぶ番', songText(p).replace(/^　/, '')].filter(Boolean).join('　')}</span>
                <em>{p.state === 'ready' ? '準備完了' : '準備中'}{p.options && <small>{optionsText(p.options)}</small>}</em>
              </li>
            ))}
          </ul>
        ) : <StandingsTable room={room} myId={myId} />}
      </div>
    </GameFrame>
  );
}
