import { afterEach, describe, expect, it, vi } from 'vitest';
import { ControllerManager, DEFAULT_CONTROLLER_MAPPING } from '../gamepad';
import type { ControllerActions } from '../gamepad';

describe('START・SELECT を押している間のオプション（OPT-001〜003）', () => {
  afterEach(() => vi.unstubAllGlobals());
  const { e1, e2, keys } = DEFAULT_CONTROLLER_MAPPING;
  /** 1コマずつ、押しているボタンと皿の位置を渡して動かす */
  const run = (state: 'stopped' | 'waiting' | 'playing', frames: number[][], axis: number[] = [], frameMs = 16): string[] => {
    const log: string[] = [];
    let pressed: number[] = [];
    let at = 0;
    let shown = 0;
    vi.stubGlobal('navigator', { getGamepads: () => [{ id: 'IIDX', axes: [at, 0], timestamp: 0, buttons: Array.from({ length: 12 }, (_, i) => ({ pressed: pressed.includes(i) })) }] });
    const actions: ControllerActions = {
      isPlaying: () => state === 'playing', isWaiting: () => state === 'waiting', onStopSong: () => log.push('やめる'), onTogglePlay: () => {}, onToggleSudden: () => log.push('SUD+'), onToggleFhs: () => log.push('FHS'), onAdjustCoverByScratch: () => log.push('カバー'),
      onAdjustHiSpeed: () => log.push('HS'), onRerollChart: () => {}, onConnectionChange: () => {}, onCaptureComplete: () => {}, onLaneInput: (lane, kind) => log.push(`${lane} ${kind}`),
      menu: () => (state !== 'stopped' ? null : {
        hold: (panel) => { if (panel !== shown) log.push(`画面${(shown = panel)}`); },
        option: (lane, down) => log.push(`${lane}${down ? '↓' : '↑'}`),
        turnOption: () => log.push('皿'),
      }),
    };
    const manager = new ControllerManager(DEFAULT_CONTROLLER_MAPPING);
    frames.forEach((f, i) => {
      pressed = f;
      at = axis[i] ?? at;
      manager.poll(1000 + i * frameMs, actions);
    });
    return log;
  };

  it('START で1つ目、SELECT で2つ目、両方で3つ目。離すと閉じる', () => {
    expect(run('stopped', [[], [e1], [e1, e2], [e2], []])).toEqual(['画面1', '画面3', '画面2', '画面0']);
  });
  it('出している間の鍵盤と皿は、画面の中だけに効き、始める・選ぶ操作にならない', () => {
    const log = run('stopped', [[], [e1], [e1, keys[0]], [e1], [e1], []], [0, 0, 0, 0, 0.1]);
    expect(log).toEqual(['画面1', '1↓', '1↑', '皿', '画面0']);
  });
  it('鍵盤を押したまま START を離しても、離したことは伝わる', () => {
    expect(run('stopped', [[], [e1], [e1, keys[2]], [keys[2]], []]).filter((x) => x.startsWith('3'))).toContain('3↑');
  });
  it('何も出していないときの鍵盤は、選曲の操作になる', () => {
    expect(run('stopped', [[], [keys[0]], []])).toContain('1 press');
  });
  it('始まる前の空白とプレイ中は、START で SUD+・ハイスピード', () => {
    const frames = [[], [e1], [], [e1], [], [e1], [e1, keys[0]], [e1], []];
    expect(run('playing', frames)).toEqual(['SUD+', 'HS']);
    expect(run('waiting', frames)).toEqual(['SUD+', 'HS']);
  });
  it('始まる前の空白でも、START＋SELECT の長押しでやめられる', () => {
    expect(run('waiting', [[], ...Array.from({ length: 12 }, () => [e1, e2])], [], 100)).toContain('やめる');
  });
});
