import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ControllerManager, DEFAULT_CONTROLLER_MAPPING } from '../gamepad';
import type { ControllerActions } from '../gamepad';

type Frame = { keys?: number[]; axis?: number; id?: string | null };
let now = 0;
let pads: unknown[] = [];

beforeEach(() => {
  now = 0;
  vi.stubGlobal('navigator', { getGamepads: () => pads });
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const pad = ({ keys = [], axis = 0, id = 'IIDX' }: Frame) => ({ id, axes: [axis, 0], timestamp: now - 1, buttons: Array.from({ length: 12 }, (_, i) => ({ pressed: keys.includes(i) })) });

function play(playing: boolean, frames: Frame[], before?: (m: ControllerManager) => void, starting = false) {
  const log: string[] = [];
  const actions: ControllerActions = {
    isPlaying: () => playing,
    isStarting: () => starting,
    onTogglePlay: () => log.push('再生'),
    onStopSong: () => log.push('終わらせる'),
    onToggleSudden: () => log.push('SUD+'),
    onToggleFhs: () => log.push('FHS'),
    onAdjustCoverByScratch: (n) => log.push(`カバー${n}`),
    onScratchScroll: (n) => log.push(`送り${n.toFixed(1)}`),
    onAdjustHiSpeed: (n) => log.push(`HS${n}`),
    onRerollChart: () => log.push('作り直す'),
    onConnectionChange: (name) => log.push(`接続 ${name}`),
    onCaptureComplete: (target, i) => log.push(`割り当て ${target}=${i}`),
    onLaneInput: (lane, kind, t, delta, device) => log.push(`${lane} ${kind} ${t} ${delta.toFixed(2)} ${device}`),
  };
  const manager = new ControllerManager(DEFAULT_CONTROLLER_MAPPING);
  // 開いてすぐの1回目の E1 は、連打の2回目と見分けられない
  const origin = 1000;
  before?.(manager);
  const lanes = frames.map((f) => {
    now += 10;
    pads = f.id === null ? [null] : [null, pad(f)];
    manager.poll(origin + now, actions);
    return manager.activeLanes.map(Number).join('');
  });
  return { log, lanes, manager };
}

describe('コントローラーの読み取り（出入口を分ける前後で変わらない）', () => {
  it('鍵盤は押した瞬間と離した瞬間を、時刻つきで伝える', () => {
    const { log, lanes } = play(true, [{}, { keys: [0] }, { keys: [0, 4] }, { keys: [4] }, {}]);
    expect(log).toEqual(['接続 IIDX', '1 press 20 10.00 19', '5 press 30 10.00 29', '1 release 40 10.00 39', '5 release 50 10.00 49']);
    expect(lanes).toEqual(['00000000', '01000000', '01000100', '00000100', '00000000']);
  });

  it('皿は回し始めと切り返しで押し、止まったら最後に動いた時刻で離す', () => {
    const turn = [0.1, 0.2, 0.3, 0.4, 0.5, 0.4, 0.3];
    const { log } = play(true, [{}, ...turn.map((axis) => ({ axis })), ...Array.from({ length: 12 }, () => ({ axis: 0.3 }))]);
    expect(log).toEqual(['接続 IIDX', '0 press 20 10.00 19', '0 press 70 10.00 69', '0 release 80 10.00 179']);
  });

  it('皿の軸は、端で折り返しても向きが変わらない', () => {
    const { log } = play(false, [{ axis: 0.9 }, { axis: -0.95 }]);
    expect(log).toEqual(['接続 IIDX', '送り27.0']);
  });

  it('止まっているときの E3 は再生、E4 を離すと作り直し', () => {
    expect(play(false, [{}, { keys: [10] }, {}, { keys: [11] }, {}]).log).toEqual(['接続 IIDX', '再生', '作り直す']);
  });

  it('曲を終わらせるのは E2＋E3。E3 だけでは終わらず、どちらを先に押しても1回だけ', () => {
    const only = (playing: boolean, frames: Frame[]) => play(playing, [{}, ...frames, {}]).log.slice(1);
    expect(only(true, [{ keys: [10] }])).toEqual([]);
    expect(only(true, [{ keys: [9] }])).toEqual([]);
    expect(only(true, [{ keys: [9] }, { keys: [9, 10] }, { keys: [9, 10] }, { keys: [10] }])).toEqual(['終わらせる']);
    expect(only(true, [{ keys: [10] }, { keys: [9, 10] }, { keys: [9] }])).toEqual(['終わらせる']);
    // 始まる前の空白は、E3 だけでも E2＋E3 でも取りやめる
    expect(play(false, [{}, { keys: [9] }, { keys: [9, 10] }, {}], undefined, true).log.slice(1)).toEqual(['再生']);
    // 中断した指を離しきる前に、また始まらない
    expect(only(false, [{ keys: [9, 10] }, { keys: [9] }, { keys: [9, 10] }])).toEqual([]);
  });

  it('E1＋皿でカバー、E4＋E2 で FHS。鍵盤の打鍵には入らない', () => {
    expect(play(true, [{}, { keys: [8] }, { keys: [8], axis: 0.05 }, {}, { keys: [11] }, { keys: [11, 9] }, {}]).log.filter((l) => !/press|release/.test(l))).toEqual(['接続 IIDX', 'カバー9', 'FHS']);
  });

  it('割り当ての間は、押したボタンと回した軸だけを伝える', () => {
    expect(play(false, [{ keys: [3] }, { keys: [3] }], (m) => m.startCapture('e2')).log).toEqual(['接続 IIDX', '割り当て e2=3']);
    pads = [pad({ keys: [3] })];
    expect(play(false, [{ keys: [3] }, { keys: [3, 6] }], (m) => m.startCapture('e2')).log).toEqual(['接続 IIDX', '割り当て e2=6']);
    pads = [pad({})];
    expect(play(false, [{ axis: 0.1 }, { axis: 0.3 }], (m) => m.startCapture('scratchAxis')).log).toEqual(['接続 IIDX', '割り当て scratchAxis=0']);
  });

  it('抜けたら伝え、つないだままのキーボードのレーンは残る', () => {
    const { log, lanes, manager } = play(true, [{ keys: [0] }, { id: null }], (m) => m.setKeyboardLane(2, true));
    expect(log.filter((l) => l.startsWith('接続'))).toEqual(['接続 IIDX', '接続 null']);
    expect(lanes.at(-1)).toBe('00100000');
    expect(manager.isConnected()).toBe(false);
  });

  it('専用コントローラーを、ほかのゲームパッドより先に選ぶ', () => {
    pads = [pad({ id: 'Xbox' }), pad({ id: 'PHOENIXWAN', keys: [1] })];
    expect(new ControllerManager(DEFAULT_CONTROLLER_MAPPING).getDebugSnapshot()).toEqual({ name: 'PHOENIXWAN', pressedButtons: [1], axes: [0, 0] });
  });
});
