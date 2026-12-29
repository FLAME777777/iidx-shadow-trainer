import type { BmsChartData } from '../bms/bmsChart';
import { noteUnits, speedPointsFromBpm } from '../chartTraits';
import type { NoteUnit } from '../chartTraits';
import { analyzeSong, loadIn } from './analyzeSong';
import type { HardSection, Load, SongAnalysis } from './analyzeSong';
import { SONG_ENGINE_VERSION, closeRunOf, popcount, stepsOf, tightOf, within } from './steps';

/**
 * 曲の特徴だけを抜き出したもの。ここから新しい譜面を合成する。
 * **レーンの番号も、個々のノーツの時刻も入れない**。割合・回数・長さだけを、丸めて持つ。
 * 元の譜面には戻せない（同じ Blueprint になる譜面は無数にある）。
 */
export interface Blueprint {
  format: 'song-blueprint';
  version: 1;
  /** 解析の版。元データのハッシュとの組で、作り直しが要るかを決める */
  engine: string;
  /** 元の譜面のハッシュ。どの譜面の特徴かを指すだけで、中身は分からない */
  chart: { songId: string; chartId: string; title: string; artist: string; level: string };
  provenance: Provenance;
  overall: { seconds: number; density: number; peak: number; shape: string; mainLoad: Load; /** 皿の多い小節（4枚以上）の、曲全体での割合。ドリルが皿の区間ばかりにならないように使う */ scratchBars?: number };
  /** 4小節ごとの特徴 */
  blocks: Profile[];
  /** 難所。1つの特徴に、いくつ分の小節かを付ける */
  hard: (Profile & { bars: number; position: number; reasons: Load[]; score: number; /** 区間の中だけで見た、1秒あたりの負荷。測れなければ 0 */ load: number; /** この区間の主役。なければ曲全体の主役 */ main?: Load; flow: number[] })[];
}

/** データの出どころ。分からないものは、いちばん狭い扱いにする */
export interface Provenance {
  /** どこから手に入れたか */
  /** measured は、手元の校正用データを機械で数えた統計。譜面は残していない */
  obtained: 'local-file' | 'commentary' | 'measured';
  note: string;
  /** own-summary は、解説を読んで自分で書いた要約。元の文章も譜面も含まない */
  license: 'unknown' | 'own-summary';
  /** 解析してよい範囲。local は、この端末の中だけ */
  analysis: 'local' | 'any';
  /** 作った練習譜面を、保存・配布してよいか */
  output: { save: boolean; distribute: boolean };
}
export const LOCAL_FILE: Provenance = {
  obtained: 'local-file', note: '利用者が端末から読み込んだファイル', license: 'unknown', analysis: 'local', output: { save: true, distribute: false },
};

export interface Profile {
  /** 1拍あたりのノーツ数 */
  notesPerBeat: number;
  /** 1〜7鍵の同時押しの割合 */
  sizes: number[];
  /** 裏の16分だけで見た、同時押しの割合。rhythms に off があるときだけ */
  offSizes?: number[];
  /** 1拍の中のリズムの種類と割合。grid 等分のうち count か所で叩く。どこで叩くかは持たない。grid 0 は、どの刻みにも乗らない拍 */
  rhythms: { grid: number; count: number; share: number; /** count のうち、裏の16分（8分の間）で叩く数。分からなければ書かない */ off?: number; /** その拍の中でいちばん近い2打の間隔（1/48拍） */ near?: number }[];
  /** 拍の頭で叩く割合 */
  onBeat: number;
  /** 直前のまとまりと同じ鍵を含む割合・1つおきに同じ鍵を含む割合 */
  repeat: number;
  alternate: number;
  /** 配置の種類ごとの、ノーツの割合 */
  units: Partial<Record<NoteUnit, number>>;
  /** 軸の鍵を叩く間隔（拍）。軸がなければ 0 */
  axisBeats: number;
  /** 同じ鍵を続けて叩く最大の回数と、いちばん短い間隔（ms） */
  jackMax: number;
  jackMs: number;
  scratch: { perBeat: { count: number; share: number; /** 皿だけで見た拍の刻み */ grid?: number }[]; withKeys: number; minMs: number; /** 4枚以上来る小節の割合 */ busy?: number };
  /** 同じ鍵を16分以下で続けて叩く、最大の回数。どの難しさでも、これを超えない */
  closeMax?: number;
  /** 打鍵と皿を合わせた、いちばん細かい間隔（1/48拍）。これより細かい間隔は作らない */
  tight?: number;
  /** 押し方の種類の数の、打鍵の数に対する比。元の譜面は同じ押し方を何度も使う。どの形かは持たない */
  shapes?: number;
  cn: { rate: number; beats: { length: number; share: number }[]; maxHeld: number };
  micro: { rate: number; gapsMs: number[] };
  /** 左（1〜3鍵）の割合。RANDOM で変わるので、合わせるのは目安まで */
  left: number;
  /** 速さの変わり方。起きた順番や位置は持たない */
  tempo: { bpm: number; ratios: number[]; /** 上がり続ける・下がり続ける・どちらでもない */ trend: 'up' | 'down' | 'mixed'; stops: number };
  figures?: Figures;
  /** 速さが変わり続ける区間の、速度帯ごとの中身。遅い順（遅くなる区間では速い順）に並べ、bars の合計が区間の長さになる */
  bands?: SpeedBand[];
  /** 区間の前と後ろにある空白（拍）。0 は、休みなくつながっていること。書かなければ、速さの違う区間の前に1小節空ける */
  gaps?: { before: number; after: number };
}

