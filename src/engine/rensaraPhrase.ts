import { atLevel, getLevelMeta, levelProgress } from './levels';
import type { LevelSpan } from './levels';
import { createRng } from './prng';
import type {
  DifficultyLevel,
  GeneratorConfig,
  ReliefLevel,
  RensaraStyle,
  ScratchRhythmMode,
} from './types';

/**
 * 連皿の並びを、4小節のまとまり（基本の形 → 反復 → 一部変化 → 締め）で作る。
 * 型によって、レベルとともに引き上げるものが違う。皿の向きは人によって違うので持たない。
 */

/** 続けて来る皿のひとかたまり。from から to まで、1拍を perBeat 等分した間隔で並ぶ（単位は拍） */
export interface ScratchRun {
  from: number;
  to: number;
  perBeat: number;
  /** この間の鍵盤の量。皿のない所を1とした割合 */
  keyShare: number;
}

interface StyleSpec {
  label: string;
  desc: string;
  /** 続く枚数の最大 */
  maxNotes: LevelSpan;
  /** 連皿が占める時間の割合 */
  occupancy: LevelSpan;
  /** 偶数枚で止まる割合 */
  even: LevelSpan;
  /** 皿の間隔のうち、1〜2枚ぶん抜けている割合（歯抜け） */
  skip: LevelSpan;
  /** 24分だけのかたまりの割合 */
  fast: LevelSpan;
  /** 途中で16分から24分へ変わるかたまりの割合 */
  shift: LevelSpan;
  /** 鍵盤の量にかける倍率（16分・24分） */
  keys: number;
  fastKeys: number;
  /** 皿のない所の鍵盤の密度（打/秒） */
  density: LevelSpan;
  bpm: LevelSpan;
}

const STYLES: Record<RensaraStyle, StyleSpec> = {
  stamina: {
    label: '体力型',
    desc: '規則的な16分が長く続く。レベルが上がるほど長くなる',
    maxNotes: [8, 60], occupancy: [0.05, 0.4], even: [0.15, 0.15], skip: [0.15, 0.15],
    fast: [0, 0], shift: [0, 0], keys: 0.95, fastKeys: 0.95, density: [7.8, 11.6], bpm: [128, 172],
  },
  tricky: {
    label: '技巧型',
    desc: '偶数枚で止まる・1枚抜ける・途中で速くなる',
    maxNotes: [5, 17], occupancy: [0.05, 0.2], even: [0.2, 0.45], skip: [0.2, 0.3],
    fast: [0, 0.12], shift: [0, 0.25], keys: 0.85, fastKeys: 0.85, density: [6.8, 11.6], bpm: [128, 160],
  },
  burst: {
    label: '高速バースト型',
    desc: '24分の短い連皿が続けて来る',
    maxNotes: [4, 17], occupancy: [0.05, 0.24], even: [0.2, 0.35], skip: [0.2, 0.2],
    fast: [0, 0.6], shift: [0, 0.35], keys: 1, fastKeys: 0.7, density: [6.8, 11.6], bpm: [128, 152],
  },
  combat: {
    label: '実戦型',
    desc: '短めの連皿と、しっかりした鍵盤を同時にさばく',
    maxNotes: [4, 13], occupancy: [0.05, 0.17], even: [0.1, 0.1], skip: [0.15, 0.15],
    fast: [0, 0], shift: [0, 0], keys: 1.2, fastKeys: 1.2, density: [7.3, 13.4], bpm: [128, 168],
  },
};

export const RENSARA_STYLES = Object.keys(STYLES) as RensaraStyle[];
export const rensaraStyleInfo = (style: RensaraStyle): { label: string; desc: string } => STYLES[style];

const DEFAULT_STYLES: RensaraStyle[] = ['stamina'];
export const usedStyles = (config: Pick<GeneratorConfig, 'rensaraStyles'>): RensaraStyle[] =>
  config.rensaraStyles?.length ? config.rensaraStyles : DEFAULT_STYLES;

