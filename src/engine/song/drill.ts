import type { BmsChartData } from '../bms/bmsChart';
import { createRng } from '../prng';
import type { BpmSegment, ChartNote } from '../types';
import type { Load } from './analyzeSong';
import { jackBars } from './blueprint';
import type { Blueprint, Figures, SpeedBand } from './blueprint';
import { NO_TUNING, focusProfile, hasLoad, scaleProfile } from './scale';
import type { Strength, Target } from './scale';
import { CLOSE, clockOf, popcount } from './steps';

/** 割合どおりの枚数を用意して切る。毎回くじを引くより、少ない回数でも割合が狂わない */
function deck<T>(items: readonly { value: T; share: number }[], count: number, rng: () => number): T[] {
  if (items.length === 0) return [];
  const out: T[] = [];
  let carry = 0;
  const total = items.reduce((s, i) => s + i.share, 0) || 1;
  for (const { value, share } of items) {
    carry += (share / total) * count;
    while (out.length < Math.round(carry)) out.push(value);
  }
  while (out.length < count) out.push(items[0].value);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const ALL_MASKS = Array.from({ length: 127 }, (_, i) => i + 1);
const BY_SIZE = Array.from({ length: 8 }, (_, k) => ALL_MASKS.filter((m) => popcount(m) === k));
/** 2つの打鍵が、ズレた1つのまとまりではなく、別々に数えられる間隔 */
const APART_MS = 47;
/** 縦連に数えられる、同じ鍵の間隔 */
const JACK_MS = 141;
/** 軸とみなされる、いちばん短い間隔に少し余裕を足したもの */
const AXIS_MS = 145;
const LEFT = 0b0000111;
const RIGHT = 0b1110000;

/** grid 等分した拍から count か所を選ぶ。隣どうしは near（1/48拍）より近づけない。元にない細かい間隔を足さないため */
function pickSlots(grid: number, count: number, near: number, first: boolean, rng: () => number): number[] {
  const all = Array.from({ length: grid }, (_, i) => i);
  let best: number[] = [];
  let widest = -Infinity;
  for (let i = 0; i < 40; i++) {
    const slots = all.slice(first || count < grid ? 1 : 0);
    const trial = first ? [0] : [];
    while (trial.length < Math.min(count, grid) && slots.length > 0) trial.push(slots.splice(Math.floor(rng() * slots.length), 1)[0]);
    trial.sort((a, b) => a - b);
    // 次の拍の頭までの間隔も見る
    const gaps = trial.map((v, k) => (((trial[k + 1] ?? grid) - v) * 48) / grid);
    // どうしても詰まる拍では、詰まる所をいちばん少なくする
    const fit = Math.min(near, ...gaps) - gaps.filter((g) => g < near - 0.01).length / 100;
    if (fit > widest) [best, widest] = [trial, fit];
    if (fit >= near - 0.001) break;
  }
  return best.map((v) => v / grid);
}

const SLOT = 0.25;
const slotOf = (beat: number) => Math.round(beat / SLOT);

/** 1小節16か所から count か所を選ぶ。小節をまたいで続くのは run 回までで、16分で隣り合うのは pairs 回 */
function barRhythm(count: number, run: number, pairs: number, rng: () => number): Set<number> {
  const longest = (s: ReadonlySet<number>) => {
    let [best, now] = [0, 0];
    for (let i = 0; i < 32; i++) best = Math.max(best, (now = s.has(i % 16) ? now + 1 : 0));
    return best;
  };
  let near = new Set<number>();
  let off = Infinity;
  for (let i = 0; i < 400 && off > 0; i++) {
    const slots = Array.from({ length: 16 }, (_, k) => k);
    const trial = new Set(Array.from({ length: Math.min(count, 16) }, () => slots.splice(Math.floor(rng() * slots.length), 1)[0]));
    const miss = Math.abs(longest(trial) - run) + Math.abs([...trial].filter((k) => trial.has((k + 1) % 16)).length - pairs);
    if (miss < off) [near, off] = [trial, miss];
  }
  return near;
}

/** 平均が v になる、隣り合う2つの整数の混ぜ方 */
const split01 = (v: number) => [{ value: Math.floor(v), share: 1 - (v % 1) }, { value: Math.floor(v) + 1, share: v % 1 }].filter((x) => x.share > 0.001);

/** 構造のある打鍵。16分の位置ごとの、必ず叩く鍵と、叩いてはいけない鍵 */
interface Fixed { must: Map<number, number>; never: Map<number, number>; /** 繰り返しの続く範囲 */ from: number; until: number }
function layFigures({ ostinato, bursts }: Figures, bars: number, jackMax: number, rng: () => number, range: { from: number; to: number } | null): Fixed {
  const fixed: Fixed = { must: new Map(), never: new Map(), from: (range?.from ?? 0) * 16, until: 0 };
  const add = (map: Map<number, number>, slot: number, mask: number) => map.set(slot, (map.get(slot) ?? 0) | mask);
  if (ostinato) {
    const lanes = [0, 1, 2, 3, 4, 5, 6];
    const long = range ? range.to - range.from : Math.max(1, Math.round(bars * ostinato.share));
    fixed.until = fixed.from + long * 16;
    const odd = new Set(deck([{ value: true, share: ostinato.exceptions }, { value: false, share: long - ostinato.exceptions }], long, rng).flatMap((v, i) => (v ? [i] : [])));
    ostinato.hits.forEach((hits, order) => {
      const lane = 1 << lanes.splice(Math.floor(rng() * lanes.length), 1)[0];
      const run = Math.max(1, Math.min(ostinato.run, jackMax) - (order > 0 ? 1 : 0));
      const usual = barRhythm(hits, run, ostinato.pairs[order] ?? 0, rng);
      // 例外の小節は、4拍目だけを裏返しの形にする。裏返しても同じなら、叩く所と休む所を入れ替える
      const last = [12, 13, 14, 15];
      const flipped = last.filter((k) => usual.has(27 - k));
      const other = new Set(flipped.some((k) => !usual.has(k)) ? flipped : last.filter((k) => !usual.has(k)));
      for (let slot = fixed.from; slot < fixed.until; slot++) {
        const at = slot % 16;
        const hit = order === 0 && at >= 12 && odd.has(Math.floor((slot - fixed.from) / 16)) ? other.has(at) : usual.has(at);
        add(hit ? fixed.must : fixed.never, slot, lane);
      }
    });
  }
  if (bursts) {
    const hits = Math.min(bursts.hits, jackMax);
    const room = (bars * 16) / bursts.times;
    const wide = Math.round(bursts.step / SLOT);
    const length = (hits - 1) * wide + 1;
    for (let k = 0; k < bursts.times; k++) {
      const lane = 1 << Math.floor(rng() * 7);
      const from = Math.floor((k * room + 1 + rng() * Math.max(0, room - length - 2)) / 2) * 2;
      for (let i = 0; i < hits; i++) add(fixed.must, from + i * wide, lane);
      for (let slot = from - wide; slot <= from + hits * wide; slot++) if (!((fixed.must.get(slot) ?? 0) & lane)) add(fixed.never, slot, lane);
    }
  }
  return fixed;
}

/** 皿の周期。1周期ぶんのリズムを決め、それを繰り返す */
function layScratches({ bars: cycle }: NonNullable<Figures['scratchCycle']>, bars: number, rng: () => number): number[] {
  const rhythm = cycle.map((gaps) => {
    // 16分で続く所は1つのまとまりのまま、ほかの間隔と順番を入れ替える
    const blocks = gaps.reduce<number[][]>((out, g) => {
      if (g === 1 && out.at(-1)?.[0] === 1) out.at(-1)!.push(g);
      else out.push([g]);
      return out;
    }, []);
    const order = deck(blocks.map((value) => ({ value, share: 1 })), blocks.length, rng).flat();
    const length = order.reduce((s, g) => s + g, 0);
    let at = Math.floor(rng() * (Math.floor((15 - length) / 2) + 1)) * 2;
    return [at, ...order.map((g) => (at += g))];
  });
  return Array.from({ length: bars }, (_, bar) => rhythm[bar % rhythm.length].map((slot) => bar * 4 + slot * SLOT)).flat();
}

/**
 * 移っていくトリル。頭を0拍とした、時刻と鍵。
 * 決まった打数で移ると、鍵を変えても元の譜面と同じ動きになりうる。移るまでの打数は不ぞろいにし、同じ打数が続く所も作らない
 */
function layTrill({ hits, moves, step, apart: widths }: NonNullable<Figures['movingTrill']>, rng: () => number): { at: number; mask: number }[] {
  const apart = widths[Math.floor(rng() * widths.length)];
  const low = Math.floor(rng() * Math.max(1, 7 - apart - (moves - 1)));
  const [up, highFirst, longFirst] = [rng() < 0.5, rng() < 0.5, rng() < 0.5];
  const lengths = Array.from({ length: moves }, (_, i) => hits + (i === moves - 1 && moves % 2 === 1 ? 0 : (i % 2 === 0) === longFirst ? 2 : -2));
  let i = 0;
  return lengths.flatMap((length, move) => Array.from({ length }, (_, k) => {
    const lane = low + (up ? move : moves - 1 - move) + ((k % 2 === 0) === highFirst ? apart : 0);
    return { at: i++ * step, mask: 1 << Math.min(6, lane) };
  }));
}
/** 終わりの速い階段。始まりの鍵と向きは決め直し、端で折り返す */
function layStairs({ hits, step }: NonNullable<Figures['closingStairs']>, rng: () => number): { at: number; mask: number }[] {
  let lane = Math.floor(rng() * 7);
  let direction = lane < 3 || (lane === 3 && rng() < 0.5) ? 1 : -1;
  return Array.from({ length: hits }, (_, i) => {
    if (i > 0) {
      if (lane + direction < 0 || lane + direction > 6) direction = -direction;
      lane += direction;
    }
    return { at: i * step, mask: 1 << lane };
  });
}
export const trillBeats = ({ hits, moves, step }: NonNullable<Figures['movingTrill']>): number => hits * moves * step;

interface Placed { beat: number; mask: number }
type Phrase = 'free' | 'jack' | 'axis' | 'stairs' | 'trill';

/** 1つの難所ぶんを合成する。返すのは、頭を0拍としたノーツと速さの変化 */
function synthesize(p: Target, seed: number): { notes: Omit<ChartNote, 'id' | 'timeMs' | 'endTimeMs'>[]; tempo: { beat: number; ratio: number }[]; beats: number; micro: Map<number, number> } {
  const rng = createRng(seed);
  const beats = p.bars * 4;
  const tune = p.tune ?? NO_TUNING;

  // 速さの変化。起きる回数と比、上がり続けるか下がり続けるかだけを受け継ぎ、場所は決め直す
  const spots = Array.from({ length: beats - 1 }, (_, i) => i + 1);
  const ratios = deck(p.tempo.ratios.map((r) => ({ value: r, share: 1 })), p.tempo.ratios.length, rng);
  if (p.tempo.trend !== 'mixed') ratios.sort((a, b) => (p.tempo.trend === 'up' ? a - b : b - a));
  const bandAt = (beat: number) => {
    let end = 0;
    return p.bands?.find((b) => beat < (end += b.bars * 4) - 0.01);
  };
  // 帯の決まっている区間では、速さはふつう小節の頭で変わり、帯の長さは変えない。帯の中のどの速さが長いかは決め直す
  const steady = p.bands?.flatMap((band, k) => {
    if (band.ratio !== undefined) return new Array<number>(Math.round(band.bars * 4)).fill(band.ratio);
    const own = [1, ...ratios].filter((r) => p.bands!.findIndex((b) => (p.tempo.trend === 'down' ? r >= b.to - 1e-6 : r <= b.to + 1e-6)) === k);
    // 速さの段数が小節より多ければ、拍ごとに変える
    const unit = own.length > band.bars ? 1 : 4;
    const long = own.map(() => 1);
    for (let extra = (band.bars * 4) / unit - own.length; extra > 0 && own.length > 0; extra--) long[Math.floor(rng() * own.length)]++;
    return own.flatMap((r, i) => new Array<number>(long[i] * unit).fill(r));
  });
  const tempo = steady ? steady.flatMap((ratio, beat) => (beat > 0 && ratio !== steady[beat - 1] ? [{ beat, ratio }] : [])) : ratios
    .map(() => spots.splice(Math.floor(rng() * spots.length), 1)[0] ?? 0)
    .sort((a, b) => a - b)
    .map((beat, i) => ({ beat, ratio: ratios[i] }))
    .filter((t) => t.beat > 0);

  // 1. リズム。1拍ごとの種類を割合どおりに並べ、密度の推移にいちばん合う並べ方を選ぶ
  const kinds = p.rhythms.map((r) => ({ value: r, share: r.share }));
  let rhythm = deck(kinds, beats, rng);
  let fit = Infinity;
  for (let i = 0; i < 24; i++) {
    const trial = deck(kinds, beats, rng);
    const mean = trial.reduce((s, r) => s + r.count, 0) / p.bars || 1;
    const off = p.flow.reduce((s, f, bar) => s + (trial.slice(bar * 4, bar * 4 + 4).reduce((a, r) => a + r.count, 0) / mean - f) ** 2, 0);
    if (off < fit) [rhythm, fit] = [trial, off];
  }
  if (p.bands) rhythm = p.bands.flatMap((b) => deck(split01(b.onsets).map((v) => ({ value: { grid: b.grid ?? 4, count: v.value, share: 1 }, share: v.share })), Math.round(b.bars * 4), rng));
  if (tune.afterChange > 0) {
    for (const t of tempo) {
      const densest = rhythm.reduce((a, r, i) => (r.count > rhythm[a].count ? i : a), 0);
      [rhythm[t.beat], rhythm[densest]] = [rhythm[densest], rhythm[t.beat]];
    }
  }
  const onsets: number[] = [];
  const beatMs = 60_000 / p.tempo.bpm;
  const tight = p.tight ?? 0;
  // ズレを崩した拍も、元にある細かさの刻みに乗せる
  const plain = tight > 0 ? ([4, 6, 8, 12, 16, 24].findLast((g) => 48 / g >= tight - 0.01) ?? 4) : 0;
  rhythm.forEach(({ grid: own, count, off, near = 0 }, beat) => {
    const grid = own === 0 && plain >= count ? plain : own;
    if (off !== undefined) {
      // 8分の位置と、裏の16分を分けて置く。8分を1つだけ叩くなら、たいてい拍の頭
      const main = count - off >= 2 ? [0, 0.5] : count - off === 1 ? [rng() < p.onBeat ? 0 : 0.5] : [];
      const spare = [0.25, 0.75];
      const between = Array.from({ length: Math.min(2, off) }, () => spare.splice(Math.floor(rng() * spare.length), 1)[0]);
      for (const at of [...main, ...between].sort((a, b) => a - b)) onsets.push(beat + at);
      return;
    }
    if (grid === 0) {
      // 刻みに乗らない拍。くっつかない間隔を先に取り、残りをでたらめに配る
      const least = Math.min(APART_MS / beatMs, 0.95 / count);
      const cuts = Array.from({ length: count + 1 }, () => -Math.log(1 - rng()));
      const spare = (1 - least * count) / cuts.reduce((a, b) => a + b, 0);
      let at = rng() < p.onBeat ? 0 : cuts[count] * spare;
      for (let i = 0; i < count; i++) {
        onsets.push(beat + at);
        at += least + cuts[i] * spare;
      }
      return;
    }
    if (count === 0) return;
    for (const at of pickSlots(grid, count, Math.max(near, tight), rng() < p.onBeat, rng)) onsets.push(beat + at);
  });

  // 構造のある打鍵は、位置を先に決める。繰り返しの続く所では、足りない分だけをほかの16分に足す
  const fixed = p.figures && layFigures(p.figures, p.bars, p.jackMax, rng, jackBars(p.bands));
  const inFixed = (slot: number) => !!fixed && slot >= fixed.from && slot < fixed.until;
  if (fixed) {
    const plain = onsets.filter((o) => !inFixed(slotOf(o)));
    const all = new Set([...plain, ...[...fixed.must.keys()].map((s) => s * SLOT)]);
    for (let beat = fixed.from / 4; beat * 4 < fixed.until; beat++) {
      const free = [0, 1, 2, 3].map((k) => beat + k * SLOT).filter((o) => !all.has(o));
      for (let more = rhythm[beat].count - (4 - free.length); more > 0 && free.length > 0; more--) all.add(free.splice(Math.floor(rng() * free.length), 1)[0]);
    }
    // 連打を足した分は、ほかの裏の16分から抜いて、全体の数をそろえる
    const spare = [...all].filter((o) => !inFixed(slotOf(o)) && slotOf(o) % 2 !== 0 && !fixed.must.has(slotOf(o)));
    for (let extra = all.size - new Set([...all].filter((o) => inFixed(slotOf(o)) || plain.includes(o))).size; extra > 0 && spare.length > 0; extra--) all.delete(spare.splice(Math.floor(rng() * spare.length), 1)[0]);
    onsets.splice(0, onsets.length, ...[...all].sort((a, b) => a - b));
  }

  const planned = onsets.length;
  // 配置の種類を2拍ずつに割り当てる
  const units = p.units;
  const jackShare = (units.jack ?? 0) + (units.microJack ?? 0);
  // 繰り返しのリズムがあれば、縦連はその中にある。ほかの所で縦連を足すと多すぎる
  const jackPhrases = p.figures?.ostinato ? 0 : jackShare;
  // 軸を押したまま階段が流れる区間では、軸を2拍ごとの割り当てとは別に重ねる
  const overlay = (p.figures?.anchor ?? 0) > 0;
  const climb = p.figures?.climb ?? 0;
  // 1.3 は、階段と数えられない端の分。流れの割合は、そのまま使う
  const stairsShare = climb > 0 ? climb / 1.3 : Math.max(units.stairs ?? 0, units.slope ?? 0);
  const phrases = deck<Phrase>(
    [
      { value: 'free', share: Math.max(0.05, 1 - jackPhrases - (overlay ? 0 : (units.axis ?? 0)) - stairsShare * 1.3 - (units.trill ?? 0)) },
      { value: 'jack', share: jackPhrases }, { value: 'axis', share: overlay ? 0 : (units.axis ?? 0) }, { value: 'stairs', share: stairsShare * 1.3 }, { value: 'trill', share: units.trill ?? 0 },
    ],
    Math.ceil(beats / 2), rng
  );
  // 軸は、同じ間隔で8回以上続いて初めて軸になる。まとめて置き、軸の鍵が来る拍には必ず打鍵を置く
  const axisStep = p.axisBeats * beatMs >= AXIS_MS ? p.axisBeats : ([0.5, 1, 2].find((b) => b * beatMs >= AXIS_MS) ?? 2);
  let axisFrom = -1;
  let axisTo = -1;
  if ((units.axis ?? 0) >= 0.1) {
    const length = Math.min(phrases.length, Math.max(overlay ? Math.round((units.axis ?? 0) * phrases.length) : phrases.filter((x) => x === 'axis').length, Math.ceil((axisStep * 11) / 2)));
    const start = Math.floor(rng() * (phrases.length - length + 1));
    for (let i = 0; i < phrases.length; i++) if (phrases[i] === 'axis') phrases[i] = 'free';
    if (!overlay) phrases.fill('axis', start, start + length);
    [axisFrom, axisTo] = [start * 2, (start + length) * 2];
    // 軸の鍵の間には、別の鍵を挟む
    for (let b = axisFrom; b < axisTo; b += axisStep) {
      if (!onsets.some((o) => Math.abs(o - b) < 0.01)) onsets.push(b);
      if (!onsets.some((o) => o > b + 0.01 && o < b + axisStep - 0.01) && axisStep * 24 >= tight - 0.01) onsets.push(b + axisStep / 2);
    }
    // 足した分は、軸の拍でない所から抜いて、全体の数をそろえる
    const spare = onsets.filter((o) => (o < axisFrom || o >= axisTo || Math.abs(((o - axisFrom) / axisStep) * 2 - Math.round(((o - axisFrom) / axisStep) * 2)) > 0.02) && Math.round(o * 4) % 4 !== 0);
    for (let extra = onsets.length - planned; extra > 0 && spare.length > 0; extra--) onsets.splice(onsets.indexOf(spare.splice(Math.floor(rng() * spare.length), 1)[0]), 1);
    onsets.sort((a, b) => a - b);
  }

  const inAxis = (beat: number, phrase: Phrase) => (overlay ? beat >= axisFrom - 1e-6 && beat < axisTo - 1e-6 : phrase === 'axis');
  // 決まった連打に使う鍵を軸にすると、そこで軸が途切れる。軸の範囲で使わない鍵から選ぶ
  const taken = overlay && fixed ? [...fixed.must, ...fixed.never].reduce((m, [slot, mask]) => (slot * SLOT >= axisFrom && slot * SLOT < axisTo ? m | mask : m), 0) : 0;
  const spareLanes = [0, 1, 2, 3, 4, 5, 6].filter((k) => !(taken & (1 << k)));
  const axisLane = !overlay ? -1 : spareLanes.length > 0 ? spareLanes[Math.floor(rng() * spareLanes.length)] : Math.floor(rng() * 7);

  // 合いの手を抜く。拍の頭と、軸の鍵が来る所は残す
  if (tune.thinFillers > 0) {
    const kept = onsets.filter((o) => {
      if (fixed && inFixed(slotOf(o))) return fixed.must.has(slotOf(o)) || rng() >= tune.thinFillers;
      const phrase = phrases[Math.floor(o / 2)];
      const turn = Math.abs((o - axisFrom) / axisStep - Math.round((o - axisFrom) / axisStep)) < 0.02;
      return (!inAxis(o, phrase) && phrase !== 'jack') || (inAxis(o, phrase) && turn) || Number.isInteger(o) || rng() >= tune.thinFillers;
    });
    onsets.splice(0, onsets.length, ...kept);
  }

  // 速さが変わる前後の手加減。繰り返しのリズムは主役なので崩さない
  if (tune.grace > 0 || tune.afterChange < 0) {
    const near = (o: number) => tempo.some((t) => o >= t.beat - tune.grace && o < t.beat - 1e-6);
    let after = 0;
    const kept = onsets.filter((o) => fixed?.must.has(slotOf(o)) || (!near(o) && !(tune.afterChange < 0 && tempo.some((t) => o > t.beat + 1e-6 && o < t.beat + 1) && after++ % 2 === 0)));
    onsets.splice(0, onsets.length, ...kept);
  }

  // 移っていくトリルは、どこかの拍から、ほかの打鍵をよけて置く
  const rolling = new Map<number, number>();
  const closing = p.figures?.closingStairs;
  const rollBeats = p.figures?.movingTrill ? Math.min(beats, trillBeats(p.figures.movingTrill)) : closing ? Math.min(beats, Math.ceil(closing.hits * closing.step - 0.01)) : 0;
  const rollFrom = closing ? beats - rollBeats : rollBeats > 0 ? Math.floor(rng() * (Math.floor(beats - rollBeats) + 1)) : beats;
  const inRoll = (beat: number) => beat >= rollFrom - 0.01 && beat < rollFrom + rollBeats - 0.01;
  if (rollBeats > 0) {
    for (const { at, mask } of closing ? layStairs(closing, rng) : layTrill(p.figures!.movingTrill!, rng)) rolling.set(rollFrom + at, mask);
    onsets.splice(0, onsets.length, ...onsets.filter((o) => !inRoll(o)), ...rolling.keys());
    onsets.sort((a, b) => a - b);
  }

  // 2. 押す数。間隔の広い所に厚いものが行きやすいようにして、無理な連打を避ける
  const sizes = deck(p.sizes.map((share, i) => ({ value: i + 1, share })), onsets.length, rng).sort((a, b) => b - a);
  // 階段は1鍵ずつでないと階段にならないので、薄いものを回す。裏の16分を分けて持つ区間では、厚いものを8分の位置へ回す
  const split = p.rhythms.some((r) => r.off !== undefined);
  const room = onsets.map((b, i) => ({ i, score: (rolling.has(b) ? -99 : 0) + (split && Math.abs(b * 2 - Math.round(b * 2)) < 0.01 ? 9 : 0) + (({ stairs: climb > 0 ? 0 : -3, axis: -0.5 } as Partial<Record<Phrase, number>>)[phrases[Math.floor(b / 2)]] ?? 0) + Math.min(1, b - (onsets[i - 1] ?? -1)) * 0.5 + (Number.isInteger(b) ? 0.1 : 0) + rng() }));
  room.sort((a, b) => b.score - a.score);
  const sizeOf = new Array<number>(onsets.length);
  room.forEach(({ i }, k) => (sizeOf[i] = sizes[k]));
  if (p.offSizes) {
    // 裏の16分は、裏だけの割合から配る。残りを8分の位置へ回す
    const isOff = (i: number) => Math.abs(onsets[i] * 2 - Math.round(onsets[i] * 2)) > 0.01;
    const own = room.map((x) => x.i).filter((i) => !rolling.has(onsets[i]));
    const offs = own.filter(isOff);
    const mains = own.filter((i) => !isOff(i));
    const thin = deck(p.offSizes.map((share, i) => ({ value: i + 1, share })), offs.length, rng);
    offs.forEach((i, k) => (sizeOf[i] = thin[k]));
    const left = p.sizes.map((share, i) => ({ value: i + 1, share: Math.max(0, share * own.length - thin.filter((v) => v === i + 1).length) }));
    const thick = deck(left, mains.length, rng).sort((a, b) => b - a);
    mains.forEach((i, k) => (sizeOf[i] = thick[k]));
  }

  if (p.bands) {
    const own = new Map<(typeof p.bands)[number], number[]>();
    onsets.forEach((o, i) => {
      const band = bandAt(o) ?? p.bands!.at(-1)!;
      own.set(band, [...(own.get(band) ?? []), i]);
    });
    for (const [band, list] of own) deck(band.sizes.map((share, i) => ({ value: i + 1, share })), list.length, rng).forEach((size, k) => (sizeOf[list[k]] = size));
  }

  // 3. 皿
  const cycle = p.figures?.scratchCycle;
  const cycleBars = cycle ? Math.round(p.bars * cycle.share) : 0;
  const scratch = cycle ? layScratches(cycle, cycleBars, rng) : [];
  let perBeat = p.scratch.perBeat;
  const openBeats = beats - cycleBars * 4 - Math.ceil(rollBeats);
  if ((cycle || rolling.size > 0) && openBeats > 0) {
    // 周期も移っていくトリルもない所に、残りの枚数だけを置く
    const rest = Math.max(0, p.scratch.perBeat.reduce((s, x) => s + x.count * x.share, 0) * beats - scratch.length) / openBeats;
    perBeat = [{ count: Math.floor(rest), share: 1 - (rest % 1) }, { count: Math.floor(rest) + 1, share: rest % 1 }];
  }
  const planOf = (list: typeof perBeat, n: number) => deck(list.map((s) => ({ value: { count: s.count, grid: s.grid }, share: s.share })), n, rng);
  /** 打鍵やほかの皿と、元より細かい間隔にならない所か */
  const clear = (at: number) => [...onsets, ...scratch].every((o) => Math.abs(o - at) < 0.01 || Math.abs(o - at) * 48 >= tight - 0.5);
  const beatOf = (i: number) => {
    const beat = cycleBars * 4 + i;
    return rollBeats > 0 && beat >= rollFrom ? beat + Math.ceil(rollBeats) : beat;
  };
  const plan = p.bands ? p.bands.flatMap((b) => planOf(split01(b.scratch).map((v) => ({ count: v.value, share: v.share })), Math.round(b.bars * 4))) : planOf(perBeat, Math.max(0, openBeats));
  // 12分などの皿は、鍵盤も同じ刻みの拍へ回す。違う刻みを重ねると、元にない細かい間隔が生まれる
  const threes = (grid: number | undefined) => grid !== undefined && grid % 3 === 0;
  plan.forEach((x, i) => {
    if (!threes(x.grid) || threes(rhythm[beatOf(i)]?.grid)) return;
    const to = plan.findIndex((y, k) => !threes(y.grid) && threes(rhythm[beatOf(k)]?.grid));
    if (to >= 0) [plan[i], plan[to]] = [plan[to], x];
  });
  plan.forEach(({ count, grid: written }, i) => {
    // 刻みが分からない3枚は、3等分ではなく16分に置く
    const grid = written ?? (count === 3 ? 4 : undefined);
    const beat = beatOf(i);
    if (count === 0) return;
    const own = onsets.filter((o) => o >= beat && o < beat + 1);
    const together = own.length > 0 && rng() < p.scratch.withKeys;
    const free = [0, 0.25, 0.5, 0.75].map((x) => beat + x).filter((x) => !own.some((o) => Math.abs(o - x) < 0.05) && clear(x));
    const start = together ? own[Math.floor(rng() * own.length)] : (free[Math.floor(rng() * free.length)] ?? own[0] ?? beat);
    const spread = grid && count > 1 && count <= grid ? pickSlots(grid, count, tight, rng() < 0.8, rng) : Array.from({ length: count }, (_, k) => k / count);
    for (let i = 0; i < count; i++) {
      let at = count === 1 ? start : beat + spread[i];
      // 細かすぎる所に来たら、いちばん近い打鍵にそろえる
      if (tight > 0 && !clear(at) && own.length > 0) at = own.reduce((a, b) => (Math.abs(b - at) < Math.abs(a - at) ? b : a));
      if (scratch.some((s) => Math.abs(s - at) < 0.01)) continue;
      if (scratch.length === 0 || (at - scratch.at(-1)!) * beatMs >= p.scratch.minMs - 6) scratch.push(at);
    }
  });

  // 4. 鍵盤の配置。元の並びは知らないので、割合と間隔の決まりだけから選び直す
  const cnLengths = deck(p.cn.beats.map((c) => ({ value: c.length, share: c.share })), 64, rng);
  const lastBeat = new Array<number>(7).fill(-9);
  const busy = new Array<number>(7).fill(-9);
  const runs = new Array<number>(7).fill(0);
  /** 16分以下で続いた回数。8分の連なりから決めた jackMax とは別に、元の上限を守る */
  const close = new Array<number>(7).fill(0);
  const closeMax = p.closeMax ?? Infinity;
  /** ズレで遅れたノーツは、次の同じ鍵に近づく */
  const closeBeats = CLOSE + (p.micro.rate > 0 ? Math.max(0, ...p.micro.gapsMs) / beatMs : 0);
  /** 同じ押し方を、元と同じくらい使い回す。はじめのうちに形をそろえ、あとはその中から選ぶ */
  const seen = new Set<number>();
  const vocabulary = (i: number) => ((p.shapes ?? 1) * onsets.length * (1 - Math.exp((-3 * (i + 1)) / onsets.length))) / (1 - Math.exp(-3));
  const placed: Placed[] = [];
  const notes: Omit<ChartNote, 'id' | 'timeMs' | 'endTimeMs'>[] = [];
  let [repeats, alternates, lefts, sides, cns, total, quicks] = [0, 0, 0, 0, 0, 0, 0];
  let [focus, direction, phraseAt] = [3, 1, -1];
  onsets.forEach((beat, i) => {
    const [before, before2] = [placed.at(-1)?.mask ?? 0, placed.at(-2)?.mask ?? 0];
    const at = Math.floor(beat / 2);
    const phrase = phrases[at] ?? 'free';
    if (at !== phraseAt) {
      // 軸は長く続いて初めて軸になるので、続きの間は同じ鍵を使う
      if (!(phrase === 'axis' && phrases[phraseAt] === 'axis')) focus = Math.floor(rng() * 7);
      phraseAt = at;
      direction = rng() < 0.5 ? 1 : -1;
      // 同時押しの混じる階段は、端の近くから始めて、折り返しで短く切れないようにする
      if (phrase === 'stairs' && climb > 0) focus = direction > 0 ? Math.floor(rng() * 3) - 1 : 7 - Math.floor(rng() * 3);
    }
    const repeatGoal = p.repeat - repeats / Math.max(1, i);
    const alternateGoal = p.alternate - alternates / Math.max(1, i);
    const leftGoal = p.left - lefts / Math.max(1, sides);
    // 縦連になる速さで同じ鍵へ戻る打鍵が、元より増えないようにする
    const quickGoal = jackShare - (1.6 * quicks) / Math.max(8, total);
    const isQuick = (lane: number) => (beat - lastBeat[lane]) * beatMs <= JACK_MS;
    // 縦連の出ない速さでは、16分以下で同じ鍵へ戻らない
    const loose = bandAt(beat)?.jack === false;
    // 軸の始まる直前に軸の鍵を押すと、始まりを押せなくなる
    const open = (lane: number) => !(lane === axisLane && beat < axisFrom && beat > axisFrom - 0.45) && !(loose && beat - lastBeat[lane] < 0.45) && (beat - lastBeat[lane]) * beatMs >= p.jackMs - 6 && beat > busy[lane] + 0.05 && ((beat - lastBeat[lane]) * beatMs >= 230 || runs[lane] < p.jackMax) && (beat - lastBeat[lane] > closeBeats || close[lane] < closeMax);
    const slot = Math.abs(beat / SLOT - slotOf(beat)) < 1e-6 ? slotOf(beat) : -1;
    const must = fixed?.must.get(slot) ?? 0;
    const never = fixed?.never.get(slot) ?? 0;
    let best: number[] = [];
    // 押せる鍵が足りなければ、押す数を減らす
    // 決まった連打と軸が重なる拍では、両方を押せる数にする
    const axisTurn = inAxis(beat, phrase) && overlay && Math.abs((beat - axisFrom) / axisStep - Math.round((beat - axisFrom) / axisStep)) < 0.02;
    for (let size = Math.max(sizeOf[i], popcount(axisTurn ? must | (1 << axisLane) : must)); size > 0 && best.length === 0; size--) {
      best = BY_SIZE[size].filter((m) => (m & must) === must && !(m & never) && [0, 1, 2, 3, 4, 5, 6].every((k) => !(m & (1 << k)) || !!(must & (1 << k)) || open(k)));
    }
    if (rolling.has(beat)) best = [rolling.get(beat)!];
    if (best.length === 0 && must) best = [must];
    if (best.length === 0) return;
    // 軸の鍵は、決まった拍でだけ押す
    if (inAxis(beat, phrase)) {
      const lane = overlay ? axisLane : focus;
      const turn = Math.abs((beat - axisFrom) / axisStep - Math.round((beat - axisFrom) / axisStep)) < 0.02;
      const only = best.filter((m) => !!(m & (1 << lane)) === turn);
      if (only.length > 0) best = only;
    }
    // 同時押しの混じる階段。流れの鍵だけを1つずつ隣へ進め、残りの鍵は自由に選ぶ
    if (phrase === 'stairs' && climb > 0) {
      if (focus + direction < 0 || focus + direction > 6) direction = -direction;
      const next = best.filter((m) => m & (1 << (focus + direction)));
      if (next.length > 0) best = next;
      focus += direction;
    }
    const weights = best.map((m) => {
      const same = popcount(m & before);
      const skip = popcount(m & before2 & ~before);
      if (phrase === 'stairs' && climb === 0 && popcount(m) === 1 && popcount(before) === 1) {
        const step = Math.log2(m) - Math.log2(before);
        return step === direction ? 200 : step === direction * 2 ? 20 : 0.05;
      }
      // 同時押しのまま1鍵ずつずれていく、二重階段
      if (phrase === 'stairs' && climb === 0 && popcount(m) > 1 && m === (direction > 0 ? before << 1 : before >> 1) && popcount(m) === popcount(before)) return 100;
      let w = 35 * repeatGoal * Math.min(1, same) + 8 * alternateGoal * Math.min(1, skip);
      w -= same > 1 && !(units.gachi ?? 0) ? 0.8 * (same - 1) : 0;
      w += 1.5 * leftGoal * (popcount(m & LEFT) - popcount(m & RIGHT));
      if (tune.scratchSide !== 0 && scratch.some((s) => Math.abs(s - beat) * beatMs < 120)) w += tune.scratchSide * popcount(m & LEFT);
      const quick = [0, 1, 2, 3, 4, 5, 6].filter((k) => m & (1 << k) && isQuick(k)).length;
      w += quick * Math.min(1, 25 * quickGoal - 0.5);
      if (p.shapes !== undefined) w += seen.has(m) === seen.size >= vocabulary(i) ? 2.5 : 0;
      if (phrase === 'jack' && m & (1 << focus)) w += 7;
      if (phrase === 'trill' && before2 && m === before2) w += 4;
      return Math.exp(Math.min(8, w));
    });
    let r = rng() * weights.reduce((s, w) => s + w, 0);
    const mask = best[Math.max(0, weights.findIndex((w) => (r -= w) <= 0))];
    // 端まで行った階段は折り返す
    if (phrase === 'stairs' && climb === 0 && (mask & 1 || mask & 64)) direction = -direction;
    if (mask & before) repeats++;
    if (mask & before2) alternates++;
    placed.push({ beat, mask });
    seen.add(mask);
    for (let k = 0; k < 7; k++) {
      if (!(mask & (1 << k))) continue;
      if (isQuick(k)) quicks++;
      close[k] = beat - lastBeat[k] <= closeBeats ? close[k] + 1 : 1;
      runs[k] = (beat - lastBeat[k]) * beatMs < 230 ? runs[k] + 1 : 1;
      lastBeat[k] = beat;
      total++;
      if (k !== 3) sides++;
      if (k < 3) lefts++;
      const holding = busy.filter((b) => b > beat).length;
      const wantsCn = cnLengths.length > 0 && cns < p.cn.rate * (total + scratch.length * (i / onsets.length)) && holding < Math.max(1, p.cn.maxHeld);
      if (wantsCn) {
        const end = beat + cnLengths[cns++ % cnLengths.length];
        if (end <= beats) {
          busy[k] = end;
          notes.push({ t: beat, l: k + 1, type: 1, end });
          continue;
        }
      }
      notes.push({ t: beat, l: k + 1, type: 0 });
    }
  });
  for (const t of scratch) notes.push({ t, l: 0, type: 0 });

  // 5. ズレ。まとまりの一部を、割合と幅の範囲で遅らせる。すぐ次に打鍵がある所では、それとくっつくので遅らせない
  const micro = new Map<number, number>();
  if (p.micro.rate > 0) {
    const gapAfter = (i: number) => ((placed[i + 1]?.beat ?? beats) - placed[i].beat) * beatMs;
    const able = placed.map((_, i) => i).filter((i) => popcount(placed[i].mask) > 1 && gapAfter(i) >= APART_MS);
    const [low, mid, high] = p.micro.gapsMs;
    for (let left = Math.round(p.micro.rate * placed.length); left > 0 && able.length > 0; left--) {
      const i = able.splice(Math.floor(rng() * able.length), 1)[0];
      const own = notes.filter((n) => n.t === placed[i].beat && n.l !== 0);
      const late = own.filter(() => rng() < 0.5).slice(0, own.length - 1);
      const u = rng();
      const delay = u < 0.5 ? low + (mid - low) * u * 2 : mid + (high - mid) * (u * 2 - 1);
      for (const n of late.length ? late : own.slice(0, 1)) micro.set(notes.indexOf(n), Math.min(delay, gapAfter(i) - 20));
    }
  }
  return { notes, tempo, beats, micro };
}

export interface DrillPart { hard: number; fromBeat: number; toBeat: number; /** 実際に使った速度帯の長さ */ bands?: SpeedBand[] }
export interface Drill { data: BmsChartData; parts: DrillPart[] }

/** 速さの変わる時刻が元の曲とそっくり同じにならないよう、最初の帯を必ず1小節だけ伸び縮みさせ、最後の帯で帳尻を合わせる */
function shiftBands(bands: readonly SpeedBand[], rng: () => number): SpeedBand[] {
  const last = bands.length - 1;
  if (last < 1) return [...bands];
  const by = bands[0].bars > 1 && rng() < 0.5 ? -1 : bands[last].bars > 1 ? 1 : bands[0].bars > 1 ? -1 : 0;
  return bands.map((b, i) => (i === 0 ? { ...b, bars: b.bars + by } : i === last ? { ...b, bars: b.bars - by } : b));
}

const LEAD_BEATS = 4;
/** 速さの違う難所へ移るときだけ、持ち直すための1小節を置く。同じ速さなら、休みを入れずにつなぐ */
const GEAR_BEATS = 4;
/** 難所ドリルの長さ（秒）。短ければ、同じ特徴で作り直したものをもう一巡つなぐ */
export const DRILL_SECONDS = { min: 30, max: 60 };

/** 合成で狙う特徴。難しさの段階と重点練習を反映したもの */
export const targetsOf = (blueprint: Blueprint, strength: Strength, weak: readonly Load[] = []) =>
  blueprint.hard.map((h) => focusProfile(scaleProfile(h, h.main ?? blueprint.overall.mainLoad, strength), weak));

/** 区間のつなぎ目で、同じ鍵の16分が元の上限より長く続かないようにする。つなぎ目の直後の1打だけを抜く */
function trimSeams(notes: ChartNote[], parts: readonly DrillPart[], targets: readonly Target[]): void {
  for (const { hard, fromBeat } of parts.slice(1)) {
    const most = targets[hard].closeMax;
    if (most === undefined) continue;
    for (let lane = 1; lane <= 7; lane++) {
      let [run, last] = [0, -Infinity];
      for (const n of notes.filter((x) => x.l === lane && x.t > fromBeat - 3 && x.t < fromBeat + 3)) {
        run = n.t - last <= CLOSE ? run + 1 : 1;
        if (run > most && n.t >= fromBeat - 0.01) {
          notes.splice(notes.indexOf(n), 1);
          run = 0;
          last = -Infinity;
        } else last = n.t;
      }
    }
  }
  notes.forEach((n, i) => (n.id = i + 1));
}

/** 難所だけを集めたドリル。同じ引数なら、必ず同じ譜面になる */
export function makeDrill(blueprint: Blueprint, strength: Strength, seed: number, weak: readonly Load[] = []): Drill {
  const targets = targetsOf(blueprint, strength, weak);
  /** 重点練習では、苦手な要素のある難所を先に選ぶ */
  const wanted = (i: number) => (blueprint.hard[i].main === 'sofran' || blueprint.hard[i].reasons[0] === 'sofran' ? 1000 : 0) + blueprint.hard[i].score * (weak.some((l) => hasLoad(blueprint.hard[i], l) && blueprint.hard[i].reasons.includes(l)) ? 1.4 : 1);
  const timeline: BpmSegment[] = [];
  const raw: (Omit<ChartNote, 'id' | 'timeMs' | 'endTimeMs'> & { late: number })[] = [];
  const parts: DrillPart[] = [];
  let beat = LEAD_BEATS;
  let seconds = 0;
  const speed = (at: number, bpm: number) => {
    const last = timeline.at(-1);
    if (last?.bpm === bpm) return;
    timeline.push({ beat: at, bpm, timeMs: last ? last.timeMs + ((at - last.beat) * 60_000) / last.bpm : 0 });
  };
  if (targets.length > 0) speed(0, targets[0].tempo.bpm);
  // 60秒に収まる分だけ、難しい所から先に選ぶ。並べる順番は曲の順
  const lengthOf = ({ bars, tempo, bands }: Target) => {
    if (bands?.every((b) => b.ratio !== undefined)) return bands.reduce((s, b) => s + (b.bars * 240) / (tempo.bpm * b.ratio!), 0);
    // 加速・減速し続ける所は、始まりの速さで数えると実際と大きくずれる
    const pace = tempo.trend === 'mixed' ? [1] : [1, ...tempo.ratios];
    return ((bars * 4 * 60) / tempo.bpm) * (pace.reduce((sum, r) => sum + 1 / r, 0) / pace.length);
  };
  const chosen = new Set<number>();
  let sum = 0;
  for (const i of targets.map((_, k) => k).sort((a, b) => wanted(b) - wanted(a))) {
    if (chosen.size > 0 && sum + lengthOf(targets[i]) > DRILL_SECONDS.max) continue;
    chosen.add(i);
    sum += lengthOf(targets[i]);
  }
  // 難所だけを集めると、皿の区間が曲よりずっと多くなりうる。曲全体での割合の1.5倍までに収める
  const share = blueprint.overall.scratchBars;
  const busiest = share === undefined ? 1 : Math.max(share * 1.5, share + 0.1);
  const busyOf = (p: Target) => p.scratch.busy ?? 0;
  let [bars, busy] = [0, 0];
  const others = [...chosen].some((i) => busyOf(targets[i]) < busiest);
  const enough = () => seconds >= DRILL_SECONDS.min && (!others || busy <= busiest * bars);
  for (let round = 0; round < 8 && targets.length > 0 && !enough(); round++) {
    for (const [hard, p] of targets.entries()) {
      const length = lengthOf(p);
      if (!chosen.has(hard) || (seconds > 0 && seconds + length > DRILL_SECONDS.max)) continue;
      if (round > 0 && others && busyOf(p) > busiest && busy + busyOf(p) * p.bars > busiest * (bars + p.bars)) continue;
      bars += p.bars;
      busy += busyOf(p) * p.bars;
      const own = (seed + round * 7919 + hard * 104729) >>> 0;
      const bands = p.bands && shiftBands(p.bands, createRng(own ^ 0x5bd1));
      const made = synthesize(bands ? { ...p, bands } : p, own);
      const from = timeline.at(-1)!.bpm;
      // 元の曲で空白のない所には、空白を作らない
      const gear = p.gaps?.before ?? targets[parts.at(-1)?.hard ?? hard].gaps?.after ?? GEAR_BEATS;
      if (parts.length > 0 && gear > 0 && Math.abs(from / p.tempo.bpm - 1) > 0.02) {
        beat += gear;
        seconds += (gear * 60) / p.tempo.bpm;
      }
      if (parts.length > 0) speed(from === timeline.at(-1)!.bpm && beat > parts.at(-1)!.toBeat ? beat - gear / 2 : beat, p.tempo.bpm);
      for (const t of made.tempo) speed(beat + t.beat, p.tempo.bpm * t.ratio);
      made.notes.forEach((n, i) => raw.push({ ...n, t: beat + n.t, ...(n.end === undefined ? {} : { end: beat + n.end }), late: made.micro.get(i) ?? 0 }));
      parts.push({ hard, fromBeat: beat, toBeat: beat + made.beats, ...(bands ? { bands } : {}) });
      beat += made.beats;
      seconds += length;
    }
  }
  const clock = clockOf(timeline.length ? timeline : [{ beat: 0, bpm: 150, timeMs: 0 }]);
  const bpmAt = (b: number) => timeline.findLast((s) => s.beat <= b + 1e-9)!.bpm;
  const notes = raw
    .map((n): ChartNote => {
      const t = n.t + (n.late * bpmAt(n.t)) / 60_000;
      return { id: 0, t, timeMs: clock(t), l: n.l, type: n.type, ...(n.end === undefined ? {} : { end: n.end, endTimeMs: clock(n.end) }) };
    })
    .sort((a, b) => a.timeMs - b.timeMs || a.l - b.l)
    // ズレで遅らせたノーツが、同じ鍵の次の打鍵に重なることがある
    .filter((n, i, list) => !list.slice(Math.max(0, i - 12), i).some((m) => m.l === n.l && n.timeMs - (m.endTimeMs ?? m.timeMs) < 25))
    .map((n, i) => ({ ...n, id: i + 1 }));
  trimSeams(notes, parts, targets);
  return { data: { timeline, bars: Array.from({ length: Math.ceil(beat / 4) }, (_, i) => i * 4), notes }, parts };
}