export interface SpeedBand {
  /** この帯に入る速さの限り。区間の始まりの速さに対する比 */
  to: number;
  /** 帯の中の速さが1つに決まっていれば、その比。帯は起きた順に並ぶ */
  ratio?: number;
  /** 打鍵の刻み。書かなければ16分 */
  grid?: number;
  bars: number;
  /** 1拍あたりの、鍵盤の打鍵の回数と皿の枚数 */
  onsets: number;
  scratch: number;
  sizes: number[];
  /** 同じ鍵を16分以下で続けて叩く所があるか。なければ、合成でも決して出さない */
  jack: boolean;
}

/** 帯のうち、縦連の続く範囲（区間の頭からの小節）。帯がなければ null */
export function jackBars(bands: readonly SpeedBand[] | undefined): { from: number; to: number } | null {
  if (!bands) return null;
  let [bar, from, to] = [0, -1, 0];
  for (const b of bands) {
    if (b.jack) {
      if (from < 0) from = bar;
      to = bar + b.bars;
    }
    bar += b.bars;
  }
  return { from: Math.max(0, from), to };
}

/**
 * 割合では表せない、リズムの構造。どの鍵か・どこで叩くかは持たず、合成のたびに決め直す。
 */
export interface Figures {
  /** いくつかの鍵が、それぞれ同じ1小節のリズムを繰り返す */
  ostinato?: {
    /** 鍵ごとの、1小節に叩く回数。数が、そのまま繰り返す鍵の数になる */
    hits: number[];
    /** 鍵ごとの、1小節で16分の間隔になる回数。3連打は2回と数える */
    pairs: number[];
    /** 1つ目の鍵の、16分で続く最大の回数。ほかの鍵は1つ少ない */
    run: number;
    /** 区間の頭から、どれだけの割合で続くか */
    share: number;
    /** 4拍目だけ形の変わる小節の数 */
    exceptions: number;
  };
  /** 1つの鍵を続けて叩く、短い連打。step は間隔（拍） */
  bursts?: { hits: number; times: number; step: 0.25 | 0.5 };
  /**
   * 皿が、何小節かの周期で同じリズムを繰り返す。周期の中の小節ごとに、皿どうしの間隔（16分いくつ分か）を持つ。
   * 間隔の並べ方と始まりの位置は決め直す（16分で続く部分だけは、まとめて動かす）。share は、区間の頭からどれだけ続くか
   */
  scratchCycle?: { bars: number[][]; share: number };
  /** 2つの鍵のトリルが、平均 hits 打ごとに隣へ移っていく。移るまでの打数は、元と同じ並びにならないよう、必ず不ぞろいに決め直す。moves は移る先の数、step は間隔（拍）。apart は、使ってよい2つの鍵の離れ方。元の譜面とは違うものだけを書く */
  movingTrill?: { hits: number; moves: number; step: number; apart: number[] };
  /** 区間の終わりに1回だけ、隣の鍵へ流れる速い階段。step は間隔（拍）で、24分なら 1/6 */
  closingStairs?: { hits: number; step: number };
  /** 休みなく続く区間。いちばん薄い小節の密度の、平均に対する比の下限 */
  steady?: number;
  /** 階段の流れ。同時押しが混じっていても、隣の鍵へ同じ向きに4打以上続いていれば数える。打鍵のうちの割合 */
  climb?: number;
  /** 軸。厚い同時押しの中でも、同じ鍵が等間隔で8回以上続いていれば数える。区間の長さのうちの割合の、下限 */
  anchor?: number;
}