/** 選んだ型に合う BPM と鍵盤の密度。複数の型は平均を取る */
export function rensaraPace(
  config: Pick<GeneratorConfig, 'rensaraStyles'>,
  level: DifficultyLevel
): { bpm: number; density: number } {
  const styles = usedStyles(config);
  const mean = (pick: (s: StyleSpec) => LevelSpan) =>
    styles.reduce((sum, s) => sum + atLevel(pick(STYLES[s]), level), 0) / styles.length;
  return { bpm: Math.round(mean((s) => s.bpm)), density: mean((s) => s.density) };
}

export const PHRASE_MEASURES = 4;

/**
 * レベルごとの、皿と皿の最小間隔（ms、等倍のとき）。続く枚数が多いほど広く取る。
 * short は3〜4枚、base は5〜8枚。それより長いかたまりは base に足す。
 */
const SHORT_GAPS = [100, 95, 90, 86, 82, 78, 74, 71, 69, 67, 65, 62, 60, 57, 54, 51];
const BASE_GAPS = [115, 112, 108, 100, 96, 92, 88, 84, 80, 76, 72, 68, 64, 63, 62, 60];
const MID_EXTRA: LevelSpan = [0, 7]; // 9〜16枚
const LONG_EXTRA: LevelSpan = [0, 11]; // 17枚以上

export const SCRATCH_MIN_GAP_RANGE = { min: 40, max: 200 } as const;

const DIVISIONS = [6, 4, 3, 2, 1]; // 24分・16分・12分・8分・4分
const FIXED_DIVISION: Record<Exclude<ScratchRhythmMode, 'musical-mix'>, number> = {
  '24': 6,
  '16': 4,
  '12': 3,
};
const FAST = 6;
const EPS_MS = 0.5;
const MIN_RUN = 3;

type GapConfig = Pick<GeneratorConfig, 'level' | 'scratchMinGapMs'>;

/** count 枚続くときに許す、最も短い間隔（ms）。自分で指定したときは枚数によらない */
export function scratchMinGapMs({ level, scratchMinGapMs: custom }: GapConfig, count = 5): number {
  if (custom !== undefined) return custom;
  if (count <= 4) return SHORT_GAPS[level - 1];
  const extra = count >= 17 ? LONG_EXTRA : count >= 9 ? MID_EXTRA : ([0, 0] as const);
  return BASE_GAPS[level - 1] + atLevel(extra, level);
}

/** その間隔で続けてよい最大の枚数。0 なら使えない */
function maxNotesAt(gapMs: number, config: GapConfig): number {
  const ok = (count: number) => gapMs >= scratchMinGapMs(config, count) - EPS_MS;
  if (ok(17)) return Infinity;
  if (ok(9)) return 16;
  if (ok(5)) return 8;
  return ok(4) ? 4 : 0;
}

/** 最小間隔を守れる分割のうち、perBeat 以下で最も細かいもの。どれも守れなければ4分 */
function playableDivision(perBeat: number, bpm: number, config: GapConfig, count = 5): number {
  return (
    DIVISIONS.find((d) => d <= perBeat && maxNotesAt(60000 / bpm / d, config) >= count) ??
    DIVISIONS[DIVISIONS.length - 1]
  );
}

type RhythmConfig = GapConfig & Pick<GeneratorConfig, 'scratchRhythm' | 'rensaraStyles'>;

/** 連皿で実際に使う最も細かい分割（4分音符 = 4 とした値）。設定より粗くなることがある */
export function rensaraDivision(config: RhythmConfig & Pick<GeneratorConfig, 'bpm'>): number {
  const { scratchRhythm, level } = config;
  if (scratchRhythm !== 'musical-mix') {
    return playableDivision(FIXED_DIVISION[scratchRhythm], config.bpm, config) * 4;
  }
  const usesFast = usedStyles(config).some((s) => fastChance(STYLES[s].fast, level) > 0);
  const fast = usesFast ? playableDivision(FAST, config.bpm, config, 4) : 0;
  return Math.max(fast, playableDivision(4, config.bpm, config)) * 4;
}

