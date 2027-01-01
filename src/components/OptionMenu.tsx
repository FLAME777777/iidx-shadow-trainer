import type { OptionPanel } from '../engine/gamepad';
import type { PlaySide } from '../engine/types';

/** 鍵盤で変える、1つの設定（OPT-001〜003） */
export interface OptionBox {
  name: string;
  /** down は次へ、up は前へ。並びは画面に出す順 */
  keys: { lane: number; mark: string }[];
  /** 選べるもの。数字だけのものは value を出す */
  choices?: readonly { id: string; label: string; desc?: string }[];
  at?: string;
  value?: string;
  note?: string;
  disabled?: boolean;
  /** 記録への影響。none: なし / split: 自己ベストを別に数える / lost: 残らない */
  record?: 'none' | 'split' | 'lost';
  change: (by: 1 | -1) => void;
}
export interface OptionPage {
  title: string;
  info: string;
  boxes: OptionBox[];
  /** 皿で選ぶもの */
  wheel?: { name: string; note: string; choices: readonly { id: string; label: string }[]; at: string; change: (by: 1 | -1) => void };
}

const RECORDS = { none: '記録はふつうに残る', split: '記録は残り、自己ベストは値ごとに別', lost: '記録に残らない' } as const;
const valueOf = (b: OptionBox): string => b.choices?.find((c) => c.id === b.at)?.label ?? b.value ?? '';

/** 候補が3つ以上ある項目の、候補の列 */
function Column({ name, keys, choices, at, note, off }: { name: string; keys: string; choices: readonly { id: string; label: string; desc?: string }[]; at: string; note?: string; off?: boolean }) {
  return (
    <section className={`option-column ${off ? 'off' : ''}`}>
      <h3><small>{keys}</small>{name}</h3>
      <ul>{choices.map((c) => <li key={c.id} className={c.id === at ? 'on' : ''}>{c.label}</li>)}</ul>
      <p>{choices.find((c) => c.id === at)?.desc ?? note}</p>
    </section>
  );
}

/** START・SELECT を押している間だけ出す、オプションの画面。下の鍵盤の図の、押す鍵のところに、変わる項目と今の値を置く（SCR-005） */
export function OptionMenu({ panel, page, side }: { panel: Exclude<OptionPanel, 0>; page: OptionPage; side: PlaySide }) {
  const { boxes, wheel } = page;
  const label = (lane: number) => {
    const box = boxes.find((b) => b.keys.some((k) => k.lane === lane));
    if (!box) return <div key={lane} className="option-label" />;
    const second = box.keys[0].lane !== lane;
    return (
      <div key={lane} className={`option-label ${box.disabled ? 'off' : ''} ${second ? 'second' : ''}`}>
        <span>{box.name}</span>
        <strong>{valueOf(box)}</strong>
        {!second && box.disabled && <small>今は変えられません</small>}
        {!second && !box.disabled && box.record && <small className={box.record}>{RECORDS[box.record]}</small>}
        {!second && !box.disabled && !box.record && !box.choices?.some((c) => c.desc) && box.note && <small>{box.note}</small>}
      </div>
    );
  };
  const keyOf = (lane: number) => {
    const box = boxes.find((b) => b.keys.some((k) => k.lane === lane));
    return <div key={lane} className={`option-key ${lane % 2 === 0 ? 'black' : ''} ${box && !box.disabled ? '' : 'idle'}`}><em>{box?.keys.find((k) => k.lane === lane)?.mark}</em><small>{lane}</small></div>;
  };
  return (
    <div className={`game option-menu option-${panel}`} role="dialog" aria-label={page.title}>
      <header className="game-head"><h1>{page.title}</h1><div className="game-info">{page.info}</div></header>
      <div className="option-columns">
        {wheel && <Column name={wheel.name} keys="皿" choices={wheel.choices} at={wheel.at} note={wheel.note} />}
        {boxes.filter((b) => b.choices && b.choices.length > 2).map((b) => <Column key={b.name} name={b.name} keys={b.keys.map((k) => `${k.lane}鍵`).join('・')} choices={b.choices!} at={b.at!} note={b.note} off={b.disabled} />)}
      </div>
      <div className={`option-deck ${side === '2P' ? 'right' : ''}`}>
        <div className={`option-disc ${wheel ? '' : 'idle'}`}><span>皿</span>{wheel && <><small>{wheel.name}</small><strong>{wheel.choices.find((c) => c.id === wheel.at)?.label}</strong></>}</div>
        <div className="option-keyboard">
          <div className="option-row black">{[2, 4, 6].map(label)}</div>
          <div className="option-keys black">{[2, 4, 6].map(keyOf)}</div>
          <div className="option-keys">{[1, 3, 5, 7].map(keyOf)}</div>
          <div className="option-row">{[1, 3, 5, 7].map(label)}</div>
        </div>
      </div>
    </div>
  );
}
