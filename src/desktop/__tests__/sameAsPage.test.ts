import { afterEach, describe, expect, it } from 'vitest';
import { BmsMixer } from '../../engine/bms/bmsMixer';
import { ControllerManager, DEFAULT_CONTROLLER_MAPPING } from '../../engine/gamepad';
import type { ControllerActions } from '../../engine/gamepad';
import { KeyboardInput, DEFAULT_KEYBOARD } from '../../engine/keyboard';
import type { ChartNote } from '../../engine/types';
import { setInput } from '../../platform/input';
import type { PadState } from '../../platform/input';
import type { SoundClip, SoundOutput } from '../../platform/sound';
import { applyPad } from '../nativeInput';
import { SCAN_OF } from '../scanCodes';

type Step = [atSec: number, kind: 'key' | 'button' | 'axis', number: number, value: number, clip: number | null];

const nothing = () => undefined;
const FRAME_MS = 1000 / 60;

/** 1組の操作を画面側の部品に流し、鳴った音を書き留める */
function makeCase(seed: number) {
  let s = seed;
  const random = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const pick = (n: number) => Math.floor(random() * n);
  const rate = [1, 0.5, 1.25][seed % 3];
  const pressOffsetMs = [0, 12, -30][pick(3)];
  const side = DEFAULT_KEYBOARD.sides[seed % 2 ? '1P' : '2P'];
  // 同じレーンの同じ時刻に、ノーツは1つしかない
  const places = new Set(Array.from({ length: 60 }, () => pick(320)));
  const notes = [...places].map((p, id) => ({ id, l: p % 8, timeMs: Math.floor(p / 8) * 125 })).sort((a, b) => a.timeMs - b.timeMs) as ChartNote[];
  const buffers = new Map(notes.map((n) => [String(n.id), { id: n.id, duration: 1 } as unknown as SoundClip]));
  let played: number | null = null;
  const bus = () => ({ setVolume: nothing, record: nothing, close: nothing });
  const out = {
    clock: { currentTime: 0 },
    bus,
    play: (clip: SoundClip) => {
      played = (clip as unknown as { id: number }).id;
      return { onended: null, stop: nothing };
    },
  } as unknown as SoundOutput;
  const mixer = new BmsMixer(out, { bgm: [], keys: new Map(notes.map((n) => [n.id, String(n.id)])), buffers }, notes, { keyMode: 'press', bgmVolume: 1, keyVolume: 1, pressOffsetMs });

  const zeroSec = 100;
  let atMs = 0;
  const press = (lane: number) => mixer.press(lane, (atMs / 1000 - zeroSec) * 1000 * rate - pressOffsetMs, rate);
  let pad: PadState | null = applyPad(null, { kind: 'pad', name: '機器', buttons: 12, axes: 1, atSec: 0 }, 0);
  setInput({ exact: true, eachChange: nothing, setPlaying: nothing, setLanes: nothing, listenKeys: () => nothing, pads: () => [pad] });
  const controller = new ControllerManager(DEFAULT_CONTROLLER_MAPPING);
  const padActions: ControllerActions = {
    isPlaying: () => true, onStopSong: () => undefined, onTogglePlay: nothing, onToggleSudden: nothing, onToggleFhs: nothing, onAdjustCoverByScratch: nothing, onAdjustHiSpeed: nothing, onRerollChart: nothing, onConnectionChange: nothing, onCaptureComplete: nothing,
    onLaneInput: (lane, kind) => kind === 'press' && press(lane),
  };
  const poll = (ms: number) => controller.poll(ms, padActions, ms);
  const keyboard = new KeyboardInput();
  const keyActions = { lane: (lane: number, kind: string) => void (kind === 'press' && press(lane)), toggleSudden: nothing, toggleFhs: nothing, adjustHiSpeed: nothing, moveCover: nothing };

  const codes = [...side.keys, ...side.scratch, 'Enter', 'Space'];
  const held = new Set<string>();
  const steps: Step[] = [];
  let axis = 0;
  let turn = 0.05;
  const sizes = [0.008, 0.008, 0.016, 0.05];
  let frame = 99_000;
  poll(frame);
  for (atMs = 100_010 + pick(50); steps.length < 160; atMs += 1 + random() * (random() < 0.1 ? 200 : 40)) {
    for (; frame < atMs; frame += FRAME_MS) poll(frame);
    poll(atMs);
    played = null;
    const kind = (['key', 'button', 'axis', 'axis'] as const)[pick(4)];
    let number = 0;
    let value = 0;
    if (kind === 'axis') {
      if (random() < 0.2) turn = -turn;
      axis += Math.sign(turn) * sizes[pick(4)];
      if (Math.abs(axis) > 1) axis -= 2 * Math.sign(axis);
      value = Math.fround(axis);
      pad = applyPad(pad, { kind, axis: 0, value, atSec: 0 }, atMs);
      poll(atMs);
    } else {
      // 設定用のボタンは、たまに押す
      const name = kind === 'key' ? codes[pick(random() < 0.2 ? codes.length : 9)] : [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11][pick(random() < 0.2 ? 11 : 7)];
      const id = `${kind}${name}`;
      const down = !held.delete(id);
      if (down) held.add(id);
      value = Number(down);
      if (kind === 'button') {
        number = name as number;
        pad = applyPad(pad, { kind, button: number, down, atSec: 0 }, atMs);
        poll(atMs);
      } else {
        number = SCAN_OF.get(name as string)!;
        if (down) keyboard.down(name as string, false, atMs, side, keyActions);
        else keyboard.up(name as string, keyActions);
      }
    }
    steps.push([atMs / 1000, kind, number, value, played]);
  }
  const { keys, e1, e2, e4 } = DEFAULT_CONTROLLER_MAPPING;
  return {
    lanes: { keys: [...side.keys.map((c, i) => [SCAN_OF.get(c), i + 1]), ...side.scratch.map((c) => [SCAN_OF.get(c), 0])], buttons: keys.map((b, i) => [b, i + 1]), axis: 0, muteButtons: [e1, e2, e4], muteKey: SCAN_OF.get('Enter') },
    plan: { bus: 1, gain: 1, lanes: Array.from({ length: 8 }, (_, l) => notes.filter((n) => n.l === l).map((n) => [n.timeMs, n.id])) },
    clock: { zeroSec, fromSec: zeroSec, speed: rate, pressOffsetMs },
    steps,
  };
}

describe('叩いた音の選び方', () => {
  afterEach(() => {
    setInput(null);
  });

  /** Rust 側（key_sounds.rs）は、この記録と同じ答えになるかを確かめる。変えたときは `npx vitest run sameAsPage -u` で作り直す */
  it('画面側の答えが、Rust と突き合わせる記録と同じ', async () => {
    const cases = Array.from({ length: 24 }, (_, i) => makeCase(1000 + i * 7));
    expect(cases.flatMap((c) => c.steps).filter((s) => s[4] !== null).length).toBeGreaterThan(500);
    await expect(JSON.stringify(cases)).toMatchFileSnapshot('../../../desktop/app/tests/same_as_page.json');
  });
});
