import type { BmsRadarAxis } from '../bms/bmsRadar';
import type { Load } from './analyzeSong';
import type { Profile } from './blueprint';

export const STRENGTHS = ['gentle', 'same', 'hard'] as const;
export type Strength = (typeof STRENGTHS)[number];
export const STRENGTH_LABELS: Record<Strength, string> = { gentle: '控えめ', same: '同じくらい', hard: '元より難しく' };

/** Blueprint の割合だけでは表せない、合成のときの手加減。0 が「元の曲なり」 */
export interface Tuning {
  /** 皿の近くで、皿側の鍵（1〜3鍵）を使う度合い。−で避ける */
  scratchSide: number;
  /** 速さが変わる前に空ける拍数 */
  grace: number;
  /** 速さが変わった直後の1拍。−で薄く、＋でいちばん詰まった拍を置く */
  afterChange: -1 | 0 | 1;
  /** 軸・縦連の部分で、合いの手（軸でない打鍵）を抜く割合 */
  thinFillers: number;
}
export const NO_TUNING: Tuning = { scratchSide: 0, grace: 0, afterChange: 0, thinFillers: 0 };

export type Target = Profile & { bars: number; flow: number[]; tune?: Tuning; main?: Load };

/** 主役ごとの、守るものと動かすもの。画面と文書でも同じ言葉を使う */
export const SCALING_NOTES: Record<Load, { keep: string; gentle: string; hard: string }> = {
  density: { keep: '配置の流れと連続感', gentle: 'BPM 92%、同時押しの混入を減らす', hard: 'BPM 105%、長さ 1.3倍、同時押しを少し足す' },
  hand: { keep: '片手への寄り方', gentle: 'BPM 92%、同時押しの混入を減らす', hard: 'BPM 105%、長さ 1.3倍、同時押しを少し足す' },
  chord: { keep: '同時押しの数と厚み', gentle: 'BPM 92%', hard: 'BPM 105%、長さ 1.3倍' },
  scratch: { keep: '皿の周期とリズム', gentle: 'BPM 92%、鍵盤の同時押しと、皿の近くの1〜3鍵を減らす', hard: 'BPM 105%、皿を少し増やし、皿の近くに1〜3鍵を寄せる' },
  jack: { keep: '軸・縦連の拍感', gentle: 'BPM 92%、合いの手を減らし、最大連打を 0.75倍', hard: 'BPM 105%、軸でない側を同時押しにし、微ズレを混ぜ、連打を 1.25倍' },
  sofran: { keep: 'BPM の変化の比と回数', gentle: 'BPM はそのまま（速度帯ごとの中身が分かる曲は 92%）、変化の前に半拍空け（空白のない曲では空けない）、直後の1拍を軽くする', hard: 'BPM はそのまま、変化の直後にいちばん詰まった拍を置く' },
  delay: { keep: 'ズレの幅', gentle: 'BPM 92%、ズレを 0.7倍', hard: 'BPM 105%、ズレを 1.3倍にし、皿を少し絡める' },
  cn: { keep: '押さえる本数と長さ', gentle: 'BPM 92%、同時押しを減らす', hard: 'BPM 105%、同時押しを少し足す' },
};

const clamp = (v: number, low = 0, high = 1) => Math.min(high, Math.max(low, v));

function moveSizes(before: readonly number[], amount: number): number[] {
  const sizes = [...before];
  for (let k = 1; k < 7; k++) {
    const moved = before[amount > 0 ? k - 1 : k] * Math.abs(amount);
    sizes[amount > 0 ? k - 1 : k] -= moved;
    sizes[amount > 0 ? k : k - 1] += moved;
  }
  return sizes;
}

/** 同時押しの混ぜ方だけを変える。amount の割合だけ、1つ厚い方（−なら薄い方）へ移す */
function thicken(p: Target, amount: number): void {
  const mean = () => p.sizes.reduce((s, v, i) => s + v * (i + 1), 0) || 1;
  const old = mean();
  p.sizes = moveSizes(p.sizes, amount);
  const scratches = perBeatOf(p);
  p.notesPerBeat = (p.notesPerBeat - scratches) * (mean() / old) + scratches;
}