const trendOf = (bpms: readonly number[]): Profile['tempo']['trend'] => {
  const ups = bpms.slice(1).map((b, i) => b > bpms[i]);
  return ups.length < 3 ? 'mixed' : ups.every(Boolean) ? 'up' : ups.some(Boolean) ? 'mixed' : 'down';
};

const round = (v: number, unit: number): number => Number((Math.round(v / unit) * unit).toFixed(4));
/** 多い順に並べ、わずかなものは捨てる */
function shares<K>(values: readonly K[], keep = 0.03): [K, number][] {
  const counts = new Map<K, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  const kept = [...counts].filter(([, n]) => n / values.length >= keep).sort((a, b) => b[1] - a[1]);
  const total = kept.reduce((s, [, n]) => s + n, 0);
  return kept.map(([k, n]) => [k, round(n / total, 0.01)]);
}

const GRIDS = [1, 2, 3, 4, 6, 8, 12];
/** 拍を何等分した所に乗っているか。どれにも乗らなければ 0（ズレや細かい装飾で崩した拍） */
const gridOf = (positions: readonly number[]): number =>
  GRIDS.find((g) => positions.every((p) => Math.abs(p * g - Math.round(p * g)) < 0.012 * g)) ?? 0;
const CN_LENGTHS = [0.25, 0.5, 1, 2, 4];
const nearest = (list: readonly number[], v: number) => list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
const quantile = (sorted: readonly number[], q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
const KEPT_UNITS: readonly NoteUnit[] = ['jack', 'axis', 'stairs', 'slope', 'trill', 'gachi', 'chord', 'delay', 'randa', 'microJack', 'rensara'];

const nearOf = (positions: readonly number[]): number => Math.min(48, ...positions.slice(1).map((p, i) => Math.round((p - positions[i]) * 48)));

/** 皿の多い小節の割合 */
export const busyShare = (notes: readonly { t: number; l: number }[], fromBeat: number, toBeat: number): number => {
  const bars = Math.max(1, Math.round((toBeat - fromBeat) / 4));
  const counts = new Array<number>(bars).fill(0);
  for (const n of notes) if (n.l === 0 && n.t >= fromBeat - 1e-6 && n.t < toBeat - 1e-6) counts[Math.min(bars - 1, Math.floor((n.t - fromBeat) / 4 + 0.001))]++;
  return counts.filter((c) => c >= 4).length / bars;
};

/** 速さが動く区間で持つ、速さごとの中身。段が多すぎる区間では、まとめて別の形で持つ */
const MOST_SPANS = 16;
function spansOf(data: BmsChartData, fromBeat: number, beats: number, base: number, moves: readonly { beat: number; bpm: number }[]): SpeedBand[] | undefined {
  const cuts = [{ at: 0, bpm: base }];
  for (const m of moves) {
    const at = Math.round(m.beat - fromBeat);
    if (at >= beats) continue;
    if (cuts.at(-1)!.at === at) cuts.at(-1)!.bpm = m.bpm;
    else cuts.push({ at, bpm: m.bpm });
  }
  if (cuts.length < 2 || cuts.length > MOST_SPANS) return undefined;
  return cuts.map(({ at, bpm }, i) => {
    const long = (cuts[i + 1]?.at ?? beats) - at;
    const own = within(data.notes, fromBeat + at, fromBeat + at + long);
    const steps = stepsOf(own);
    const positions = Array.from({ length: long }, (_, b) => steps.map((s) => s.beat - fromBeat - at - b).filter((p) => p > -0.01 && p < 0.99).map((p) => Math.max(0, p)));
    const onsets = steps.length / long;
    const grids = positions.filter((p) => p.length > 1).map(gridOf).filter((g) => g >= onsets);
    const ratio = round(bpm / base, 0.01);
    return {
      to: ratio, ratio, bars: long / 4, onsets: round(onsets, 0.05), scratch: round(own.filter((n) => n.l === 0).length / long, 0.05),
      sizes: [1, 2, 3, 4, 5, 6, 7].map((k) => round(steps.filter((s) => popcount(s.mask) === k).length / Math.max(1, steps.length), 0.01)),
      jack: closeRunOf(own) > 1, grid: grids.length > 0 ? shares(grids, 0)[0][0] : Math.max(4, Math.ceil(onsets)),
    };
  });
}

export function profileOf(data: BmsChartData, fromBeat: number, toBeat: number, units = noteUnits(data.notes, speedPointsFromBpm(data.timeline))): Profile {
  const notes = within(data.notes, fromBeat, toBeat);
  const steps = stepsOf(notes);
  const beats = Math.max(1, Math.round(toBeat - fromBeat));
  const positions: number[][] = Array.from({ length: beats }, () => []);
  for (const s of steps) {
    const at = s.beat - fromBeat;
    // 拍の頭のわずかな誤差で、前の拍に入れない
    const beat = Math.min(beats - 1, Math.floor(at + 0.01));
    positions[beat]?.push(Math.max(0, at - beat));
  }
  const scratches = notes.filter((n) => n.l === 0);
  const perBeat = new Array<number>(beats).fill(0);
  for (const s of scratches) perBeat[Math.min(beats - 1, Math.floor(s.t - fromBeat + 0.01))]++;
  const scratchGaps = scratches.slice(1).map((s, i) => s.timeMs - scratches[i].timeMs);
  const axisGaps: number[] = [];
  let [jackMax, jackMs] = [1, 1000];
  for (let lane = 1; lane <= 7; lane++) {
    let run = 1;
    const own = notes.filter((n) => n.l === lane);
    own.slice(1).forEach((n, i) => {
      const gap = n.timeMs - own[i].timeMs;
      if (gap >= 140 && gap <= 420 && units.get(n.id)?.includes('axis')) axisGaps.push(round(n.t - own[i].t, 0.25));
      jackMs = Math.min(jackMs, gap);
      run = gap < 230 ? run + 1 : 1;
      jackMax = Math.max(jackMax, run);
    });
  }
  const held = notes.filter((n) => n.type === 1);
  const maxHeld = held.reduce((m, n) => Math.max(m, held.filter((h) => h.timeMs <= n.timeMs && h.endTimeMs! > n.timeMs).length), 0);
  const micro = steps.filter((s) => s.spreadMs > 0).map((s) => s.spreadMs).sort((a, b) => a - b);
  const segments = data.timeline.filter((s) => s.beat < toBeat);
  const base = segments.findLast((s) => !s.stop && s.beat <= fromBeat + 1e-6) ?? data.timeline[0];
  const inside = segments.filter((s) => s.beat > fromBeat + 1e-6);
  const moving = inside.filter((s, i) => !s.stop && Math.abs(s.bpm / ((inside.slice(0, i).findLast((x) => !x.stop) ?? base).bpm) - 1) > 0.01);
  const keys = steps.length || 1;
  const side = notes.filter((n) => n.l !== 0 && n.l !== 4);
  const bands = spansOf(data, fromBeat, beats, base.bpm, moving);
  const count = (u: NoteUnit) => notes.reduce((s, n) => s + (units.get(n.id)?.includes(u) ? 1 : 0), 0) / Math.max(1, notes.length);
  return {
    notesPerBeat: round(notes.length / beats, 0.05),
    sizes: [1, 2, 3, 4, 5, 6, 7].map((k) => round(steps.filter((s) => popcount(s.mask) === k).length / keys, 0.01)),
    rhythms: shares(positions.map((p) => (p.length === 0 ? '1:0:48' : `${gridOf(p)}:${p.length}:${nearOf(p)}`))).map(([k, share]) => {
      const [grid, count, near] = k.split(':').map(Number);
      return { grid, count, share, ...(count > 1 ? { near } : {}) };
    }),
    onBeat: round(positions.filter((p) => p.some((x) => x < 0.02)).length / Math.max(1, positions.filter((p) => p.length > 0).length), 0.05),
    repeat: round(steps.slice(1).filter((s, i) => s.mask & steps[i].mask).length / keys, 0.02),
    alternate: round(steps.slice(2).filter((s, i) => s.mask & steps[i].mask).length / keys, 0.02),
    units: Object.fromEntries(KEPT_UNITS.map((u) => [u, round(count(u), 0.02)] as const).filter(([, v]) => v > 0)),
    axisBeats: axisGaps.length === 0 ? 0 : shares(axisGaps, 0)[0][0],
    jackMax,
    jackMs: round(jackMs, 5),
    scratch: {
      perBeat: shares(perBeat.map((c, b) => `${c}:${c > 1 ? gridOf(scratches.map((s) => s.t - fromBeat - b).filter((p) => p > -0.01 && p < 0.99).map((p) => Math.max(0, p))) : 1}`)).map(([k, share]) => {
        const [c, grid] = k.split(':').map(Number);
        return { count: c, share, ...(c > 1 && grid > 0 ? { grid } : {}) };
      }),
      busy: round(busyShare(notes, fromBeat, toBeat), 0.01),
      withKeys: round(scratches.filter((s) => steps.some((k) => Math.abs(k.timeMs - s.timeMs) < 20)).length / Math.max(1, scratches.length), 0.05),
      minMs: round(Math.min(1000, ...scratchGaps), 5),
    },
    cn: {
      rate: round(held.length / Math.max(1, notes.length), 0.01),
      beats: held.length === 0 ? [] : shares(held.map((n) => nearest(CN_LENGTHS, n.end! - n.t))).map(([length, share]) => ({ length, share })),
      maxHeld,
    },
    micro: { rate: round(micro.length / keys, 0.02), gapsMs: micro.length === 0 ? [] : [0.1, 0.5, 0.9].map((q) => round(quantile(micro, q), 2)) },
    closeMax: closeRunOf(notes), tight: tightOf(notes), shapes: round(new Set(steps.map((s) => s.mask)).size / keys, 0.01),
    ...(bands ? { bands } : {}),
    left: round(side.filter((n) => n.l < 4).length / Math.max(1, side.length), 0.05),
    tempo: { bpm: round(base.bpm, 0.5), ratios: moving.map((s) => round(s.bpm / base.bpm, 0.05)).sort((a, b) => a - b).slice(0, 16), trend: trendOf([base, ...moving].map((s) => s.bpm)), stops: inside.filter((s) => s.stop).length },
  };
}

const BLOCK_BARS = 4;

export function makeBlueprint(data: BmsChartData, chart: Blueprint['chart'], provenance: Provenance, analysis: SongAnalysis = analyzeSong(data)): Blueprint {
  const units = noteUnits(data.notes, speedPointsFromBpm(data.timeline));
  const lastBeat = data.notes.at(-1)!.t;
  const bars = data.bars.filter((b) => b <= lastBeat);
  const blocks: Profile[] = [];
  for (let i = 0; i < bars.length; i += BLOCK_BARS) blocks.push(profileOf(data, bars[i], data.bars.find((b) => b >= (bars[i + BLOCK_BARS] ?? lastBeat + 1)) ?? lastBeat + 1, units));
  // 全体の平均との差がいちばん大きい負荷を、この曲の主役とする。物量は、ほかに目立つものがないときだけ
  const gains = new Map<Load, number>();
  for (const s of analysis.sections) for (const r of s.reasons) gains.set(r.load, (gains.get(r.load) ?? 0) + (r.here - r.usual) * (r.load === 'density' || r.load === 'chord' ? 0.4 : 1));
  const mainLoad = [...gains].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'density';
  const total = analysis.curve.at(-1)!.timeMs - analysis.curve[0].timeMs || 1;
  return {
    format: 'song-blueprint', version: 1, engine: SONG_ENGINE_VERSION, chart, provenance,
    overall: { seconds: Math.round(analysis.seconds), density: round(analysis.averageDensity, 0.1), peak: round(analysis.peaks.one, 1), shape: analysis.shape, mainLoad, scratchBars: round(busyShare(data.notes, 0, lastBeat + 1), 0.01) },
    blocks,
    hard: analysis.sections.map((s) => ({
      ...profileOf(data, s.fromBeat, s.toBeat, units),
      bars: Math.max(1, Math.round((s.toBeat - s.fromBeat) / 4)),
      position: round((s.fromMs - analysis.curve[0].timeMs) / total, 0.05),
      reasons: s.reasons.map((r) => r.load),
      score: round(s.score, 0.1),
      load: round(loadIn(data, s.fromBeat, s.toBeat), 0.1),
      flow: flowOf(data, s),
    })),
  };
}

/** 難所の中での、密度の推移。4拍ごとの平均に対する比 */
function flowOf(data: BmsChartData, { fromBeat, toBeat }: Pick<HardSection, 'fromBeat' | 'toBeat'>): number[] {
  const count = Math.max(1, Math.round((toBeat - fromBeat) / 4));
  const inside = within(data.notes, fromBeat, toBeat);
  return Array.from({ length: count }, (_, i) => round(within(inside, fromBeat + i * 4, fromBeat + (i + 1) * 4).length / Math.max(1, inside.length / count), 0.1));
}
