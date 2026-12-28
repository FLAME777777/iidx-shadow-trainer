import { isBmsCn } from './cnBms';
import { cnKeysWhileSpinning, spinEvery } from './cnDesign';
import { createRng } from './prng';
import type { ChartMode, ChartNote, GeneratorConfig } from './types';

/**
 * できた譜面に、皿の長押し（BSS・MSS）と HCN を入れる。
 * 乱数を分けているので、入れない譜面の中身は変わらない。
 */

/** 「一部」のときに HCN になる割合 */
const HCN_SOME = 0.35;
/** 前後の皿・MSS の折り返しどうしの最小間隔 */
const SCRATCH_REST_MS = 200;
const MIN_SPAN_MS = 330;
/** 片手が皿でふさがる間の、鍵盤の同時押し（押さえている CN を含む） */
const ONE_HAND = { keys: 3, keepsCn: true, everyBeats: 0 };
const BEATS_PER_MEASURE = 4;

export interface LongNoteContext {
  leadInBeats: number;
  startMeasure: number;
  /** この範囲の小節ごとの系統 */
  modes: readonly Exclude<ChartMode, 'mix'>[];
  timeAt: (beat: number) => number;
  /** この範囲より前に、最後に皿を使った時刻 */
  scratchEndMs: number;
  nextId: () => number;
}

/** 譜面に入っている長押しの数。MSS は区間ではなく1つながりで数える */
export function countLongNotes(notes: readonly ChartNote[]): Record<'cn' | 'hcn' | 'bss' | 'mss', number> {
  const counts = { cn: 0, hcn: 0, bss: 0, mss: 0 };
  for (const n of notes) {
    if (n.type !== 1 || (n.mss ?? 0) > 0) continue;
    if (n.mss === 0) counts.mss++;
    else if (n.l === 0) counts.bss++;
    else counts[n.hell ? 'hcn' : 'cn']++;
  }
  return counts;
}

const rngAt = (config: GeneratorConfig, salt: number, value: number) =>
  createRng((config.seed ^ Math.imul(salt + Math.round(value * 96), 0x9e3779b1)) >>> 0);

export function applyLongNotes(
  notes: readonly ChartNote[],
  config: GeneratorConfig,
  ctx: LongNoteContext
): ChartNote[] {
  const toHell = (note: ChartNote): ChartNote =>
    config.hcn !== undefined &&
    (config.hcn === 'all' || rngAt(config, 7919 + note.l * 131, note.t)() < HCN_SOME)
      ? { ...note, hell: true }
      : note;

  let next = notes.map((n) => (n.type === 1 ? toHell(n) : { ...n }));
  // 皿の長押しは IIDX の範囲だけ。BMS 範囲に入れると、編み込んだ CN が崩れる
  if (isBmsCn(config) || (config.bss === 'off' && config.mss === 'off')) return next;
  // 両方出すときは、置く場所ごとに交互にする。どちらかだけが続いて、一度も出ないことを避ける
  const firstMss = config.seed % 2;

  // 皿の譜面は8小節に1つずつ。連皿では、16小節に1度の皿の休みに置く。
  // CN の譜面では、鍵盤の CN に加わる拘束になるので、レベルごとに間隔を変える
  const hasCn = config.mode === 'cn' || (config.mode === 'mix' && config.mixModes.includes('cn'));
  const every = (mode: string) =>
    hasCn && config.level <= 10
      ? spinEvery(config.level)
      : config.rensaraOverlay || (mode === 'scratch' && config.scratchStyle === 'rensara')
      ? 16
      : mode === 'cn'
        ? spinEvery(config.level)
        : 8;
  const scratches = new Array<number>(ctx.modes.length).fill(0);
  for (const n of notes) {
    const i = Math.floor((n.t - ctx.leadInBeats) / BEATS_PER_MEASURE + 1e-6) - ctx.startMeasure;
    if (n.l === 0 && i >= 0 && i < scratches.length) scratches[i]++;
  }
  const startOf = (k: number) => ctx.leadInBeats + (ctx.startMeasure + k) * BEATS_PER_MEASURE;
  let endMs = ctx.scratchEndMs;
  let doneBlock = -1;
  ctx.modes.forEach((mode, i) => {
    if (mode !== 'cn' && mode !== 'scratch' && !config.rensaraOverlay) return;
    const measure = ctx.startMeasure + i;
    const size = every(mode);
    const block = Math.floor(measure / size);
    if (block === doneBlock) return;
    const rng = rngAt(config, 104_729, block);
    // 周期より短い譜面でも、譜面の中のどこかに置く
    const wanted = Math.floor(rng() * (config.infinite ? size : Math.min(size, Math.max(16, ctx.modes.length))));
    // 皿のある小節をなるべく崩さず、同じくらいなら狙った小節に近い所を選ぶ
    const wantsMss = config.bss === 'off' || (config.mss !== 'off' && block % 2 === firstMss);
    // MSS は2つ以上の区間がいるので、範囲の最後の小節には置かない
    const room = wantsMss && ctx.modes.length > 1 ? 2 : 1;
    // 前の皿の長押しと重なる小節は除く
    const usable = Array.from({ length: size }, (_, k) => block * size + k - ctx.startMeasure).filter(
      (k) => k >= 0 && k + room <= ctx.modes.length && ctx.modes[k] === mode && ctx.timeAt(startOf(k)) - endMs >= SCRATCH_REST_MS
    );
    if (usable.length === 0) return;
    // 無限の譜面は少しずつ作るので、狙った小節が今回の範囲にあるときだけ置く
    const isAhead = block * size + wanted >= ctx.startMeasure + ctx.modes.length;
    if (config.infinite && size > 16 && (isAhead || block * size + wanted < ctx.startMeasure)) return;
    const at = block * size + wanted - ctx.startMeasure;
    const cost = (k: number) => (mode === 'cn' ? 0 : scratches[k] * 16) + Math.abs(k - at);
    const target = usable.reduce((best, k) => (cost(k) < cost(best) ? k : best), usable[0]);
    if (target !== i) return;

    const start = startOf(i);
    const limit = ctx.leadInBeats + (ctx.startMeasure + ctx.modes.length) * BEATS_PER_MEASURE;
    const spans = pickSpans(config.level, wantsMss, rng, (60_000 * 4) / (ctx.timeAt(start + 4) - ctx.timeAt(start)));
    const beats = [start];
    for (const span of spans) if (beats.at(-1)! + span <= limit) beats.push(beats.at(-1)! + span);
    if (beats.length < 2) return;
    doneBlock = block;

    const from = ctx.timeAt(start);
    endMs = ctx.timeAt(beats.at(-1)!);
    // 長い譜面で遅くならないよう、皿の長押しと重なるノーツだけを取り出して直す
    const during: ChartNote[] = [];
    next = next.filter((n) => {
      if (n.l === 0) return n.timeMs < from - SCRATCH_REST_MS || n.timeMs > endMs + SCRATCH_REST_MS;
      if (n.timeMs > endMs || (n.endTimeMs ?? n.timeMs) < from - 1) return true;
      during.push(n);
      return false;
    });
    next.push(...leaveOneHand(during, from, mode === 'cn' ? cnKeysWhileSpinning(config.level) : ONE_HAND));
    const isMulti = beats.length > 2;
    for (let k = 0; k + 1 < beats.length; k++) {
      const note: ChartNote = {
        id: ctx.nextId(),
        t: beats[k],
        timeMs: ctx.timeAt(beats[k]),
        l: 0,
        type: 1,
        end: beats[k + 1],
        endTimeMs: ctx.timeAt(beats[k + 1]),
      };
      next.push(isMulti ? { ...note, mss: k } : toHell(note));
    }
  });
  return next.sort((a, b) => a.timeMs - b.timeMs || a.l - b.l);
}

