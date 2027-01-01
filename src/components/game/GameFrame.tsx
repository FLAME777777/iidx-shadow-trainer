import type { ReactNode } from 'react';
import type { Guide } from '../../app/keyGuide';

/** 画面の下の、鍵の案内。今の画面で使えるものだけを出す */
export function KeyGuide({ items }: { items: readonly Guide[] }) {
  return (
    <footer className="game-keys">
      {items.map((g) => <span key={g.keys}><b>{g.keys}</b>{g.text}</span>)}
    </footer>
  );
}

interface GameFrameProps {
  title: string;
  info?: ReactNode;
  /** 見出しの右端 */
  aside?: ReactNode;
  guide: readonly Guide[];
  /** マウスで1つ戻る。なければボタンを出さない */
  onBack?: () => void;
  className?: string;
  /** 道具の画面。中身が縦に流れる */
  tool?: boolean;
  children: ReactNode;
}

/** ゲーム用の画面の共通の枠。見出し、判定ラインの線、中身、鍵の案内（docs/specs/screens.md） */
export function GameFrame({ title, info, aside, guide, onBack, className = '', tool = false, children }: GameFrameProps) {
  return (
    <section className={`game ${className}`}>
      <header className="game-head">
        {onBack && <button className="game-back" onClick={onBack}>戻る</button>}
        <h1>{title}</h1>
        {info && <div className="game-info">{info}</div>}
        {aside && <div className="game-aside">{aside}</div>}
      </header>
      <div className={tool ? 'home-container' : 'game-body'}>{children}</div>
      <KeyGuide items={guide} />
    </section>
  );
}