/** 裏の16分を、その割合だけ抜く */
function thinOffs(p: Target, amount: number): void {
  const old = p.rhythms.reduce((s, r) => s + r.count * r.share, 0);
  p.rhythms = p.rhythms.flatMap((r) => (r.off ? [{ ...r, share: r.share * (1 - amount) }, { ...r, count: r.count - r.off, off: 0, share: r.share * amount }] : [r]));
  const scratches = perBeatOf(p);
  p.notesPerBeat = (p.notesPerBeat - scratches) * (p.rhythms.reduce((s, r) => s + r.count * r.share, 0) / old) + scratches;
}

/** どの速度帯も、同じ割合でノーツを増減する。減らすときは打鍵を抜き、増やすときは同時押しを足す（16分はもう埋まっている） */
function scaleBands(p: Target, rate: number): void {
  const mean = (sizes: readonly number[]) => sizes.reduce((s, v, i) => s + v * (i + 1), 0);
  const total = () => p.bands!.reduce((s, b) => s + b.onsets * mean(b.sizes) * b.bars, 0);
  const old = total();
  for (const b of p.bands!) {
    if (rate < 1) b.onsets *= rate;
    else b.sizes = moveSizes(b.sizes, (rate - 1) * mean(b.sizes));
  }
  if (rate > 1) p.sizes = moveSizes(p.sizes, (rate - 1) * mean(p.sizes));
  const scratches = perBeatOf(p);
  p.notesPerBeat = (p.notesPerBeat - scratches) * (total() / old) + scratches;
}

const perBeatOf = (p: Target): number => p.scratch.perBeat.reduce((s, x) => s + x.count * x.share, 0);

/** 皿のない拍の一部に、1枚ずつ足す。もとの周期は崩さない */
function addScratches(p: Target, share: number): void {
  const none = p.scratch.perBeat.find((x) => x.count === 0);
  const moved = none ? Math.min(none.share, share) : 0;
  if (moved === 0) return;
  none!.share -= moved;
  const one = p.scratch.perBeat.find((x) => x.count === 1);
  if (one) one.share += moved;
  else p.scratch.perBeat.push({ count: 1, share: moved });
  p.scratch.minMs = Math.min(p.scratch.minMs, 300);
  p.notesPerBeat += moved;
}

function changeSpeed(p: Target, rate: number): void {
  p.tempo.bpm *= rate;
  p.jackMs /= rate;
  p.scratch.minMs /= rate;
}

function lengthen(p: Target, rate: number): void {
  p.bars = Math.max(2, Math.round(p.bars * rate));
  p.flow = Array.from({ length: p.bars }, (_, i) => p.flow[i % p.flow.length]);
}

const [SLOWER, FASTER] = [0.92, 1.05];

/**
 * 難しさの3段階。その曲の主役の要素には触らず、脇の負荷と速さで上げ下げする。
 * 控えめで長さを縮めないのは、ドリルは30秒になるまで繰り返すので、縮めても楽にならないため。
 */
