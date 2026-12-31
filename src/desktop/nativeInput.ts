import { Channel, invoke } from '@tauri-apps/api/core';
import type { InputPort, KeyHandlers, KeyPress, PadState } from '../platform/input';
import type { NativeClock } from './nativeClock';
import { KeySources } from './keySources';
import { CODE_OF, SCAN_OF } from './scanCodes';

type Message =
  | { kind: 'key'; scan: number; down: boolean; atSec: number }
  | { kind: 'button'; button: number; down: boolean; atSec: number }
  | { kind: 'axis'; axis: number; value: number; atSec: number }
  | { kind: 'pad'; name: string | null; buttons: number; axes: number; atSec: number }
  | { kind: 'closing' }
  | { kind: 'left' };

type PadMessage = Exclude<Message, { kind: 'key' | 'closing' | 'left' }>;

/** コントローラーの今の状態に、届いた変化を1つ重ねる */
export function applyPad(pad: PadState | null, m: PadMessage, atMs: number): PadState | null {
  if (m.kind === 'pad') {
    if (m.name === null) return null;
    return { id: m.name, axes: new Array<number>(m.axes).fill(Number.NaN), buttons: Array.from({ length: m.buttons }, () => ({ pressed: false })), timestamp: atMs };
  }
  if (!pad) return null;
  return m.kind === 'axis'
    ? { ...pad, axes: pad.axes.with(m.axis, m.value), timestamp: atMs }
    : { ...pad, buttons: pad.buttons.map((b, i) => (i === m.button ? { pressed: m.down } : b)), timestamp: atMs };
}

/** キーボードとコントローラーを Rust から受け取る。時刻は、Windows が受け取った瞬間のもの */
export async function openNativeInput(clock: NativeClock, closing: () => void, left: () => void): Promise<InputPort> {
  let pad: PadState | null = null;
  const waiting: { message: PadMessage; atMs: number }[] = [];
  const listeners = new Set<KeyHandlers>();
  const held = new Set<string>();
  const sources = new KeySources((code) => SCAN_OF.has(code));

  const deliver = (code: string, down: boolean, timeStamp: number) => {
    let stopped = false;
    const has = (name: string) => held.has(`${name}Left`) || held.has(`${name}Right`);
    const press: KeyPress = {
      code, timeStamp, repeat: false, defaultPrevented: false,
      ctrlKey: has('Control'), metaKey: has('Meta'), shiftKey: has('Shift'), altKey: has('Alt'),
      target: document.activeElement ?? document.body,
      preventDefault: () => undefined,
      stopImmediatePropagation: () => {
        stopped = true;
      },
    };
    for (const l of [...listeners].sort((a, b) => Number(b.first ?? false) - Number(a.first ?? false))) {
      if (stopped) return;
      if (down) l.down(press);
      else l.up?.(press);
    }
  };

  const channel = new Channel<Message>();
  channel.onmessage = (m) => {
    if (m.kind === 'closing') return closing();
    if (m.kind === 'left') return left();
    const atMs = clock.toPerfMs(m.atSec);
    if (m.kind !== 'key') return void waiting.push({ message: m, atMs });
    const code = CODE_OF.get(m.scan);
    if (!code) return;
    if (m.down) held.add(code);
    else held.delete(code);
    if (sources.raw(code, m.down, performance.now())) deliver(code, m.down, atMs);
  };

  // 最初に登録するので、ほかのどの受け取り手よりも先に、二重に届いた分を取り除ける
  const isTyping = (t: EventTarget | null) => t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement;
  const filter = (down: boolean) => (e: KeyboardEvent) => {
    if (sources.page(e.code, down, { repeat: e.repeat, typing: isTyping(e.target), nowMs: performance.now() })) return;
    // Alt+F4 のような、窓の操作は残す
    if (!e.altKey) e.preventDefault();
    e.stopImmediatePropagation();
  };
  window.addEventListener('keydown', filter(true), { capture: true });
  window.addEventListener('keyup', filter(false), { capture: true });
  await invoke('listen', { channel });

  return {
    exact: true,
    pads: () => [pad],
    eachChange: (step) => {
      for (const { message, atMs } of waiting.splice(0)) {
        // 皿が止まったことは、時間がたって分かる。次に動くより前に気づけるようにする
        step(atMs);
        pad = applyPad(pad, message, atMs);
        step(atMs);
      }
      step(performance.now());
    },
    setPlaying: (playing) => {
      sources.playing = playing;
    },
    setLanes: ({ codes, buttons, axis, muteButtons }) =>
      void invoke('key_lanes', {
        lanes: { keys: codes.flatMap(([code, lane]) => (SCAN_OF.has(code) ? [[SCAN_OF.get(code), lane]] : [])), buttons, axis, muteButtons, muteKey: SCAN_OF.get('Enter') },
      }),
    listenKeys: (handlers) => {
      const { down, up, first = false } = handlers;
      listeners.add(handlers);
      window.addEventListener('keydown', down, { capture: first });
      if (up) window.addEventListener('keyup', up, { capture: first });
      return () => {
        listeners.delete(handlers);
        window.removeEventListener('keydown', down, { capture: first });
        if (up) window.removeEventListener('keyup', up, { capture: first });
      };
    },
  };
}
