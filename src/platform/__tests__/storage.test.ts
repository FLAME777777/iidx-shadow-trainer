import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadPractices } from '../../engine/ability/practiceLog';
import { loadPlayHistory, savePlayHistory } from '../../engine/analytics';
import { putAll, getAll } from '../../engine/bms/bmsDb';
import { DEFAULT_CONTROLLER_MAPPING, loadControllerMapping, saveControllerMapping } from '../../engine/gamepad';
import { DEFAULT_KEYBOARD, loadKeyboard, saveKeyboard } from '../../engine/keyboard';
import { DEFAULT_PLAY_SETTINGS, loadPlaySettings, loadSavedCharts, savePlaySettings } from '../../engine/share';
import { openDatabase, setDatabaseFactory } from '../database';
import { setStore, storage } from '../storage';
import type { KeyValueStore } from '../storage';

function memory() {
  const kept = new Map<string, string>();
  const store: KeyValueStore = {
    getItem: (k) => kept.get(k) ?? null,
    setItem: (k, v) => void kept.set(k, v),
    removeItem: (k) => void kept.delete(k),
  };
  return { kept, store };
}

afterEach(() => {
  setStore(null);
  setDatabaseFactory(null);
  vi.unstubAllGlobals();
});

describe('設定の置き場所', () => {
  it('差し替えなければ、ブラウザの保存領域を使う', () => {
    const { kept, store } = memory();
    vi.stubGlobal('window', { localStorage: store });
    storage.setItem('a', '1');
    expect(kept.get('a')).toBe('1');
    expect(storage.getItem('a')).toBe('1');
    storage.removeItem('a');
    expect(storage.getItem('a')).toBeNull();
  });

  it('差し替えると、設定・ボタン・キーボードがそこへ入り、そこから戻る', () => {
    const { kept, store } = memory();
    setStore(store);
    savePlaySettings({ ...DEFAULT_PLAY_SETTINGS, greenNumber: 287, side: '2P' });
    saveControllerMapping({ ...DEFAULT_CONTROLLER_MAPPING, e1: 5 });
    saveKeyboard({ ...DEFAULT_KEYBOARD, always: true });
    expect(loadPlaySettings()).toMatchObject({ greenNumber: 287, side: '2P' });
    expect(loadControllerMapping().e1).toBe(5);
    expect(loadKeyboard().always).toBe(true);
    // 名前を変えると、使っている人の設定が消える
    expect([...kept.keys()].sort()).toEqual([
      'iidx-shadow-trainer:controller-mapping-v1',
      'iidx-shadow-trainer:keyboard-mapping-v1',
      'iidx-shadow-trainer:play-settings-v1',
    ]);
  });

  it('使えない環境でも、初期値で動く', () => {
    const broken = (): never => {
      throw new Error('SecurityError');
    };
    setStore({ getItem: broken, setItem: broken, removeItem: broken });
    expect(loadPlaySettings().greenNumber).toBe(DEFAULT_PLAY_SETTINGS.greenNumber);
    expect(loadControllerMapping()).toEqual(DEFAULT_CONTROLLER_MAPPING);
    expect(loadKeyboard()).toEqual(DEFAULT_KEYBOARD);
    expect(loadSavedCharts()).toEqual([]);
    expect(loadPractices()).toEqual([]);
    vi.stubGlobal('window', {});
    expect(loadPlayHistory()).toEqual([]);
    expect(() => savePlayHistory([])).not.toThrow();
  });
});

describe('記録の置き場所', () => {
  it('差し替えた先だけに書き、元の先には何も作らない', async () => {
    const [here, there] = [new IDBFactory(), new IDBFactory()];
    vi.stubGlobal('indexedDB', here);
    setDatabaseFactory(there);
    await putAll('rivals', [{ id: 'x' }]);
    expect(await getAll('rivals')).toEqual([{ id: 'x' }]);
    expect(await here.databases()).toEqual([]);
    expect(await there.databases()).toEqual([{ name: 'iidx-shadow-trainer-bms-v1', version: 5 }]);
  });

  it('版が上がったときだけ、入れ物を足す', async () => {
    setDatabaseFactory(new IDBFactory());
    const upgrade = vi.fn((db: IDBDatabase) => void (db.objectStoreNames.contains('a') || db.createObjectStore('a')));
    (await openDatabase('t', 1, upgrade, '開けない')).close();
    (await openDatabase('t', 1, upgrade, '開けない')).close();
    expect(upgrade).toHaveBeenCalledTimes(1);
    (await openDatabase('t', 2, upgrade, '開けない')).close();
    expect(upgrade).toHaveBeenCalledTimes(2);
    await expect(openDatabase('t', 1, upgrade, '開けない')).rejects.toThrow();
  });
});