export function scaleProfile<T extends Target>(profile: T, main: Load, strength: Strength): T {
  if (strength === 'same') return profile;
  const hard = strength === 'hard';
  const p: T = structuredClone(profile);
  const tune = (p.tune = { ...NO_TUNING, ...p.tune });
  // 速さの変化が主役の区間は速さを変えないが、帯ごとの中身が分かっていれば、比を保ったまま全体を遅くできる
  if (main !== 'sofran' || (!hard && p.bands)) changeSpeed(p, hard ? FASTER : SLOWER);
  switch (main) {
    case 'density':
    case 'hand':
      thicken(p, hard ? 0.1 : -0.2);
      if (hard) lengthen(p, 1.3);
      break;
    case 'chord':
      if (hard) lengthen(p, 1.3);
      break;
    case 'scratch':
      tune.scratchSide = hard ? 1 : -1.5;
      if (hard) addScratches(p, 0.1);
      else thicken(p, -0.2);
      break;
    case 'jack':
      p.jackMax = Math.max(2, Math.round(p.jackMax * (hard ? 1.25 : 0.75)));
      if (hard) {
        thicken(p, 0.12);
        p.micro.rate = clamp(p.micro.rate + 0.06);
        if (p.micro.gapsMs.length === 0) p.micro.gapsMs = [12, 20, 30];
      } else {
        tune.thinFillers = 0.2;
        // 短い連打は減らすと別のものになるので残し、まわりの同時押しを軽くする
        if (p.figures?.bursts) {
          thicken(p, -0.35);
          thinOffs(p, 0.3);
        }
      }
      break;
    case 'sofran':
      // 前後に空白のない区間では、変わり目にも空白を作らない
      tune.grace = hard || p.gaps ? 0 : 0.5;
      if (p.bands) scaleBands(p, hard ? 1.08 : 0.85);
      tune.afterChange = hard ? 1 : -1;
      // 縦連の繰り返しも主役なら、それは残して合いの手を抜く
      if (!hard && p.figures?.ostinato) {
        tune.thinFillers = 0.2;
        // 合いの手だけを抜くと縦連の割合が上がるので、縦連も一緒に減らす
        p.figures.ostinato.hits = p.figures.ostinato.hits.map((h) => Math.max(1, h - 1));
        p.figures.ostinato.pairs = p.figures.ostinato.pairs.map((n) => Math.max(0, n - 1));
      }
      break;
    case 'delay':
      p.micro.rate = clamp(p.micro.rate * (hard ? 1.3 : 0.7), 0, 0.7);
      if (hard) addScratches(p, 0.08);
      break;
    case 'cn':
      thicken(p, hard ? 0.1 : -0.2);
      break;
  }
  return p;
}

/** レーダーの軸を、難所の負荷の言葉に直す */
export const LOAD_OF_AXIS: Record<BmsRadarAxis, Load> = {
  NOTES: 'density', PEAK: 'density', CHORD: 'chord', gachi: 'chord', jack: 'jack', axis: 'jack', delay: 'delay', SCRATCH: 'scratch', SOFRAN: 'sofran', CHARGE: 'cn',
};

/** その区間に、重点練習できるだけの要素があるか。ない要素を足すと、その曲の練習ではなくなる */
export function hasLoad(p: Profile, load: Load): boolean {
  switch (load) {
    case 'chord': return p.sizes.slice(1).reduce((s, v) => s + v, 0) >= 0.2;
    case 'jack': return (p.units.jack ?? 0) + (p.units.microJack ?? 0) + (p.units.axis ?? 0) >= 0.08;
    case 'scratch': return p.scratch.perBeat.reduce((s, x) => s + x.count * x.share, 0) >= 0.1;
    case 'cn': return p.cn.rate >= 0.05;
    case 'delay': return p.micro.rate >= 0.08;
    case 'sofran': return p.tempo.ratios.length > 0;
    case 'density':
    case 'hand': return true;
  }
}

/**
 * 重点練習。難所にある苦手な要素だけを濃くし、その分だけ全体の速さを落とす。
 * 選んだ難しさの段階は変えず、負荷の配分だけを動かす。
 */
export function focusProfile<T extends Target>(profile: T, weak: readonly Load[]): T {
  const own = weak.filter((l) => hasLoad(profile, l) && l !== 'hand');
  if (own.length === 0) return profile;
  const p: T = structuredClone(profile);
  const tune = (p.tune = { ...NO_TUNING, ...p.tune });
  for (const load of own.slice(0, 2)) {
    if (load === 'chord') thicken(p, 0.15);
    else if (load === 'jack') {
      p.jackMax = Math.round(p.jackMax * 1.25);
      for (const u of ['jack', 'microJack', 'axis'] as const) if (p.units[u]) p.units[u] = clamp(p.units[u] * 1.4, 0, 0.9);
    } else if (load === 'scratch') addScratches(p, 0.15);
    else if (load === 'cn') p.cn.rate = clamp(p.cn.rate * 1.3, 0, 0.6);
    else if (load === 'delay') p.micro.rate = clamp(p.micro.rate * 1.3, 0, 0.7);
    else if (load === 'sofran') tune.afterChange = 1;
    else if (load === 'density') lengthen(p, 1.25);
  }
  // 物量は速さそのものなので落とさない
  if (own[0] !== 'density' && p.tempo.ratios.length === 0) changeSpeed(p, 0.96);
  return p;
}
