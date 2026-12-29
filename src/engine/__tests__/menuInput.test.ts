import { describe, expect, it } from 'vitest';
import { keyMenu, pressMenu, takeMenuInput, turnMenu } from '../../menuInput';

describe('選曲画面のコントローラー操作', () => {
  it('受け取る画面がなければ、何もせずに false を返す', () => {
    expect([turnMenu(100), pressMenu(1)]).toEqual([false, false]);
  });
  it('皿で1曲ずつ動き、白鍵で決定、黒鍵で戻る。逆に回すと、ためた分は消える', () => {
    const moves: string[] = [];
    const stop = takeMenuInput((m) => moves.push(m));
    turnMenu(10);
    turnMenu(-10);
    turnMenu(-10);
    pressMenu(1);
    pressMenu(2);
    turnMenu(32);
    expect(moves).toEqual(['up', 'open', 'back', 'down', 'down']);
    expect(pressMenu(0)).toBe(false);
    stop();
    expect(pressMenu(1)).toBe(false);
  });
  it('キーボードの矢印・Enter・Esc・Backspace でも、同じように動く', () => {
    const moves: string[] = [];
    const stop = takeMenuInput((m) => moves.push(m));
    expect(['ArrowUp', 'ArrowDown', 'Enter', 'Escape', 'Backspace'].every(keyMenu)).toBe(true);
    expect(keyMenu('KeyQ')).toBe(false);
    expect(moves).toEqual(['up', 'down', 'open', 'back', 'back']);
    stop();
    expect(keyMenu('Enter')).toBe(false);
  });
});
