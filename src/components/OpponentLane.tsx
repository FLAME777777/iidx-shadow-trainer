import { useCallback, useMemo, useState } from 'react';
import { placeChart } from '../engine/arena/chart';
import { GhostLane } from '../engine/arena/ghost';
import { GHOST_DELAY_MS } from '../engine/arena/protocol';
import { storageKey } from '../engine/identity';
import type { PlaySettings } from '../engine/types';
import type { Arena } from '../useArena';
import { GhostCanvas } from './GhostCanvas';
import type { LanePlayer } from './GhostCanvas';
import { PLACEMENT_LABELS } from './placementOptions';
import { GAUGE_LABELS } from './ruleLabels';
import { storage } from '../platform/storage';

const SHOW_KEY = storageKey('arena-opponent-lane');

interface OpponentLaneProps {
  arena: Arena;
  settings: PlaySettings;
  /** 自分の譜面の時刻 */
  nowMs: () => number;
}

/** 対戦相手1人のレーンを、少し遅らせて見せる */
export function OpponentLane({ arena: { client, state }, settings, nowMs }: OpponentLaneProps) {
  const { room, myId } = state;
  const [show, setShow] = useState(() => storage.getItem(SHOW_KEY) !== 'off');
  const [picked, setPicked] = useState<string | null>(null);

  const others = room?.players.filter((p) => p.id !== myId && p.options !== null) ?? [];
  const player = others.find((p) => p.id === picked) ?? others[0];
  const { id } = player ?? {};
  const { placement, gaugeType, gaugeShift } = player?.options ?? {};
  const spec = room?.chart;
  const startAt = room?.phase === 'playing' ? room.startAt : null;
  // 途中経過が届くたびに部屋の情報は作り直されるので、変わらない値だけを頼りにする
  const [seed, judgeTiming, chartHash] = [spec?.placementSeed, spec?.judgeTiming, spec?.chartHash];
  const chart = useMemo(() => {
    const base = startAt === null || chartHash === undefined ? null : client.baseChart();
    return base && placement && seed !== undefined ? placeChart(base, placement, seed) : null;
  }, [client, placement, seed, startAt, chartHash]);

  const createPlayer = useCallback((): LanePlayer => {
    const ghost = new GhostLane(chart!, { gaugeType: gaugeType!, gaugeShift: gaugeShift! }, judgeTiming!);
    return { judge: ghost.judge, activeLanes: ghost.activeLanes, advance: (ms, perfMs) => ghost.advance(client.inputs.get(id!) ?? [], ms, perfMs) };
  }, [chart, gaugeType, gaugeShift, judgeTiming, client, id]);

  if (!chart || !player) return null;
  const toggle = (): void => {
    setShow(!show);
    try {
      storage.setItem(SHOW_KEY, show ? 'off' : 'on');
    } catch {
      // 覚えられなくても、切り替えはできる
    }
  };
  return (
    <aside className={`opponent-lane ${show ? '' : 'closed'}`} aria-label="相手のレーン">
      <div className="opponent-head">
        {others.length > 1 && show ? (
          <select value={player.id} aria-label="見る相手" onChange={(e) => setPicked(e.target.value)}>
            {others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        ) : show && <strong>{player.name}</strong>}
        <button className="btn btn-sm" aria-pressed={show} onClick={toggle}>{show ? '隠す' : '相手のレーンを見る'}</button>
      </div>
      {show && (
        <>
          <GhostCanvas chart={chart} createPlayer={createPlayer} settings={settings} nowMs={() => nowMs() - GHOST_DELAY_MS} />
          <span className="panel-sub">{placement && PLACEMENT_LABELS[placement]} ／ {gaugeType && GAUGE_LABELS[gaugeType]} ／ {GHOST_DELAY_MS / 1000}秒遅れ</span>
        </>
      )}
    </aside>
  );
}
