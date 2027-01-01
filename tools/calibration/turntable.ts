/**
 * 皿の動きを作り、コントローラーの読み取りと判定に流して、見逃しを数える。画面は使わない。
 * npx rolldown tools/calibration/turntable.ts --format esm --platform node -o node_modules/.turntable.mjs && node node_modules/.turntable.mjs [unsigned]
 * unsigned を付けると、符号付きの軸を正の数のまま読んでいた、直す前の読み方になる
 */
import { ControllerManager, DEFAULT_CONTROLLER_MAPPING } from '../../src/engine/gamepad';
import { JUDGE_TIMINGS, JudgeEngine } from '../../src/engine/judge';
import type { ChartNote } from '../../src/engine/types';
import { setInput } from '../../src/platform/input';
import type { PadState } from '../../src/platform/input';

const unsigned = process.argv.includes('unsigned');
const nothing = (): void => undefined;

/** -127〜127 と申告する8ビットの軸を、PC版が -1〜1 にする */
function unit(raw: number): number {
  const value = unsigned || raw < 128 ? raw : raw - 256;
  return Math.fround(Math.max(-1, Math.min(1, ((value + 127) / 254) * 2 - 1)));
}

function randomOf(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 48271) % 2147483647) / 2147483647;
}

interface Style {
  name: string;
  gapMs: number;
  /** 毎回おなじ向きに回すか */
  same?: boolean;
  /** 回す前に手が触れて、1目盛り揺れる割合 */
  touch: number;
  /** 回した後に、1〜2目盛り跳ね返る割合 */
  bounce: number;
}
const STYLES: Style[] = [
  { name: '離れた皿', gapMs: 700, touch: 0.3, bounce: 0.3 },
  { name: '離れた皿・同じ向き', gapMs: 400, same: true, touch: 0.3, bounce: 0.3 },
  { name: '8分 BPM180', gapMs: 167, touch: 0.3, bounce: 0.3 },
  { name: '16分 BPM130', gapMs: 115, touch: 0.2, bounce: 0.2 },
  { name: '16分 BPM170', gapMs: 88, touch: 0.2, bounce: 0.2 },
];

function play(style: Style, seed: number, count: number, reportMs: number) {
  const random = randomOf(seed);
  const notes = Array.from({ length: count }, (_, id) => ({ id, l: 0, t: 0, type: 0, timeMs: 2000 + id * style.gapMs })) as unknown as ChartNote[];
  const moves: { atMs: number; ticks: number }[] = [];
  const stroke = (fromMs: number, lastMs: number, ticks: number): void => {
    for (let i = 1; i <= Math.abs(ticks); i++) moves.push({ atMs: fromMs + (lastMs * i) / Math.abs(ticks), ticks: Math.sign(ticks) });
  };
  for (const n of notes) {
    const way = style.same || n.id % 2 === 0 ? 1 : -1;
    const at = n.timeMs + (random() + random() + random() - 1.5) * 40;
    const lasts = Math.min(style.gapMs * 0.6, 50 + random() * 60);
    const ticks = 6 + Math.floor(random() * 24);
    if (random() < style.touch) moves.push({ atMs: at - 20 - random() * 50, ticks: random() < 0.5 ? 1 : -1 });
    stroke(at, lasts, way * ticks);
    if (random() < style.bounce) stroke(at + lasts + 5, 12, -way * (random() < 0.7 ? 1 : 2));
  }
  moves.sort((a, b) => a.atMs - b.atMs);

  const judge = new JudgeEngine();
  judge.reset(notes, 'normal', JUDGE_TIMINGS.normal);
  let pad: PadState = { id: 'IIDX', axes: [Number.NaN], buttons: Array.from({ length: 12 }, () => ({ pressed: false })), timestamp: 0 };
  setInput({ exact: true, eachChange: nothing, setPlaying: nothing, setLanes: nothing, listenKeys: () => nothing, pads: () => [pad] });
  const controller = new ControllerManager(DEFAULT_CONTROLLER_MAPPING);
  const actions = {
    isPlaying: () => true, onTogglePlay: nothing, onStopSong: nothing, onToggleSudden: nothing, onToggleFhs: nothing, onAdjustCoverByScratch: nothing, onAdjustHiSpeed: nothing, onRerollChart: nothing, onConnectionChange: nothing, onCaptureComplete: nothing,
    onLaneInput: (lane: number, kind: 'press' | 'release', atMs: number) => void judge.handleInput(lane, kind, atMs, atMs),
  } as unknown as Parameters<ControllerManager['poll']>[1];
  let raw = Math.floor(random() * 256);
  let sent = Number.NaN;
  let m = 0;
  const end = 2000 + count * style.gapMs + 1000;
  for (let t = 1000; t < end; t += reportMs) {
    while (m < moves.length && moves[m].atMs <= t) raw = (raw + moves[m++].ticks + 256) & 255;
    const value = unit(raw);
    const gone = Math.abs(value - sent);
    if (Number.isNaN(sent) || Math.min(gone, 2 - gone) > 0.004) {
      controller.poll(t, actions, t);
      sent = value;
      pad = { ...pad, axes: [value], timestamp: t };
      controller.poll(t, actions, t);
    } else if (Math.floor(t / 16) !== Math.floor((t - reportMs) / 16)) controller.poll(t, actions, t);
  }
  judge.update(end, end);
  const { counts } = judge.getSnapshot();
  return { miss: counts.POOR - counts.emptyPoor, empty: counts.emptyPoor, bad: counts.BAD, great: counts.PGREAT + counts.GREAT };
}

const table: Record<string, string>[] = [];
for (const style of STYLES) {
  const total = { miss: 0, empty: 0, bad: 0, great: 0 };
  let notes = 0;
  for (const reportMs of [1, 4, 8])
    for (let seed = 1; seed <= 20; seed++) {
      const r = play(style, seed * 7919, 50, reportMs);
      notes += 50;
      for (const k of Object.keys(total) as (keyof typeof total)[]) total[k] += r[k];
    }
  table.push({ 動き: style.name, ノーツ: String(notes), 見逃し: String(total.miss), 空POOR: String(total.empty), BAD: String(total.bad), 'GREAT以上': String(total.great) });
}
console.table(table);
