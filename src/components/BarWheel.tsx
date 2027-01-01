import { useEffect, useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { takeMenu } from '../menuInput';
import { useWheelStep } from './game/useWheelStep';
import { useWheelPosition } from './useGlide';

/** 選んだ帯の上下に見せる数。画面の大きさにも、項目の数にもよらず、いつも19行（SCR-004） */
const AROUND = 9;
/** 1本の帯の高さと、選んでいない帯を右へ下げる幅（em） */
const BAR = 2.25;
const INDENT = 1.4;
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
  /** 少ないときに、くり返して並べない（質問の答え） */
  once?: boolean;
}

/** 輪になった帯の列。いつも真ん中が選ばれている */
export function BarWheel({ bars, at, onAt, onKey, list, label, active = true, once = false }: BarWheelProps) {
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
  const position = useWheelPosition(at, count, list, AROUND);
  // 行が足りないときは、beatoraja や本家と同じく、くり返して並べる
  const reach = once ? Math.min(AROUND, Math.floor(count / 2)) : AROUND;
  const middle = Math.round(position);
  const seen = count === 0 ? [] : Array.from({ length: reach * 2 + 3 }, (_, k) => {
    const row = middle - reach - 1 + k;
    return { row, i: ((row % count) + count) % count, off: row - position };
  }).filter((x) => Math.abs(x.off) < reach + 1);
  const now = seen.filter((x) => x.i === at).sort((a, b) => Math.abs(a.off) - Math.abs(b.off))[0]?.row;
  const onWheel = useWheelStep((by) => goTo(atRef.current + by));
  return (
    <div ref={boxRef} className="song-wheel" style={{ height: `${(AROUND * 2 + 1) * BAR}em` }} onWheel={onWheel} role="listbox" tabIndex={0} aria-label={label} aria-activedescendant={count > 0 ? `bar-${at}` : undefined} onKeyDown={onKeyDown}>
      {seen.map(({ row, i, off }) => {
        const bar = bars[i];
        const current = row === now;
        return (
          <div
            key={row}
            id={current ? `bar-${i}` : undefined}
            data-key={bar.key}
            role="option"
            aria-selected={current}
            className={`wheel-item ${bar.className ?? ''} ${current ? 'current' : ''}`}
            style={{ transform: `translateY(${((off + AROUND) * BAR).toFixed(3)}em)`, left: `${Math.min(1, Math.abs(off)) * INDENT}em`, height: `${BAR - 0.1}em`, ...(bar.color ? { borderLeftColor: bar.color } : {}) }}
            // 1度目で選び、選んであるものをもう一度押すと開く（beatoraja のマウス操作と同じ）
            onClick={() => (i === at ? onKey(1) : goTo(i))}
          >
            {bar.body}
          </div>
        );
      })}
    </div>
  );
}