/** 1つなら BSS、2つ以上なら MSS の区間の長さ（拍） */
function pickSpans(level: number, isMss: boolean, rng: () => number, bpm: number): number[] {
  const pick = (from: readonly number[]) => from[Math.floor(rng() * from.length)];
  if (!isMss) return [pick([2, 3, 4])];
  // 低いレベルは、ゆっくり1回だけ返す
  if (level < 7) return [2, 2];
  const count = level >= 12 ? pick([2, 3, 4]) : pick([2, 3]);
  const spans = [1, 1.5, 2].filter((b) => (b * 60_000) / bpm >= MIN_SPAN_MS);
  return Array.from({ length: count }, () => pick(spans));
}

/** 皿を回している間は片手なので、CN は1本まで、同時に押す鍵盤は limit までにする。notes は重なる鍵盤のノーツだけ */
function leaveOneHand(
  notes: readonly ChartNote[],
  fromMs: number,
  limit: typeof ONE_HAND
): ChartNote[] {
  const out: ChartNote[] = [];
  let heldUntil = -Infinity;
  let stepMs = -Infinity;
  let used = 0;
  for (const n of [...notes].sort((a, b) => a.timeMs - b.timeMs || b.type - a.type || a.l - b.l)) {
    const endMs = n.endTimeMs ?? n.timeMs;
    const overlapping = !limit.keepsCn || heldUntil > n.timeMs + 1;
    if (n.timeMs < fromMs - 1) {
      // 皿の前から押さえている CN。1本だけ残し、ほかは皿の前で離せる普通のノーツにする
      if (n.type === 0 || !overlapping) out.push(n);
      else out.push(toTap(n));
      if (n.type === 1 && !overlapping) heldUntil = endMs;
      continue;
    }
    if (n.timeMs - stepMs > 0.5) {
      stepMs = n.timeMs;
      used = heldUntil > n.timeMs + 1 ? 1 : 0;
    }
    if (used >= limit.keys || (limit.everyBeats > 0 && Math.abs(n.t / limit.everyBeats - Math.round(n.t / limit.everyBeats)) > 1e-6)) continue;
    used++;
    if (n.type === 1 && overlapping) out.push(toTap(n));
    else {
      if (n.type === 1) heldUntil = endMs;
      out.push(n);
    }
  }
  return out;
}

const toTap = (n: ChartNote): ChartNote => ({ id: n.id, t: n.t, timeMs: n.timeMs, l: n.l, type: 0 });
