/** 選曲画面を、専用コントローラーで動かすための受け渡し。画面が受け取る間だけ、皿と鍵盤の入力を渡す */
export type MenuMove = 'up' | 'down' | 'open' | 'back';

let handler: ((move: MenuMove) => void) | null = null;
let turned = 0;
/** 1曲ぶん動く、皿の回転量 */
const TURN = 15;

/** 受け取りを始める。返した関数を呼ぶと、やめる */
export function takeMenuInput(next: (move: MenuMove) => void): () => void {
  handler = next;
  turned = 0;
  return () => {
    if (handler === next) handler = null;
  };
}

/** 皿の回転。受け取る画面がなければ false */
export function turnMenu(amount: number): boolean {
  if (!handler) return false;
  if (Math.sign(amount) !== Math.sign(turned)) turned = 0;
  turned += amount;
  for (; Math.abs(turned) >= TURN; turned -= Math.sign(turned) * TURN) handler(turned > 0 ? 'down' : 'up');
  return true;
}

/** キーボードの矢印・Enter・Esc を、選曲画面の操作に読み替える。使わないキーなら false */
export function keyMenu(code: string): boolean {
  const move = ({ ArrowUp: 'up', ArrowDown: 'down', Enter: 'open', NumpadEnter: 'open', Escape: 'back', Backspace: 'back' } as Partial<Record<string, MenuMove>>)[code];
  if (!handler || !move) return false;
  handler(move);
  return true;
}

/** 白鍵で決定、黒鍵で戻る。皿（0）は turnMenu が受け持つ */
export function pressMenu(lane: number): boolean {
  if (!handler || lane === 0) return false;
  handler(lane % 2 === 1 ? 'open' : 'back');
  return true;
}