/** 24分は ☆11 上位あたりから現れるので、Lv.6 までは使わない */
const FAST_FROM_LEVEL = 6;
const fastChance = ([, to]: LevelSpan, level: DifficultyLevel): number =>
  to * Math.max(0, (level - FAST_FROM_LEVEL) / (16 - FAST_FROM_LEVEL));

/**
 * 連皿が続く間の鍵盤の割合。実譜面では、難しい譜面ほど連皿中の鍵盤が減らない。
 */
const KEY_SHARE: LevelSpan = [0.35, 0.85];
const RELIEF_KEYS: Record<ReliefLevel, number> = { standard: 1, hard: 1.2, none: 1.4 };
/** 技巧型の濃いまとまりだけ、皿のない所より鍵盤が濃くなるレベルと割合 */
const FULL_KEYS_FROM_LEVEL = 15;
const FULL_KEYS_SHARE = 1.15;

/** まとまりごとの濃さ */
type PhraseRole = 'light' | 'medium' | 'dense' | 'rest';
/**
 * 体力型の皿の枚数を、同じ帯の実譜面の上限（docs/radar-limits.md）に収める倍率。
 * ☆12 F〜B の譜面は、皿の多さが ☆11 の上位とほとんど変わらないため、占有率の直線より少なくする。
 */
const STAMINA_EASE: Partial<Record<DifficultyLevel, number>> = { 9: 0.92, 10: 0.8, 11: 0.65, 12: 0.92, 15: 0.94, 16: 0.86 };

const ROLE_AMOUNT: Record<PhraseRole, number> = { light: 0.6, medium: 0.95, dense: 1.55, rest: 0 };

function roleOf(phrase: number, isMix: boolean, rng: () => number): PhraseRole {
  // 混合譜面では、ほかの傾向の小節が休みの役目をする
  if (isMix) return phrase % 2 === 0 ? 'medium' : 'dense';
  const place = phrase % 4;
  if (place === 0) return phrase === 0 || rng() < 0.6 ? 'medium' : 'light';
  if (place === 1) return 'dense';
  if (place === 2) return 'rest';
  return rng() < 0.5 ? 'dense' : 'medium';
}

/** 休みを除いて数えた、まとまりの番号。型はこの順に切り替える */
const styleTurn = (phrase: number, isMix: boolean): number =>
  isMix ? phrase : phrase - Math.floor((phrase + 1) / 4);

interface PhraseContext {
  config: RhythmConfig;
  bpm: number;
  spec: StyleSpec;
  base: number;
  fast: number;
  /** 1小節に使う長さ（拍） */
  budget: number;
  keys: number;
  fastKeys: number;
}

/** 歯抜けは皿の間隔に対する割合なので、かたまり（およそ5枚）ごとの確率に直す */
const SKIP_BOOST = 4;
/** 変化できない短いかたまりの分を補う */
const SHIFT_BOOST = 2.6;
/** 1小節に使う長さ（拍）がこれより短いまとまりは、1小節おきに置く */
const SPARSE_BUDGET = 0.8;
/** 休みのまとまりの後半から皿を戻し始めるレベル */
const RETURN_FROM_LEVEL = 10;

/** 小節の最後。次の小節の頭とつながらないように空ける */
const LAST_BEAT = 3.5;

/** 短いかたまりが多く、ときどき長くなるように枚数を選ぶ（中央がおよそ5枚） */
function drawCount(max: number, rng: () => number): number {
  if (max <= MIN_RUN) return MIN_RUN;
  const bend = Math.max(1, Math.log2((max - MIN_RUN) / 2.2));
  return MIN_RUN + Math.round((max - MIN_RUN) * rng() ** bend);
}

