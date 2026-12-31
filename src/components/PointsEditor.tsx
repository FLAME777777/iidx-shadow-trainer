import { useState } from 'react';
import { MAX_POINT, defaultPoints, pointsFor } from '../engine/arena/points';
import { InlineNumberInput } from './InlineNumberInput';

/** 「1位 2点・2位 1点・3位から下は0点」。0点が続く所はまとめる */
export function pointsText(players: number, table: readonly number[] | null): string {
  const list = Array.from({ length: players }, (_, i) => pointsFor(i + 1, players, table));
  const zero = list.findLastIndex((p) => p > 0) + 1;
  const shown = list.slice(0, zero).map((p, i) => `${i + 1}位 ${p}点`);
  if (zero < players) shown.push(zero + 1 === players ? `${players}位 0点` : `${zero + 1}位から下は0点`);
  return shown.join('・');
}

/** 1曲ごとの得点（MATCH-004）。人数に合わせるか、順位ごとに決める */
export function PointsEditor({ points, players, size, onChange }: { points: readonly number[] | null; players: number; size: number; onChange: (next: number[] | null) => void }) {
  // 「人数に合わせる」に戻しても、決めた得点を覚えておく
  const [own, setOwn] = useState<readonly number[] | null>(points);
  const change = (next: number[]) => {
    setOwn(next);
    onChange(next);
  };
  const shown = points && Array.from({ length: Math.max(size, points.length) }, (_, i) => points[i] ?? 0);
  return (
    <>
      <div className="bms-tools" role="group" aria-label="1曲ごとの得点">
        <span className="panel-sub">1曲ごとの得点</span>
        <button className={`pill ${points === null ? 'active' : ''}`} aria-pressed={points === null} onClick={() => onChange(null)}>人数に合わせる</button>
        <button className={`pill ${points !== null ? 'active' : ''}`} aria-pressed={points !== null} onClick={() => points ?? change([...(own ?? defaultPoints(players > 1 ? players : size))])}>順位ごとに決める</button>
        {shown?.slice(0, size).map((p, i) => (
          <label key={i} className="panel-sub">
            {i + 1}位 <InlineNumberInput value={p} min={0} max={MAX_POINT} width={44} unit="点" onChange={(v) => change(shown.map((q, k) => (k === i ? Math.round(v) : q)))} />
          </label>
        ))}
      </div>
    </>
  );
}
