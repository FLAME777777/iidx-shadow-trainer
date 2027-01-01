import { useEffect, useEffectEvent, useState } from 'react';
import { MENU_GUIDE } from '../../app/keyGuide';
import { MENUS, choose, chosenAt } from '../../app/modes';
import type { MenuId, Mode } from '../../app/modes';
import { APP_NAME } from '../../engine/identity';
import type { MenuStyle } from '../../engine/types';
import { takeMenu } from '../../menuInput';
import { GameFrame, KeyGuide } from './GameFrame';
import { useWheelStep } from './useWheelStep';

/** タイトルの絵。レーンの比（白54・黒42・皿92）の縦線と、判定ラインだけで組む */
function TitleArt() {
  return (
    <>
      <div className="title-lanes" aria-hidden="true">{[92, 54, 42, 54, 42, 54, 42, 54].map((w, i) => <i key={i} style={{ flexGrow: w }} className={i === 0 ? 'scratch' : i % 2 === 1 ? 'white' : 'black'} />)}</div>
      <div className="title-line" aria-hidden="true" />
      <h1 className="title-logo"><span>IIDX</span>{APP_NAME.replace(/^IIDX\s*/, '')}</h1>
    </>
  );
}

/** タイトル（SCR-002） */
export function TitleScreen({ connectedGamepad, onStart }: { connectedGamepad: string | null; onStart: () => void }) {
  const start = useEffectEvent(onStart);
  useEffect(() => takeMenu({ turn: () => undefined, key: (lane) => lane > 0 && start() }), []);
  return (
    <section className="game title-screen" onClick={onStart}>
      <TitleArt />
      <p className="title-start">鍵盤か START を押してください</p>
      <p className="title-state"><span>{connectedGamepad ?? 'キーボード（コントローラーは、つないでボタンを押すと使えます）'}</span><span>版 {__APP_VERSION__}</span></p>
    </section>
  );
}

interface ModeSelectProps {
  menu: MenuId;
  look: MenuStyle;
  onOpen: (mode: Mode) => void;
  onBack: () => void;
}

/** モードセレクト（SCR-003）。右の列を皿で選ぶ。中の項目も、同じ画面で選ぶ */
export function ModeSelect({ menu, look, onOpen, onBack }: ModeSelectProps) {
  const { title, info, items } = MENUS[menu];
  const [at, setAt] = useState(() => chosenAt(menu));
  const pick = (i: number) => {
    const next = ((i % items.length) + items.length) % items.length;
    choose(menu, next);
    setAt(next);
  };
  const turn = useEffectEvent((by: number) => pick(at + by));
  const key = useEffectEvent((lane: number) => {
    if (lane % 2 === 1) onOpen(items[at]);
    else if (lane > 0) onBack();
  });
  useEffect(() => takeMenu({ turn: (by) => turn(by), key: (lane) => key(lane) }), []);
  const onWheel = useWheelStep((by) => pick(at + by));
  const now = items[at];
  const list = (
    <ul className="mode-list" role="listbox" aria-label={title} onWheel={onWheel}>
      {items.map((m, i) => (
        <li key={m.to} role="option" aria-selected={i === at} className={i === at ? 'current' : ''} onMouseMove={(e) => i !== at && (e.movementX !== 0 || e.movementY !== 0) && pick(i)} onClick={() => onOpen(m)}>{m.name}</li>
      ))}
    </ul>
  );
  if (look === 'overlay') {
    return (
      <section className="game title-screen mode-overlay">
        <TitleArt />
        <div className="mode-over">
          {list}
          <p className="mode-text">{now.text}</p>
        </div>
        <KeyGuide items={MENU_GUIDE} />
      </section>
    );
  }
  return (
    <GameFrame title={title} info={info} guide={MENU_GUIDE} onBack={onBack} className="mode-select">
      <div className="mode-now">
        <div className="mode-en">{now.en}</div>
        <h2>{now.name}</h2>
        <p className="mode-text">{now.text}</p>
      </div>
      {list}
    </GameFrame>
  );
}
