import { afterEach, describe, expect, it, vi } from 'vitest';
import { ControllerManager, DEFAULT_CONTROLLER_MAPPING } from '../../engine/gamepad';
import type { ControllerActions } from '../../engine/gamepad';
import { setInput } from '../../platform/input';
import type { PadState } from '../../platform/input';
import { applyPad } from '../nativeInput';

const FRAME_MS = 16;
const { e1, e2, e4, keys } = DEFAULT_CONTROLLER_MAPPING;
/** 1つの操作。ボタンを押す・離す、皿を回す */
type Op = { button: number; down: boolean } | { turn: number };
const down = (button: number): Op => ({ button, down: true });
const up = (button: number): Op => ({ button, down: false });
const tap = (button: number): Op[] => [down(button), up(button)];
const turns = (n: number): Op[] => Array.from({ length: 5 }, () => ({ turn: n }));

/** 何を押しながら × 何をするか */
const HELD = { なし: [], E1: [e1], E2: [e2], E4: [e4], 'E1とE2': [e1, e2] };
const OPS = { 'E1を2回': [...tap(e1), ...tap(e1)], E2: tap(e2), E3: tap(10), 'E2とE3': [...tap(e2).slice(0, 1), ...tap(10), ...tap(e2).slice(1)], E4: tap(e4), 白鍵: tap(keys[0]), 黒鍵: tap(keys[1]), 皿を右へ: turns(0.05), 皿を左へ: turns(-0.05) };
/** 設定を開けるのは待機中だけ。空白時間とカウントダウンは再生中に数える */
const STATES = { 待機: { playing: false, menu: true }, 再生中: { playing: true, menu: false }, リザルト: { playing: false, menu: false } };

function run(state: { playing: boolean; menu: boolean }, ops: readonly Op[], native: boolean): string[] {
  const log: string[] = [];
  const note = (name: string) => (...args: unknown[]) => void log.push([name, ...args.map((a) => (typeof a === 'number' ? Number(a.toFixed(3)) : a))].join(' '));
  const actions: ControllerActions = {
    isPlaying: () => state.playing,
    menu: () => (state.menu ? { press: note('設定を出す'), release: note('設定を離す'), next: note('次の欄'), key: (lane) => (note('設定の鍵')(lane), lane === 1), scratch: note('設定に使った') } : null),
    onTogglePlay: note('再生'), onStopSong: note('終わらせる'), onToggleSudden: note('SUD+'), onToggleFhs: note('FHS'), onAdjustCoverByScratch: note('カバー'), onScratchScroll: note('送り'), onAdjustHiSpeed: note('HS'), onRerollChart: note('作り直す'), onConnectionChange: nothing, onCaptureComplete: nothing,
    onLaneInput: (lane, kind) => log.push(`${lane} ${kind}`),
  };
  let now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  let pad = applyPad(null, { kind: 'pad', name: 'IIDX', buttons: 12, axes: 1, atSec: 0 }, 0);
  pad = applyPad(pad, { kind: 'axis', axis: 0, value: 0, atSec: 0 }, 0);
  setInput({ exact: native, eachChange: nothing, setPlaying: nothing, setLanes: nothing, listenKeys: () => nothing, pads: () => [pad as PadState] });
  const manager = new ControllerManager(DEFAULT_CONTROLLER_MAPPING);
  manager.poll(now, actions, native ? now : null);
  let axis = 0;
  for (const op of [...ops, null, null, null, null, null, null, null, null]) {
    if (op) {
      const atMs = now + 7;
      // PC版は、変わる直前と直後の両方で読む
      if (native) manager.poll(atMs, actions, atMs);
      if ('turn' in op) pad = applyPad(pad, { kind: 'axis', axis: 0, value: (axis += op.turn), atSec: 0 }, atMs);
      else pad = applyPad(pad, { kind: 'button', ...op, atSec: 0 }, atMs);
      if (native) manager.poll(atMs, actions, atMs);
    }
    now += FRAME_MS;
    manager.poll(now, actions, native ? now : null);
  }
  return log;
}
const nothing = () => undefined;

describe('プレイ中の設定操作は、Web版とPC版で同じ', () => {
  afterEach(() => {
    setInput(null);
    vi.restoreAllMocks();
  });
  const cases = Object.entries(STATES).flatMap(([s, state]) => Object.entries(HELD).flatMap(([h, held]) => Object.entries(OPS).map(([o, op]) => [`${s}・${h}・${o}`, state, [...held.map(down), ...op, ...held.map(up)]] as const)));

  it.each(cases)('%s', (_name, state, ops) => {
    const web = run(state, ops, false);
    expect(run(state, ops, true)).toEqual(web);
  });

  it('組み合わせのほとんどで、何かが起きている', () => {
    expect(cases.filter(([, state, ops]) => run(state, ops, false).length > 0).length).toBeGreaterThan(cases.length * 0.8);
  });

  it('プレイ中に抜けたら、押したままの鍵を離したことにする', () => {
    const log: string[] = [];
    let pad = applyPad(null, { kind: 'pad', name: 'IIDX', buttons: 12, axes: 1, atSec: 0 }, 0);
    setInput({ exact: true, eachChange: nothing, setPlaying: nothing, setLanes: nothing, listenKeys: () => nothing, pads: () => [pad] });
    const manager = new ControllerManager(DEFAULT_CONTROLLER_MAPPING);
    const actions = { isPlaying: () => true, onLaneInput: (lane: number, kind: string) => log.push(`${lane} ${kind}`), onConnectionChange: (name: string | null) => log.push(name ?? '抜けた') } as unknown as ControllerActions;
    manager.poll(1, actions, 1);
    pad = applyPad(pad, { kind: 'button', button: 2, down: true, atSec: 0 }, 5);
    manager.poll(5, actions, 5);
    pad = applyPad(pad, { kind: 'pad', name: null, buttons: 0, axes: 0, atSec: 0 }, 9);
    manager.poll(9, actions, 9);
    expect(log).toEqual(['IIDX', '3 press', '3 release', '抜けた']);
  });
});
