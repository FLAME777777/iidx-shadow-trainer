import { describe, expect, it } from 'vitest';
import { MENUS, chosenAt, isMenu, parentScreen, rememberPath } from '../modes';
import type { Screen } from '../modes';

describe('画面の階層（SCR-001）', () => {
  const leaves = Object.values(MENUS).flatMap((m) => m.items).map((m) => m.to).filter((to): to is Screen => to !== 'controller');

  it('どの画面も1か所だけにあり、戻り続けるとタイトルに着く', () => {
    expect(new Set(leaves).size).toBe(leaves.length);
    for (const screen of leaves) {
      let at = screen;
      let steps = 0;
      for (; at !== 'title'; at = parentScreen(at)) expect(++steps).toBeLessThan(4);
    }
    expect(parentScreen('title')).toBe('title');
  });

  it('中の項目がある画面は、どれかの項目から開ける', () => {
    for (const menu of Object.keys(MENUS)) if (menu !== 'mode') expect(leaves).toContain(menu);
    expect(leaves.filter(isMenu)).toHaveLength(3);
  });

  it('別の道で開いた画面から戻ると、その項目が選ばれている', () => {
    rememberPath('tournament');
    expect(MENUS['menu-versus'].items[chosenAt('menu-versus')].to).toBe('tournament');
    expect(MENUS.mode.items[chosenAt('mode')].to).toBe('menu-versus');
  });
});
