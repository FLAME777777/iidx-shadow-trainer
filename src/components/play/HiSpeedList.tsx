import { Live } from '../../liveStore';
import type { LiveStore } from '../../liveStore';

interface HiSpeedListProps {
  hiSpeed: number;
  /** レーンカバーに書けないときだけ、ここに出す */
  numbers: { white: number; greenStore: LiveStore<number>; range: { slow: number; fast: number } | null } | null;
  /** レーンの側の端からの距離と、1080p を1とした大きさ */
  side: 'left' | 'right';
  offset: number;
  top: number;
  scale: number;
}

const MIN = 0.5;
const MAX = 10;

/** E1（START）を押している間、レーンの横に出すハイスピードの目盛り。寸法は本家の映像（T2-04）から */
export function HiSpeedList({ hiSpeed, numbers, side, offset, top, scale }: HiSpeedListProps) {
  const at = (Math.min(MAX, Math.max(MIN, hiSpeed)) - MIN) / (MAX - MIN);
  return (
    <div className={`hs-list on-${side}`} style={{ [side]: offset, top, fontSize: 10 * scale }} aria-hidden>
      {numbers && (
        <div className="hs-list-numbers">
          <span>{numbers.white}</span>
          <span className="green">
            {numbers.range && <small>{numbers.range.slow}-{numbers.range.fast}</small>}
            <Live store={numbers.greenStore}>{(green) => green}</Live>
          </span>
        </div>
      )}
      <div className="hs-list-scale">
        <div className="hs-list-bar">
          <b>{MAX.toFixed(1)}</b>
          <div><i style={{ bottom: `${at * 100}%` }} /></div>
          <b>{MIN.toFixed(1)}</b>
        </div>
        <span>FLOATING HI-SPEED</span>
      </div>
      <div className="hs-list-now"><small>CURRENT HI-SPEED</small><b>{hiSpeed.toFixed(2).padStart(5, '0')}</b></div>
    </div>
  );
}
