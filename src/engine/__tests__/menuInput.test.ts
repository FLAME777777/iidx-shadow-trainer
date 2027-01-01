import { describe, expect, it } from 'vitest';
import { TURN, eachTurn, keyMenu, menuHandler, takeMenu, takeMenuInput } from '../../menuInput';

describe('選曲画面の操作の受け渡し（NAV-001〜003）', () => {
  it('受け取る画面がなければ、キーは使わない', () => {
    expect([menuHandler(), keyMenu('Enter')]).toEqual([null, false]);
  });
  it('皿は3目盛りで1本。逆に回すと、ためた分は消える', () => {
    const moves: number[] = [];
    const move = (by: number) => moves.push(by);
    const tick = 180 / 127;
    for (const ticks of [1, 1, -1, -1, -1, 7]) for (let i = 0; i < Math.abs(ticks); i++) eachTurn(Math.sign(ticks) * tick, move);
    expect(moves).toEqual([-1, 1, 1]);
    expect(TURN).toBeCloseTo(3 * tick);
  });
  it('白鍵で決定、黒鍵で戻る。後から受け取った画面が優先で、やめると前の画面に戻る', () => {
    const moves: string[] = [];
    const stop = takeMenuInput((m) => moves.push(m));
    menuHandler()!.key(1);
    menuHandler()!.key(2);
    const stopInner = takeMenu({ turn: () => undefined, key: (lane) => moves.push(`中${lane}`) });
    menuHandler()!.key(5);
    stopInner();
    menuHandler()!.turn(1);
    expect(moves).toEqual(['open', 'back', '中5', 'down']);
    stop();
    expect(menuHandler()).toBeNull();
  });
  it('矢印・Enter・Esc・Backspace でも、同じように動く', () => {
    const moves: string[] = [];
    const stop = takeMenuInput((m) => moves.push(m));
    expect(['ArrowUp', 'ArrowDown', 'Enter', 'ArrowRight', 'Escape', 'Backspace', 'ArrowLeft'].every(keyMenu)).toBe(true);
    expect(keyMenu('KeyQ')).toBe(false);
    expect(moves).toEqual(['up', 'down', 'open', 'open', 'back', 'back', 'back']);
    stop();
  });
});