/** 1小節ぶんのかたまり。keep があれば、その続きから作る */
function drawMeasure(ctx: PhraseContext, rng: () => number, keep: ScratchRun[] = []): ScratchRun[] {
  const { config, bpm, spec, base, fast } = ctx;
  const { level } = config;
  const runs = [...keep];
  const lastTo = keep.at(-1)?.to;
  let budget = ctx.budget - keep.reduce((sum, r) => sum + r.to - r.from, 0);
  // 休みが多い小節は、頭だけでなく3拍目からも始める
  let at = lastTo !== undefined ? Math.floor(lastTo + 0.5) + 1 : ctx.budget < 1.5 && rng() < 0.4 ? 2 : 0;
  let skips = false;
  while (at <= LAST_BEAT - 0.5 && (runs.length === 0 || skips || budget > 0.3)) {
    const useFast = fast > base && rng() < fastChance(spec.fast, level);
    const perBeat = useFast ? fast : base;
    const most = Math.min(
      Math.round(atLevel(spec.maxNotes, level)),
      maxNotesAt(60000 / bpm / perBeat, config),
      Math.floor((LAST_BEAT - at) * perBeat + 1e-6) + 1,
      useFast ? 10 : Infinity
    );
    if (most < MIN_RUN) break;
    // 使える長さが多いときは、短いかたまりを並べるより長くする
    const wanted = Math.round(budget * perBeat * 0.7) + 1;
    let count = Math.min(most, Math.max(drawCount(most, rng), rng() < 0.4 ? wanted : 0));
    count = Math.max(MIN_RUN, count);
    if ((count % 2 === 0) !== rng() < atLevel(spec.even, level) * 1.35) {
      count = count + 1 <= most ? count + 1 : count - 1 >= MIN_RUN ? count - 1 : count;
    }
    const to = at + (count - 1) / perBeat;
    const turn = Math.floor(to);
    const shifts = !useFast && fast > base && turn > at && rng() < fastChance(spec.shift, level) * SHIFT_BOOST;
    if (shifts) {
      // 拍の頭から速くする
      const fastMost = Math.min(maxNotesAt(60000 / bpm / fast, config), 7);
      const length = Math.min(fastMost, Math.floor((LAST_BEAT - turn) * fast + 1e-6) + 1);
      const fastCount = Math.min(length, 4 + Math.floor(rng() * 3));
      runs.push({ from: at, to: turn - 1 / base, perBeat: base, keyShare: ctx.keys });
      runs.push({ from: turn, to: turn + (fastCount - 1) / fast, perBeat: fast, keyShare: ctx.fastKeys });
    } else {
      runs.push({ from: at, to, perBeat, keyShare: useFast ? ctx.fastKeys : ctx.keys });
    }
    const end = runs[runs.length - 1].to;
    budget -= end - at;
    // 続けて抜くのは、使える長さが残っている間だけ
    skips = (!skips || budget > 0) && rng() < Math.min(0.9, atLevel(spec.skip, level) * SKIP_BOOST);
    const lastPerBeat = runs[runs.length - 1].perBeat;
    at = skips ? end + (rng() < 0.75 ? 2 : 3) / lastPerBeat : Math.ceil(end + 0.5 - 1e-6);
  }
  return runs;
}

const shapeOf = (runs: readonly ScratchRun[]): string => runs.flatMap(runBeats).map((b) => b.toFixed(3)).join();

/**
 * まとまりの中の1小節ぶんの連皿。Seed とまとまりの番号だけで決まるので、
 * 無限モードで途中から作っても続きが合う。
 */
