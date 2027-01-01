import { useEffect, useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { takeMenu } from '../menuInput';
import { nearest, useWheelPosition } from './useGlide';
import { EDGE, useRoom } from './useRoom';

/** 選んだ帯の上下に見せる数の上限 */
const AROUND = 14;
/** 1本の帯の高さ（px）と、選んでいない帯を右へ下げる幅 */
const BAR = 34;
const INDENT = 28;
const HINT = 34;
const PAGE = 10;

export interface Bar {
  key: string;
  className?: string;
  /** 左の線の色 */
  color?: string;
  body: ReactNode;
}

interface BarWheelProps {
  bars: readonly Bar[];
  at: number;
  onAt: (at: number) => void;
  /** 1〜7鍵。Enter は1鍵、Esc は2鍵に当たる */
  onKey: (lane: number) => void;
  /** 中身が入れ替わったことを見分ける名前 */
  list: string;
  label: string;
  /** false の間は、コントローラーの操作を受け取らない */
  active?: boolean;
  hint: ReactNode;
}

/** 輪になった帯の列。いつも真ん中が選ばれている */
export function BarWheel({ bars, at, onAt, onKey, list, label, active = true, hint }: BarWheelProps) {
  const count = bars.length;
  const boxRef = useRef<HTMLDivElement | null>(null);
  const atRef = useRef(at);
  const goTo = (i: number) => {
    if (count === 0) return;
    atRef.current = ((i % count) + count) % count;
    onAt(atRef.current);
  };
  const handler = { turn: (by: number) => goTo(atRef.current + by), key: onKey };
  const handlerRef = useRef(handler);
  useEffect(() => {
    handlerRef.current = handler;
    atRef.current = at;
  });
  useEffect(() => (active ? takeMenu({ turn: (by) => handlerRef.current.turn(by), key: (lane) => handlerRef.current.key(lane) }) : undefined), [active]);

  const onKeyDown = (e: KeyboardEvent) => {
    const to = ({ PageUp: Math.max(0, at - PAGE), PageDown: Math.min(count - 1, at + PAGE), Home: 0, End: count - 1 } as Partial<Record<string, number>>)[e.key];
    if (to === undefined || count === 0) return;
    e.preventDefault();
    goTo(to);
  };
  const most = Math.min(AROUND, Math.max(2, Math.floor((useRoom(boxRef, EDGE + HINT) / BAR - 1) / 2)));
  const position = useWheelPosition(at, count, list, most);
  // 数が少ないときは、同じ帯を2度見せない
  const reach = Math.min(most, Math.floor(count / 2));
  const middle = Math.round(position);
  const seen = Array.from({ length: Math.min(count, reach * 2 + 3) }, (_, k) => {
    const i = (((middle - reach - 1 + k) % count) + count) % count;
    return { i, off: nearest(((position % count) + count) % count, i, count) };
  }).filter((x) => Math.abs(x.off) < reach + 1);
  return (
    <>
      <div ref={boxRef} className="song-wheel" style={{ height: (reach * 2 + 1) * BAR - 2 }} role="listbox" tabIndex={0} aria-label={label} aria-activedescendant={count > 0 ? `bar-${at}` : undefined} onKeyDown={onKeyDown}>
        {seen.map(({ i, off }) => {
          const bar = bars[i];
          const current = i === at;
          return (
            <div
              key={bar.key}
              id={`bar-${i}`}
              data-key={bar.key}
              role="option"
              aria-selected={current}
              className={`wheel-item ${bar.className ?? ''} ${current ? 'current' : ''}`}
              style={{ transform: `translateY(${((off + reach) * BAR).toFixed(2)}px)`, left: Math.min(1, Math.abs(off)) * INDENT, height: BAR - 2, ...(bar.color ? { borderLeftColor: bar.color } : {}) }}
              // 1度目で選び、選んであるものをもう一度押すと開く（beatoraja のマウス操作と同じ）
              onClick={() => (current ? onKey(1) : goTo(i))}
            >
              {bar.body}
            </div>
          );
        })}
      </div>
      <p className="panel-sub">{hint}</p>
    </>
  );
}
