import { storageKey } from './identity';
import type { InputEdgeKind, PlaySide } from './types';
import { storage } from '../platform/storage';

/** 皿は2つのキー。交互に押せば、皿を往復させるのと同じになる */
export interface SideKeys {
  keys: string[];
  scratch: string[];
}
export interface KeyboardMapping {
  sides: Record<PlaySide, SideKeys>;
  /** コントローラーをつないでいる間も、キーボードで叩けるようにする */
  always: boolean;
}

/** 並びは INFINITAS の初期設定と同じ。2P の逆回転だけは、右Ctrl＋N で新しい窓が開いてしまうので「/」にする */
export const DEFAULT_KEYBOARD: KeyboardMapping = {
  sides: {
    '1P': { keys: ['KeyZ', 'KeyS', 'KeyX', 'KeyD', 'KeyC', 'KeyF', 'KeyV'], scratch: ['ShiftLeft', 'ControlLeft'] },
    '2P': { keys: ['KeyB', 'KeyH', 'KeyN', 'KeyJ', 'KeyM', 'KeyK', 'Comma'], scratch: ['ShiftRight', 'Slash'] },
  },
  always: false,
};

/** 再生や設定の操作に使うので、鍵盤には割り当てられないキー */
const RESERVED: ReadonlySet<string> = new Set(['Space', 'Enter', 'Escape', 'Tab', 'Backspace', 'ArrowUp', 'ArrowDown', 'MetaLeft', 'MetaRight', 'F5', 'F11', 'F12']);
export const canBind = (code: string): boolean => code !== '' && !RESERVED.has(code);

const KEY = storageKey('keyboard-mapping-v1');

export function parseKeyboard(raw: unknown): KeyboardMapping {
  const side = (s: PlaySide): SideKeys | null => {
    const v = (raw as Partial<KeyboardMapping> | null)?.sides?.[s];
    const ok = (list: unknown, n: number): list is string[] => Array.isArray(list) && list.length === n && list.every((c) => typeof c === 'string' && (c === '' || canBind(c)));
    return ok(v?.keys, 7) && ok(v?.scratch, 2) ? { keys: [...v.keys], scratch: [...v.scratch] } : null;
  };
  return {
    sides: { '1P': side('1P') ?? DEFAULT_KEYBOARD.sides['1P'], '2P': side('2P') ?? DEFAULT_KEYBOARD.sides['2P'] },
    always: (raw as Partial<KeyboardMapping> | null)?.always === true,
  };
}

export function loadKeyboard(): KeyboardMapping {
  try {
    return parseKeyboard(JSON.parse(storage.getItem(KEY) ?? 'null'));
  } catch {
    return DEFAULT_KEYBOARD;
  }
}
export function saveKeyboard(mapping: KeyboardMapping): void {
  try {
    storage.setItem(KEY, JSON.stringify(mapping));
  } catch {
    // 保存できなくても、開いている間は使える
  }
}

/** index は 0〜6 が鍵盤、7・8 が皿。同じキーを2か所に置かないよう、前の場所からは外す */
export function bindKey(mapping: KeyboardMapping, side: PlaySide, index: number, code: string): KeyboardMapping {
  const { keys, scratch } = mapping.sides[side];
  const all = [...keys, ...scratch].map((c, i) => (i === index ? code : c === code ? '' : c));
  return { ...mapping, sides: { ...mapping.sides, [side]: { keys: all.slice(0, 7), scratch: all.slice(7) } } };
}

export function laneOfCode({ keys, scratch }: SideKeys, code: string): number | null {
  if (code === '') return null;
  const key = keys.indexOf(code);
  return key >= 0 ? key + 1 : scratch.includes(code) ? 0 : null;
}

const NAMES: Record<string, string> = {
  ShiftLeft: '左Shift', ShiftRight: '右Shift', ControlLeft: '左Ctrl', ControlRight: '右Ctrl', AltLeft: '左Alt', AltRight: '右Alt',
  Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: ':', BracketLeft: '@', BracketRight: '[', Backslash: ']', IntlRo: '\\', IntlYen: '¥', Minus: '-', Equal: '^',
};
export const codeName = (code: string): string => (code === '' ? 'なし' : (NAMES[code] ?? code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'テンキー ')));

export interface KeyboardActions {
  lane: (lane: number, kind: InputEdgeKind) => void;
  toggleSudden: () => void;
  toggleFhs: () => void;
  adjustHiSpeed: (direction: 1 | -1) => void;
  /** 正の数で、レーンカバー（なければ判定ライン）を下げる */
  moveCover: (steps: number) => void;
}

/** START・SELECT に当たるキー。どの場面でも同じ（beatoraja の初めの設定と同じ並び）。鍵盤に割り当ててあれば、鍵盤が勝つ */
export const START_KEYS: readonly string[] = ['Tab', 'KeyQ'];
export const SELECT_KEYS: readonly string[] = ['KeyW'];

const DOUBLE_TAP_MS = 320;
const COVER_STEP = 5;

/** 叩いているキーを覚え、レーンの入力と START（Tab・Q。プレイ中は Enter も）の操作に分ける */
export class KeyboardInput {
  private held = new Map<string, number>();
  private starts = new Set<string>();
  private enterUsed = false;
  private lastEnterMs = -1e9;

  /** START を押したままか。押している間の Backspace は、戻る操作ではなく FHS */
  modified(): boolean {
    return this.starts.size > 0;
  }

  /** 使ったら true。呼んだ側は、ブラウザの既定の動きを止める */
  down(code: string, repeat: boolean, nowMs: number, side: SideKeys, actions: KeyboardActions): boolean {
    const free = laneOfCode(side, code) === null;
    if (code === 'Enter' || (free && START_KEYS.includes(code))) {
      if (repeat) return true;
      this.starts.add(code);
      if (nowMs - this.lastEnterMs <= DOUBLE_TAP_MS && !this.enterUsed) {
        actions.toggleSudden();
        this.lastEnterMs = -1e9;
      } else this.lastEnterMs = nowMs;
      this.enterUsed = false;
      return true;
    }
    if (this.modified()) {
      if (code === 'ArrowUp' || code === 'ArrowDown') {
        this.enterUsed = true;
        actions.moveCover(code === 'ArrowDown' ? COVER_STEP : -COVER_STEP);
        return true;
      }
      if (code === 'Backspace' || (free && SELECT_KEYS.includes(code))) {
        this.enterUsed = true;
        if (!repeat) actions.toggleFhs();
        return true;
      }
    }
    const lane = laneOfCode(side, code);
    if (lane === null) return false;
    if (repeat || this.held.has(code)) return true;
    if (this.modified() && lane > 0) {
      this.enterUsed = true;
      actions.adjustHiSpeed(lane % 2 === 0 ? 1 : -1);
      return true;
    }
    this.held.set(code, lane);
    actions.lane(lane, 'press');
    return true;
  }

  /** 皿の2つのキーを押し替えている間は、離したことにしない */
  up(code: string, actions: Pick<KeyboardActions, 'lane'>): void {
    this.starts.delete(code);
    const lane = this.held.get(code);
    if (lane === undefined) return;
    this.held.delete(code);
    if (![...this.held.values()].includes(lane)) actions.lane(lane, 'release');
  }

  releaseAll(actions: Pick<KeyboardActions, 'lane'>): void {
    this.starts.clear();
    for (const code of [...this.held.keys()]) this.up(code, actions);
  }
}