export function buildRensaraMeasure(
  config: RhythmConfig & Pick<GeneratorConfig, 'seed' | 'reliefLevel' | 'scratchEase'>,
  bpm: number,
  /** 何番目のまとまりか（0始まり） */
  phrase: number,
  /** まとまりの中の何小節目か（0〜3） */
  place: number,
  /** ほかの傾向と交互に出す譜面か */
  isMix: boolean
): ScratchRun[] {
  const rng = createRng((config.seed ^ Math.imul(phrase + 1, 0x9e3779b1)) >>> 0);
  const { level, scratchRhythm, reliefLevel } = config;
  const role = roleOf(phrase, isMix, rng);
  const styles = usedStyles(config);
  const style = styles[styleTurn(phrase, isMix) % styles.length];
  const spec = STYLES[style];

  const mixed = scratchRhythm === 'musical-mix';
  const base = playableDivision(mixed ? 4 : FIXED_DIVISION[scratchRhythm], bpm, config);
  // 分割を自分で選んだときは、ほかの分割を混ぜない
  const fast = mixed ? playableDivision(FAST, bpm, config, 4) : base;

  const relief = RELIEF_KEYS[reliefLevel] / RELIEF_KEYS[getLevelMeta(level).relief];
  const fullKeys = style === 'tricky' && level >= FULL_KEYS_FROM_LEVEL && role === 'dense';
  const share = atLevel(KEY_SHARE, level) * relief;
  const keys = fullKeys ? FULL_KEYS_SHARE * relief : share * spec.keys;
  const run = (from: number, to: number): ScratchRun => ({ from, to, perBeat: base, keyShare: keys });

  if (role === 'rest') {
    // 高いレベルは後半から少しずつ戻す
    if (level < RETURN_FROM_LEVEL || place < 2 || style === 'combat') return [];
    return place === 2 ? [run(0, 1)] : [run(0, 1), run(2, 3)];
  }

  const ease = (style === 'stamina' ? (STAMINA_EASE[level] ?? 1) : 1) * (config.scratchEase ?? 1);
  const ctx: PhraseContext = {
    config, bpm, spec, base, fast, keys,
    fastKeys: fullKeys ? keys : share * spec.fastKeys,
    budget: Math.min(LAST_BEAT, atLevel(spec.occupancy, level) * ease * 4 * ROLE_AMOUNT[role]),
  };

  // 体力型の高いレベルは、濃いまとまりで小節をまたいで続ける
  const longest = 8 + (atLevel(spec.maxNotes, level) - 8) * levelProgress(level) ** 0.8;
  if (style === 'stamina' && role === 'dense' && base === 4 && rng() < 0.6 * ease) {
    const bars = Math.min(3, Math.floor((longest - 1) / 16));
    if (bars >= 2 && maxNotesAt(60000 / bpm / base, config) === Infinity) {
      return place < bars ? [run(0, 3.75)] : place === 2 ? [run(0, 1), run(2, 3)] : [run(0, 1)];
    }
  }

  const sparse = ctx.budget < SPARSE_BUDGET;
  if (sparse && place % 2 === 1) return [];
  const first = drawMeasure(ctx, rng);
  if (place <= 1) return first;
  if (place === 2) {
    const keep = first.length > 1 && first[0].perBeat === base ? first.slice(0, 1) : [];
    for (let i = 0; i < 8; i++) {
      const changed = drawMeasure({ ...ctx, budget: Math.min(LAST_BEAT, ctx.budget * 1.15) }, rng, i < 4 ? keep : []);
      if (shapeOf(changed) !== shapeOf(first)) return changed;
    }
    return first[0].from === 0 && first.at(-1)!.to <= 1 ? [run(2, 3)] : [run(0, 1)];
  }
  // 締め: 最後は拍の上で終わり、4拍目を空ける
  const most = Math.min(Math.round(atLevel(spec.maxNotes, level)), maxNotesAt(60000 / bpm / base, config));
  const beats = Math.max(1, Math.min(3, Math.round(ctx.budget * 0.7), Math.floor((most - 1) / base)));
  return [run(0, beats)];
}

/** かたまりに含まれる皿の位置（小節頭からの拍） */
export function runBeats({ from, to, perBeat }: ScratchRun): number[] {
  const count = Math.floor((to - from) * perBeat + 1e-6) + 1;
  return Array.from({ length: count }, (_, i) => from + i / perBeat);
}
