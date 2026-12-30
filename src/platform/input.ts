/** つないでいるコントローラー1台の、今の状態 */
export interface PadState {
  readonly id: string;
  readonly axes: readonly number[];
  readonly buttons: readonly { readonly pressed: boolean }[];
  /** 機器が最後に変わった時刻 */
  readonly timestamp: number;
}

/** キーを1回押した（離した）こと */
export type KeyPress = Pick<
  KeyboardEvent,
  'code' | 'repeat' | 'timeStamp' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey' | 'target' | 'defaultPrevented' | 'preventDefault' | 'stopImmediatePropagation'
>;

export interface KeyHandlers {
  down: (press: KeyPress) => void;
  up?: (press: KeyPress) => void;
  /** ほかの操作より先に受け取る */
  first?: boolean;
}

/** 打鍵の入口 */
export interface InputPort {
  pads: () => readonly (PadState | null)[];
  /** 戻り値を呼ぶと、聞くのをやめる */
  listenKeys: (handlers: KeyHandlers) => () => void;
}

const webInput: InputPort = {
  pads: () => (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function' ? [] : navigator.getGamepads()),
  listenKeys: ({ down, up, first = false }) => {
    window.addEventListener('keydown', down, { capture: first });
    if (up) window.addEventListener('keyup', up, { capture: first });
    return () => {
      window.removeEventListener('keydown', down, { capture: first });
      if (up) window.removeEventListener('keyup', up, { capture: first });
    };
  },
};

let current = webInput;

/** 入口を差し替える。null で、ブラウザの入力に戻す */
export function setInput(next: InputPort | null): void {
  current = next ?? webInput;
}

export const input: InputPort = {
  pads: () => current.pads(),
  listenKeys: (handlers) => current.listenKeys(handlers),
};
