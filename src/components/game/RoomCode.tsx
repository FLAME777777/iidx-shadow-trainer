import { useEffect, useEffectEvent, useState } from 'react';
import { ROOM_CODE_CHARS, ROOM_CODE_LENGTH } from '../../engine/arena/protocol';
import { takeMenu } from '../../menuInput';

/** 部屋番号を、皿と鍵だけで入れる。皿で文字を選び、白鍵で次へ、黒鍵で1つ戻る */
export function RoomCode({ onEnter, onBack }: { onEnter: (code: string) => void; onBack: () => void }) {
  const [code, setCode] = useState('');
  const [at, setAt] = useState(0);
  const turn = useEffectEvent((by: number) => setAt((at + by + ROOM_CODE_CHARS.length) % ROOM_CODE_CHARS.length));
  const put = (letter: string) => {
    const next = code + letter;
    if (next.length === ROOM_CODE_LENGTH) onEnter(next);
    setCode(next.slice(0, ROOM_CODE_LENGTH));
  };
  const drop = () => (code === '' ? onBack() : setCode(code.slice(0, -1)));
  const key = useEffectEvent((lane: number) => {
    if (lane === 0) return;
    if (lane % 2 === 0) drop();
    else if (code.length === ROOM_CODE_LENGTH) onEnter(code);
    else put(ROOM_CODE_CHARS[at]);
  });
  useEffect(() => takeMenu({ turn: (by) => turn(by), key: (lane) => key(lane) }), []);
  return (
    <div className="room-code">
      <p>部屋番号（{ROOM_CODE_LENGTH}文字）</p>
      <div className="room-slots">{Array.from({ length: ROOM_CODE_LENGTH }, (_, i) => <b key={i} className={i === code.length ? 'current' : ''}>{code[i] ?? (i === code.length ? ROOM_CODE_CHARS[at] : '')}</b>)}</div>
      <label>キーボードで入れる <input
        type="text"
        maxLength={ROOM_CODE_LENGTH}
        value={code}
        onChange={(e) => {
          const next = e.target.value.toUpperCase();
          setCode(next);
          if (next.length === ROOM_CODE_LENGTH) onEnter(next);
        }}
      /></label>
    </div>
  );
}
