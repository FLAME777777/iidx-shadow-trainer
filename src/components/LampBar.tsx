import type { BmsLamp } from '../engine/bms/bmsPlay';
import type { DjLevel, Share } from '../engine/bms/selectList';

/** ランプの色は、BMS プレイヤーで広く使われている並びに合わせる */
export const LAMP_COLORS: Record<BmsLamp, string> = {
  'NO PLAY': '#334155', FAILED: '#b91c1c', ASSIST: '#c026d3', EASY: '#22c55e', CLEAR: '#38bdf8', HARD: '#f8fafc', 'EX-HARD': '#fbbf24', 'FULL COMBO': '#2dd4bf',
};
const DJ_COLORS: Record<DjLevel | '', string> = {
  AAA: '#fde047', AA: '#e2e8f0', A: '#fb923c', B: '#60a5fa', C: '#4ade80', D: '#a78bfa', E: '#94a3b8', F: '#64748b', '': '#334155',
};
const colorOf = (id: string): string => {
  const [kind, value] = id.split(':');
  return kind === 'lamp' ? LAMP_COLORS[value as BmsLamp] : DJ_COLORS[value as DjLevel | ''];
};

/** 一覧の内訳。帯を押すと、その譜面だけに絞る */
export function LampBar({ shares, active, onPick }: {
  shares: readonly Share[];
  active: string;
  /** なければ、見るだけ */
  onPick?: (id: string) => void;
}) {
  const total = shares.reduce((s, x) => s + x.count, 0);
  if (total === 0) return null;
  const shown = shares.filter((s) => s.count > 0);
  return (
    <div className="lamp-bar">
      <div className="lamp-bar-track" role="group" aria-label="一覧の内訳">
        {shown.map((s) => (
          <button
            key={s.id}
            style={{ flexGrow: s.count, background: colorOf(s.id) }}
            title={`${s.label} ${s.count}（${((s.count / total) * 100).toFixed(1)}%）`}
            aria-label={`${s.label} ${s.count} 譜面に絞る`}
            aria-pressed={active === s.id}
            disabled={s.id === 'dj:' || !onPick}
            tabIndex={-1}
            onClick={() => onPick?.(active === s.id ? 'all' : s.id)}
          />
        ))}
      </div>
      <ul className="lamp-bar-legend">
        {shown.map((s) => (
          <li key={s.id}><i style={{ background: colorOf(s.id) }} />{s.label} <strong>{s.count}</strong></li>
        ))}
      </ul>
    </div>
  );
}
