/**
 * 止まっている画面を、専用コントローラーとキーボードで動かすための受け渡し（docs/specs/controls.md の NAV）。
 * 選曲リストのように自分で動きを決める画面は takeMenuInput で受け取る。受け取る画面がなければ focusNav が、ボタンを順に選ぶ
 */
export type MenuMove = 'up' | 'down' | 'open' | 'back';
export interface MenuHandler {
  /** 1本ぶん動かす */
  turn: (by: 1 | -1) => void;
  /** 1〜7鍵 */
  key: (lane: number) => void;
  /** E3・E4。使う画面だけが持つ */
  extra?: (button: 'e3' | 'e4') => void;
  /** リザルトの上に開く画面（リプレイ）。ほかの画面が下にあっても、先に受け取る */
  overlay?: boolean;
}

const handlers: MenuHandler[] = [];
let turned = 0;
/** 1本ぶん動く、皿の回転量。beatoraja の初めの設定と同じ、8ビットの軸の3目盛り（3/127）に、皿の感度の初めの値 180 を掛けたもの */
export const TURN = (3 / 127) * 180;

/** 受け取りを始める。後から受け取った画面が優先。返した関数を呼ぶと、やめる */
export function takeMenu(next: MenuHandler): () => void {
  handlers.push(next);
  turned = 0;
  return () => {
    const at = handlers.indexOf(next);
    if (at >= 0) handlers.splice(at, 1);
  };
}

/** 動きが「上下・開く・戻る」だけの画面 */
export const takeMenuInput = (next: (move: MenuMove) => void): (() => void) =>
  takeMenu({ turn: (by) => next(by > 0 ? 'down' : 'up'), key: (lane) => next(lane % 2 === 1 ? 'open' : 'back') });

/** 皿の回転を、1本ずつに区切る */
export function eachTurn(amount: number, move: (by: 1 | -1) => void): void {
  if (Math.sign(amount) !== Math.sign(turned)) turned = 0;
  turned += amount;
  // 3目盛りちょうどのときに、足し算の誤差で足りなくならないようにする
  for (; Math.abs(turned) >= TURN - 1e-6; turned -= Math.sign(turned) * TURN) move(turned > 0 ? 1 : -1);
}

/** 受け取る画面がなければ null */
export const menuHandler = (): MenuHandler | null => handlers.at(-1) ?? null;

/** 矢印・Enter・Esc を、コントローラーの操作に読み替える。使わないキーなら false */
export function keyMenu(code: string): boolean {
  const handler = menuHandler();
  if (!handler) return false;
  const lane = ({ Enter: 1, NumpadEnter: 1, ArrowRight: 1, Escape: 2, Backspace: 2, ArrowLeft: 2 } as Partial<Record<string, number>>)[code];
  const by = ({ ArrowUp: -1, ArrowDown: 1 } as const)[code as 'ArrowUp'];
  if (by) handler.turn(by);
  else if (lane) handler.key(lane);
  else return false;
  return true;
}
