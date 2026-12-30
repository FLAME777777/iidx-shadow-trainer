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
  /** 1つ1つの変化の時刻まで分かる。false なら、コントローラーは画面を描くたびに読む */
  readonly exact: boolean;
  /**
   * 前に呼んでからのコントローラーの変化を、古い順に1つずつ pads へ反映し、そのたびに呼ぶ。
   * 時刻は performance.now() の目盛り。分からなければ null
   */
  eachChange: (step: (atMs: number | null) => void) => void;
  /** 再生中かどうか。変わらなくても、毎コマ伝えてよい */
  setPlaying: (playing: boolean) => void;
  setLanes: (lanes: LaneInputs) => void;
}

/** どの入力が、どのレーンか。叩いた音を、画面を通さずに鳴らすのに使う */
export interface LaneInputs {
  codes: readonly (readonly [code: string, lane: number])[];
  buttons: readonly (readonly [button: number, lane: number])[];
  axis: number | null;
  /** 押している間は設定の操作になり、鍵盤の音が鳴らないボタン */
  muteButtons: readonly number[];
}

const webInput: InputPort = {
  exact: false,
  eachChange: (step) => step(null),
  setPlaying: () => undefined,
  setLanes: () => undefined,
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
  get exact() {
    return current.exact;
  },
  eachChange: (step) => current.eachChange(step),
  setPlaying: (playing) => current.setPlaying(playing),
  setLanes: (lanes) => current.setLanes(lanes),
  pads: () => current.pads(),
  listenKeys: (handlers) => current.listenKeys(handlers),
};
