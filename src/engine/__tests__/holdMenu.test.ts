import { afterEach, describe, expect, it, vi } from 'vitest';
import { ControllerManager, DEFAULT_CONTROLLER_MAPPING } from '../gamepad';
import type { ControllerActions } from '../gamepad';
import { HoldMenu } from '../holdMenu';

describe('E1 で出す設定', () => {
  const menu = () => new HoldMenu(() => {});
  it('短押しで固定され、もう一度の短押しで閉じる', () => {
    const m = menu();
    m.press(0);
    expect(m.visible).toBe(true);
    m.release(100);
    expect(m.visible).toBe(true);
    m.press(1000);
    m.release(1100);
    expect(m.visible).toBe(false);
  });
  it('長押しは、押している間だけ出る。固定してあっても、離せば閉じる', () => {
    const m = menu();
    m.press(0);
    m.release(900);
    expect(m.visible).toBe(false);
    m.set(true);
    m.press(1000);
    m.release(2000);
    expect(m.visible).toBe(false);
  });
  it('押したままほかの操作をしたら、離したときに元の状態へ戻る', () => {
    const m = menu();
    for (const pinned of [false, true]) {
      m.set(pinned);
      m.press(0);
      m.use();
      m.release(100);
      expect(m.visible).toBe(pinned);
    }
  });
  it('押している途中で閉じたら、離しても出ない', () => {
    const m = menu();
    m.press(0);
    m.set(false);
    m.release(100);
    expect(m.visible).toBe(false);
  });
});

describe('コントローラーの E1・E2', () => {
  afterEach(() => vi.unstubAllGlobals());
  const { e1, e2, keys } = DEFAULT_CONTROLLER_MAPPING;
  /** 1コマずつ、押しているボタンを渡して動かす */
  const run = (playing: boolean, frames: number[][]): string[] => {
    const log: string[] = [];
    let pressed: number[] = [];
    vi.stubGlobal('navigator', { getGamepads: () => [{ id: 'IIDX', axes: [0, 0], timestamp: 0, buttons: Array.from({ length: 12 }, (_, i) => ({ pressed: pressed.includes(i) })) }] });
    const actions: ControllerActions = {
      isPlaying: () => playing, onStopSong: () => undefined, onTogglePlay: () => {}, onToggleSudden: () => log.push('SUD+'), onToggleFhs: () => log.push('FHS'), onAdjustCoverByScratch: () => {},
      onAdjustHiSpeed: () => log.push('HS'), onRerollChart: () => {}, onConnectionChange: () => {}, onCaptureComplete: () => {}, onLaneInput: (lane, kind) => log.push(`${lane} ${kind}`),
      menu: () => (playing ? null : { press: () => log.push('出す'), release: () => log.push('離す'), next: () => log.push('次'), key: (lane) => (log.push(`設定${lane}`), true), scratch: () => {} }),
    };
    const manager = new ControllerManager(DEFAULT_CONTROLLER_MAPPING);
    frames.forEach((f, i) => {
      pressed = f;
      manager.poll(1000 + i * 16, actions);
    });
    return log;
  };
  it('止まっているときは、E1 で設定、E1＋E2 でカテゴリ、鍵盤で設定の変更。SUD+ や FHS は動かない', () => {
    expect(run(false, [[], [e1], [e1, e2], [e1], [e1, keys[0]], [e1], [], [e1], []])).toEqual(['出す', '次', '設定1', '離す', '出す', '離す']);
  });
  it('プレイ中は、これまでどおり E1 連打で SUD+、E1＋E2 で FHS、E1＋鍵盤でハイスピード', () => {
    expect(run(true, [[], [e1], [], [e1], [], [e1], [e1, e2], [], [e1], [e1, keys[0]], [e1], []])).toEqual(['SUD+', 'FHS', 'HS']);
  });
});
