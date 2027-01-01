import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Guide } from '../../app/keyGuide';
import { takeMenu } from '../../menuInput';
import { useWheelStep } from './useWheelStep';

/** 皿で行を選び、4・6鍵で値を変え、白鍵で決める一覧 */
export interface MenuRow {
  key: string;
  name: string;
  value?: ReactNode;
  /** 選んでいる間に出す説明 */
  note?: ReactNode;
  change?: (by: 1 | -1) => void;
  /** なければ、白鍵でも値を1つ進める */
  run?: () => void;
  disabled?: boolean;
  /** 目立たせる（はじめる など） */
  main?: boolean;
  on?: boolean;
}

export const ROW_GUIDE: readonly Guide[] = [{ keys: '皿', text: '選ぶ' }, { keys: '白鍵', text: '決める' }, { keys: '4・6鍵', text: '値を変える' }, { keys: '2鍵', text: '戻る' }, { keys: 'START・SELECT', text: 'オプション' }];

/** 同じ名前の一覧を開き直したときに、選んでいた行へ戻す */
const places = new Map<string, string>();

export function RowMenu({ name, rows, onBack }: { name: string; rows: readonly MenuRow[]; onBack: () => void }) {
  const [selected, setSelected] = useState(() => places.get(name) ?? rows[0]?.key);
  const at = Math.max(0, rows.findIndex((r) => r.key === selected));
  const pick = (i: number) => {
    const { key } = rows[((i % rows.length) + rows.length) % rows.length];
    places.set(name, key);
    setSelected(key);
  };
  const run = (row: MenuRow) => {
    if (row.disabled) return;
    if (row.run) row.run();
    else row.change?.(1);
  };
  const turn = useEffectEvent((by: number) => pick(at + by));
  const key = useEffectEvent((lane: number) => {
    const row = rows[at];
    if (lane === 2) return onBack();
    if (lane === 4 || lane === 6) {
      if (!row.disabled) row.change?.(lane === 6 ? 1 : -1);
    } else if (lane > 0) run(row);
  });
  useEffect(() => takeMenu({ turn: (by) => turn(by), key: (lane) => key(lane) }), []);
  const boxRef = useRef<HTMLUListElement | null>(null);
  useEffect(() => void boxRef.current?.querySelector('.current')?.scrollIntoView({ block: 'nearest' }), [at]);
  const onWheel = useWheelStep((by) => pick(at + by));
  const now = rows[at];
  return (
    <div className="row-menu">
      <ul ref={boxRef} role="listbox" aria-label={name} onWheel={onWheel}>
        {rows.map((r, i) => (
          <li
            key={r.key}
            data-row={r.key}
            role="option"
            aria-selected={i === at}
            aria-disabled={r.disabled}
            className={`${i === at ? 'current' : ''} ${r.main ? 'main' : ''} ${r.disabled ? 'off' : ''} ${r.on ? 'on' : ''}`}
            onClick={() => {
              if (i === at) run(r);
              else pick(i);
            }}
          >
            <span className="row-name">{r.name}</span>
            {r.value !== undefined && (
              <span className="row-value">
                {r.change && <button tabIndex={-1} aria-label={`${r.name} を減らす`} disabled={r.disabled} onClick={(e) => (e.stopPropagation(), pick(i), r.change!(-1))}>◀</button>}
                <b>{r.value}</b>
                {r.change && <button tabIndex={-1} aria-label={`${r.name} を増やす`} disabled={r.disabled} onClick={(e) => (e.stopPropagation(), pick(i), r.change!(1))}>▶</button>}
              </span>
            )}
          </li>
        ))}
      </ul>
      <p className="row-note">{now?.note}</p>
    </div>
  );
}
