import { describe, expect, it } from 'vitest';
import { DEFAULT_KEYBOARD, KeyboardInput, bindKey, laneOfCode, parseKeyboard } from '../keyboard';
import type { KeyboardActions } from '../keyboard';

const play = () => {
  const log: string[] = [];
  const actions: KeyboardActions = {
    lane: (lane, kind) => void log.push(`${lane}${kind === 'press' ? '+' : '-'}`),
    toggleSudden: () => void log.push('SUD'),
    toggleFhs: () => void log.push('FHS'),
    adjustHiSpeed: (d) => void log.push(`HS${d}`),
    moveCover: (n) => void log.push(`C${Math.sign(n)}`),
  };
  const input = new KeyboardInput();
  const side = DEFAULT_KEYBOARD.sides['1P'];
  return {
    log,
    down: (code: string, at = 0, repeat = false) => input.down(code, repeat, at, side, actions),
    up: (code: string) => input.up(code, actions),
    releaseAll: () => input.releaseAll(actions),
  };
};

describe('キーボード', () => {
  it('1P・2P とも、7鍵と皿にそろって割り当ててある', () => {
    for (const side of Object.values(DEFAULT_KEYBOARD.sides)) {
      expect([...side.keys, ...side.scratch].map((c) => laneOfCode(side, c))).toEqual([1, 2, 3, 4, 5, 6, 7, 0, 0]);
    }
    expect(laneOfCode(DEFAULT_KEYBOARD.sides['1P'], 'KeyQ')).toBeNull();
  });

  it('押しっぱなしの繰り返しは、1回の打鍵にする', () => {
    const k = play();
    k.down('KeyZ');
    k.down('KeyZ', 500, true);
    k.up('KeyZ');
    expect(k.log).toEqual(['1+', '1-']);
    expect(k.down('KeyP')).toBe(false);
  });

  it('皿は2つのキーを交互に押せて、両方離すまで離したことにならない', () => {
    const k = play();
    k.down('ShiftLeft');
    k.down('ControlLeft');
    k.up('ShiftLeft');
    k.up('ControlLeft');
    expect(k.log).toEqual(['0+', '0+', '0-']);
  });

  it('Enter と一緒の操作は、打鍵にしない', () => {
    const k = play();
    k.down('Enter', 0);
    k.down('KeyS');
    k.up('KeyS');
    k.down('KeyZ');
    k.down('ArrowDown');
    k.down('Backspace');
    k.up('Enter');
    expect(k.log).toEqual(['HS1', 'HS-1', 'C1', 'FHS']);
    // ほかの操作に使った直後の Enter は、2回押しに数えない
    k.down('Enter', 100);
    k.up('Enter');
    expect(k.log).not.toContain('SUD');
    k.down('Enter', 300);
    expect(k.log.at(-1)).toBe('SUD');
  });

  it.each(['Tab', 'KeyQ', 'Enter'])('START は、プレイ中も %s で同じ', (start) => {
    const k = play();
    k.down(start, 0);
    k.down('KeyS');
    k.down('KeyW');
    k.up(start);
    k.down('KeyS');
    expect(k.log).toEqual(['HS1', 'FHS', '2+']);
  });

  it('START・SELECT のキーを鍵盤に割り当てると、鍵盤になる', () => {
    const log: string[] = [];
    const actions: KeyboardActions = { lane: (lane) => void log.push(String(lane)), toggleSudden: () => undefined, toggleFhs: () => void log.push('FHS'), adjustHiSpeed: () => undefined, moveCover: () => undefined };
    const side = bindKey(DEFAULT_KEYBOARD, '1P', 0, 'KeyQ').sides['1P'];
    expect(new KeyboardInput().down('KeyQ', false, 0, side, actions)).toBe(true);
    expect(log).toEqual(['1']);
  });

  it('画面を離れたら、押しているキーをすべて離す', () => {
    const k = play();
    k.down('KeyZ');
    k.down('KeyV');
    k.releaseAll();
    k.up('KeyZ');
    expect(k.log).toEqual(['1+', '7+', '1-', '7-']);
  });

  it('割り当てを変えると前の場所から外れ、壊れた保存は標準に戻る', () => {
    const next = bindKey(DEFAULT_KEYBOARD, '1P', 0, 'KeyV');
    expect(next.sides['1P'].keys).toEqual(['KeyV', 'KeyS', 'KeyX', 'KeyD', 'KeyC', 'KeyF', '']);
    expect(laneOfCode(next.sides['1P'], '')).toBeNull();
    expect(parseKeyboard(JSON.parse(JSON.stringify(next)))).toEqual(next);
    expect(parseKeyboard({ sides: { '1P': { keys: ['Space'], scratch: [] } } })).toEqual(DEFAULT_KEYBOARD);
    expect(parseKeyboard(null)).toEqual(DEFAULT_KEYBOARD);
  });
});
