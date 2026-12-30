import { describe, expect, it } from 'vitest';
import type { PadState } from '../../platform/input';
import { DEFAULT_KEYBOARD } from '../../engine/keyboard';
import { KeySources } from '../keySources';
import { applyPad } from '../nativeInput';
import { interleave } from '../nativeSound';
import { CODE_OF, SCAN_OF } from '../scanCodes';

describe('鍵の届く道', () => {
  const page = (s: KeySources, down: boolean, nowMs: number, more = {}) => s.page('KeyZ', down, { repeat: false, typing: false, nowMs, ...more });
  const setup = (playing: boolean) => {
    const s = new KeySources((code) => code !== 'Unknown');
    s.playing = playing;
    return s;
  };

  it('1回の打鍵は、どちらが先に届いても1回だけ通る', () => {
    for (const playing of [false, true]) {
      for (const order of ['raw', 'page']) {
        const s = setup(playing);
        const passed: string[] = [];
        const raw = (down: boolean, at: number) => s.raw('KeyZ', down, at) && passed.push(down ? 'r+' : 'r-');
        const dom = (down: boolean, at: number) => page(s, down, at) && passed.push(down ? 'p+' : 'p-');
        for (const [down, at] of [[true, 0], [false, 30], [true, 60], [false, 90]] as const) {
          const [first, second] = order === 'raw' ? [raw, dom] : [dom, raw];
          first(down, at);
          second(down, at + 2);
        }
        const downs = passed.filter((x) => x.endsWith('+'));
        expect(downs).toEqual(playing ? ['r+', 'r+'] : ['p+', 'p+']);
        expect(new Set(passed.map((x) => x[1])).size).toBe(2);
      }
    }
  });

  it('打鍵の途中で再生が始まったり止まったりしても、二重にも抜けにもならない', () => {
    const start = setup(false);
    expect(page(start, true, 0)).toBe(true);
    start.playing = true;
    expect(start.raw('KeyZ', true, 3)).toBe(false);
    expect(start.raw('KeyZ', true, 200)).toBe(true);
    const stop = setup(true);
    expect(stop.raw('KeyZ', true, 0)).toBe(true);
    stop.playing = false;
    expect(page(stop, true, 3)).toBe(false);
    expect(stop.raw('KeyZ', false, 50)).toBe(true);
  });

  it('入力欄と、位置の分からない鍵は、再生中でも画面から通す', () => {
    const s = setup(true);
    expect(page(s, true, 0, { typing: true })).toBe(true);
    expect(s.page('Unknown', true, { repeat: false, typing: false, nowMs: 0 })).toBe(true);
  });
});

describe('PC版の入力と音の形', () => {
  it('鍵の位置の番号は重ならず、既定の割り当てをすべて含む', () => {
    expect(CODE_OF.size).toBe(SCAN_OF.size);
    expect([SCAN_OF.get('KeyZ'), SCAN_OF.get('ShiftRight'), SCAN_OF.get('ControlRight'), SCAN_OF.get('ScrollLock'), SCAN_OF.get('NumpadDecimal'), SCAN_OF.get('F12')]).toEqual([0x2c, 0x36, 0x11d, 0x46, 0x53, 0x58]);
    for (const { keys, scratch } of Object.values(DEFAULT_KEYBOARD.sides)) for (const code of [...keys, ...scratch]) expect(SCAN_OF.has(code), code).toBe(true);
  });

  it('届いた変化を1つずつ重ね、抜けたら消える', () => {
    let pad: PadState | null = applyPad(null, { kind: 'button', button: 0, down: true, atSec: 0 }, 0);
    expect(pad).toBeNull();
    pad = applyPad(pad, { kind: 'pad', name: '機器', buttons: 3, axes: 1, atSec: 0 }, 10);
    pad = applyPad(pad, { kind: 'button', button: 2, down: true, atSec: 0 }, 20);
    pad = applyPad(pad, { kind: 'axis', axis: 0, value: 0.5, atSec: 0 }, 30);
    expect(pad).toEqual({ id: '機器', axes: [0.5], buttons: [{ pressed: false }, { pressed: false }, { pressed: true }], timestamp: 30 });
    expect(applyPad(pad, { kind: 'pad', name: null, buttons: 0, axes: 0, atSec: 0 }, 40)).toBeNull();
  });

  it('片方だけの音は、両側から鳴る', () => {
    expect([...interleave(new Float32Array([1, 2]))]).toEqual([1, 1, 2, 2]);
    expect([...interleave(new Float32Array([1, 2]), new Float32Array([3, 4]))]).toEqual([1, 3, 2, 4]);
  });
});
