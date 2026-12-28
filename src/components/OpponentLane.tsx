import { useEffect, useMemo, useRef, useState } from 'react';
import { placeChart } from '../engine/arena/chart';
import { GhostLane } from '../engine/arena/ghost';
import { GHOST_DELAY_MS } from '../engine/arena/protocol';
import { storageKey } from '../engine/identity';
import { computeEffectiveWhite, computeHiSpeed, renderPlayfield } from '../engine/renderer';
import type { PlaySettings } from '../engine/types';
import type { Arena } from '../useArena';
import { PLACEMENT_LABELS } from './placementOptions';

const SHOW_KEY = storageKey('arena-opponent-lane');
/** 自分のレーンの描画を妨げないよう、相手のほうは2コマに1回だけ描く */
const FRAME_SKIP = 2;

interface OpponentLaneProps {
  arena: Arena;
  settings: PlaySettings;
  /** 自分の譜面の時刻 */
  nowMs: () => number;
}

/** 対戦相手1人のレーンを、少し遅らせて見せる */
export function OpponentLane({ arena: { client, state }, settings, nowMs }: OpponentLaneProps) {
  const { room, myId } = state;
  const [show, setShow] = useState(() => localStorage.getItem(SHOW_KEY) !== 'off');
  const [picked, setPicked] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const live = useRef({ settings, nowMs });
  useEffect(() => {
    live.current = { settings, nowMs };
  });

  const others = room?.players.filter((p) => p.id !== myId && p.placement !== null) ?? [];
  const player = others.find((p) => p.id === picked) ?? others[0];
  const { id, placement } = player ?? {};
  const spec = room?.chart;
  const startAt = room?.phase === 'playing' ? room.startAt : null;
  // 途中経過が届くたびに部屋の情報は作り直されるので、変わらない値だけを頼りにする
  const [seed, gaugeType, judgeTiming, chartHash] = [spec?.placementSeed, spec?.gaugeType, spec?.judgeTiming, spec?.chartHash];
  const chart = useMemo(() => {
    const base = startAt === null || chartHash === undefined ? null : client.baseChart();
    return base && placement && seed !== undefined ? placeChart(base, placement, seed) : null;
  }, [client, placement, seed, startAt, chartHash]);

  useEffect(() => {
    if (!show || !chart || !id || !gaugeType || !judgeTiming) return;
    const ghost = new GhostLane(chart, gaugeType, judgeTiming);
    let raf = 0;
    let count = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      if (count++ % FRAME_SKIP !== 0) return;
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;
      const now = performance.now();
      const ms = live.current.nowMs() - GHOST_DELAY_MS;
      ghost.advance(client.inputs.get(id) ?? [], ms, now);
      const box = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const [w, h] = [Math.max(1, Math.floor(box.width * dpr)), Math.max(1, Math.floor(box.height * dpr))];
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // 見やすさは自分の設定のまま。演出は、自分のレーンの邪魔にならないように切る
      const view: PlaySettings = { ...live.current.settings, bombLevel: 'off', fullComboEffect: false, showEarlyLateMs: false };
      const hs = computeHiSpeed(Math.max(1, Math.round(chart.referenceBpm)), view.greenNumber, computeEffectiveWhite(view));
      renderPlayfield(ctx, box.width, box.height, chart, view, hs, Math.max(0, ms), 1, 0, ghost.activeLanes, null, null, ghost.judge.getSnapshot(), null, now, null);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [show, chart, id, gaugeType, judgeTiming, client]);

  if (!chart || !player) return null;
  const toggle = (): void => {
    setShow(!show);
    try {
      localStorage.setItem(SHOW_KEY, show ? 'off' : 'on');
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
          <canvas ref={canvasRef} />
          <span className="panel-sub">{placement && PLACEMENT_LABELS[placement]} ／ {GHOST_DELAY_MS / 1000}秒遅れ</span>
        </>
      )}
    </aside>
  );
}
