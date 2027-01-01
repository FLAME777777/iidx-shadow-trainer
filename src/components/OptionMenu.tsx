import type { OptionPanel } from '../engine/gamepad';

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
  change: (by: 1 | -1) => void;
}
export interface OptionPage {
  title: string;
  info: string;
  boxes: OptionBox[];
  /** 皿で選ぶもの */
  wheel?: { name: string; note: string; choices: readonly { id: string; label: string }[]; at: string; change: (by: 1 | -1) => void };
}

const Key = ({ lane, mark }: { lane: number; mark: string }) => (
  <span className={`option-key ${lane % 2 === 0 ? 'black' : ''}`}><small>{lane}</small><em>{mark}</em></span>
);

function Box({ box }: { box: OptionBox }) {
  const now = box.choices?.find((c) => c.id === box.at);
  return (
    <section className={`option-box ${box.disabled ? 'locked' : ''}`}>
      <div className="option-keys">{box.keys.map((k) => <Key key={k.lane} {...k} />)}</div>
      <h3>{box.name}</h3>
      {box.choices ? (
        <ul>{box.choices.map((c) => <li key={c.id} className={c.id === box.at ? 'on' : ''}>{c.label}</li>)}</ul>
      ) : <div className="option-value"><strong>{box.value}</strong></div>}
      <p>{box.disabled ? '今は変えられません' : (now?.desc ?? box.note ?? '')}</p>
    </section>
  );
}

/** START・SELECT を押している間だけ出す、オプションの画面。形は beatoraja の OPTION MENU にならう */
export function OptionMenu({ panel, page }: { panel: Exclude<OptionPanel, 0>; page: OptionPage }) {
  return (
    <div className={`option-menu panel-${panel}`} role="dialog" aria-label={page.title}>
      <div className="option-info">{page.info}</div>
      <div className="option-body">
        {page.wheel && (
          <section className="option-wheel">
            <h3>{page.wheel.name}</h3>
            <p>{page.wheel.note}</p>
            <ul>{page.wheel.choices.map((c) => <li key={c.id} className={c.id === page.wheel!.at ? 'on' : ''}>{c.label}</li>)}</ul>
          </section>
        )}
        <div className="option-boxes">{page.boxes.map((b) => <Box key={b.name} box={b} />)}</div>
      </div>
      <div className="option-title">{page.title}</div>
    </div>
  );
}
