import { useEffect, useState } from 'react';
import type { ArenaPlayer, PlayerState, RoomView } from '../engine/arena/protocol';
import type { Arena } from '../useArena';
import { rateText, scoreText } from '../engine/versus/clearRates';
import { PLACEMENT_LABELS } from './placementOptions';
import { GAUGE_LABELS } from './ruleLabels';

const STATES: Record<PlayerState, string> = { waiting: '準備中', ready: '準備完了', playing: 'プレイ中', finished: '終了', retired: '棄権', gone: '切断' };

export function StandingsTable({ room, myId }: { room: RoomView; myId: string }) {
  const { rates, songs, ratesOn: weighed } = room;
  const ended = room.phase === 'result';
  // 全曲終わったら、合計点の順に並べる
  const order = (p: ArenaPlayer) => (ended && songs >= room.songTotal ? p.place : p.rank) ?? 99;
  return (
    <table className="lane-table arena-table">
      <thead>
        <tr><th>順位</th><th>名前</th>{weighed && <th>点数</th>}<th>EX</th><th>BP</th><th>ゲージ</th>{ended && <th>得点</th>}{songs > 0 && <th>合計点（{songs}/{room.songTotal}曲）</th>}</tr>
      </thead>
      <tbody>
        {[...room.players].sort((a, b) => order(a) - order(b)).map((p) => (
          <tr key={p.id} className={p.id === myId ? 'arena-me' : undefined}>
            <td>{p.rank ?? '—'}</td>
            <td>
              {p.name}
              {p.options && p.options.placement !== 'regular' && <span className="panel-sub"> {PLACEMENT_LABELS[p.options.placement]}</span>}
              {p.state !== 'playing' && <span className="panel-sub"> {p.state === 'finished' ? (p.verified ? (p.lamp ?? '') : '確認できず') : STATES[p.state]}</span>}
              {p.remarks.map((r) => <div key={r} className="error-text">{r}</div>)}
            </td>
            {weighed && <td>{scoreText(p.score ?? 0)}{p.progress && <span className="panel-sub"> {rateText(rates[p.progress.stage])}</span>}</td>}
            <td>{p.progress?.exScore ?? 0}</td>
            <td>{p.progress?.bp ?? 0}</td>
            <td>{p.options && <span className="panel-sub">{GAUGE_LABELS[p.progress?.gaugeType ?? p.options.gaugeType]} </span>}{p.progress ? `${Math.floor(p.progress.gauge)}%` : '—'}</td>
            {ended && <td>+{p.points ?? 0}</td>}
            {songs > 0 && <td>{p.total}点（{p.place}位）</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** プレイ画面の端に出す、開始までの秒数と順位 */
export function ArenaStandings({ arena: { client, state }, notice, onRetire, onReturn }: { arena: Arena; notice: string | null; onRetire: () => void; onReturn: () => void }) {
  const { room, myId } = state;
  const phase = room?.phase;
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (phase !== 'playing') return;
    const update = () => setLeft(Math.max(0, Math.ceil(client.msUntilStart() / 1000)));
    update();
    const id = setInterval(update, 200);
    return () => clearInterval(id);
  }, [client, phase]);

  if (!room) return null;
  if (phase === 'lobby') {
    return (
      <aside className="arena-standings">
        <div className="bms-tools">
          <span>アリーナの部屋にいます</span>
          <button className="btn btn-sm" onClick={onReturn}>部屋に戻る</button>
        </div>
      </aside>
    );
  }
  const playing = room.players.find((p) => p.id === myId)?.state === 'playing';
  return (
    <aside className="arena-standings" aria-label="アリーナの順位">
      <div className="bms-tools">
        <strong>{phase === 'result' ? '結果' : left > 0 ? `開始まで ${left}` : '対戦中'}</strong>
        {playing ? <button className="btn btn-sm" onClick={onRetire}>棄権</button> : <button className="btn btn-sm" onClick={onReturn}>部屋に戻る</button>}
      </div>
      {notice && <div className="status-wait" role="status">{notice}</div>}
      <StandingsTable room={room} myId={myId} />
    </aside>
  );
}
