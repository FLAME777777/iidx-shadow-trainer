import { TARGET_LAMPS } from '../bms/bmsPlay';
import type { TargetLamp } from '../bms/bmsPlay';
import { BMS_RADAR_AXES } from '../bms/bmsRadar';
import type { BmsRadarAxis, BmsRadarValues } from '../bms/bmsRadar';
import type { ChartFeatures } from './difficulty';
import { recentWeightAt, weightAt } from './observations';
import type { Observation } from './observations';
import { isAbandoned, reachOf } from './reach';
import { DEFAULT_ABILITY_SETTINGS } from './settings';
import type { AbilitySettings } from './settings';

/** 推定値と、その不確かさ（標準偏差） */
export interface Estimate {
  value: number;
  sd: number;
}

export interface LampAbility {
  /** 半分の確率で達成できる難易度 */
  overall: Estimate;
  /** 傾向が目立つ譜面（濃さ +1）で、達成できる難易度がどれだけ変わるか。＋が得意 */
  traits: Record<BmsRadarAxis, Estimate>;
  slope: number;
  /** 効き目を足し合わせた記録の数 */
  evidence: number;
}

export interface Ability {
  /** 全ランプをまとめた推定 */
  common: LampAbility;
  lamps: Record<TargetLamp, LampAbility>;
  /** 譜面ごとの相性（difficulty の単位） */
  chartOffsets: Map<string, number>;
  settings: AbilitySettings;
}

/** EASY を基準にした、ほかのランプの難しさの見込み。人によって大きく違うので、記録があればそちらに従う */
const LAMP_PRIOR: Record<TargetLamp, number> = { EASY: 0, CLEAR: -0.3, HARD: -0.5, 'EX-HARD': -1.1, 'FULL COMBO': -2.2 };

const AXES = BMS_RADAR_AXES;
const NO_TRAITS = new Array<number>(AXES.length).fill(0);
const vector = (traits: BmsRadarValues | null): number[] => (traits ? AXES.map((a) => traits[a]) : NO_TRAITS);
const sigmoid = (x: number): number => 1 / (1 + Math.exp(-x));

/** 難易度が不確かな譜面ほど、確率を五分に近づける */
const soften = (slope: number, sd: number): number => 1 / Math.sqrt(1 + (Math.PI / 8) * (slope * sd) ** 2);

/** 対称な正定値行列を解く（掃き出し法）。inverse には逆行列が入る */
function invert(matrix: readonly number[][]): number[][] {
  const n = matrix.length;
  const a = matrix.map((row, i) => [...row, ...row.map((_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    const pivot = a[c][c];
    for (let j = 0; j < 2 * n; j++) a[c][j] /= pivot;
    for (let r = 0; r < n; r++) {
      const f = a[r][c];
      if (r === c || f === 0) continue;
      for (let j = 0; j < 2 * n; j++) a[r][j] -= f * a[c][j];
    }
  }
  return a.map((row) => row.slice(n));
}

interface Row {
  x: number[];
  y: number;
  weight: number;
}

/** 事前の見込みつきのロジスティック回帰。凸なので、解は1つに決まる */
function fitLogistic(rows: readonly Row[], mean: readonly number[], sd: readonly number[]): { w: number[]; covariance: number[][] } {
  const n = mean.length;
  let w = [...mean];
  const loss = (v: readonly number[]): number => {
    let total = 0;
    for (const { x, y, weight } of rows) {
      let eta = 0;
      for (let i = 0; i < n; i++) eta += v[i] * x[i];
      total += weight * (Math.max(eta, 0) - y * eta + Math.log1p(Math.exp(-Math.abs(eta))));
    }
    for (let i = 0; i < n; i++) total += ((v[i] - mean[i]) / sd[i]) ** 2 / 2;
    return total;
  };
  let covariance: number[][] = [];
  let current = loss(w);
  for (let step = 0; step < 50; step++) {
    const gradient = w.map((v, i) => (v - mean[i]) / sd[i] ** 2);
    const hessian = w.map((_, i) => w.map((__, j) => (i === j ? 1 / sd[i] ** 2 : 0)));
    for (const { x, y, weight } of rows) {
      let eta = 0;
      for (let i = 0; i < n; i++) eta += w[i] * x[i];
      const p = sigmoid(eta);
      const h = weight * p * (1 - p);
      const g = weight * (p - y);
      for (let i = 0; i < n; i++) {
        if (x[i] === 0) continue;
        gradient[i] += g * x[i];
        for (let j = 0; j <= i; j++) hessian[i][j] += h * x[i] * x[j];
      }
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) hessian[j][i] = hessian[i][j];
    covariance = invert(hessian);
    const move = covariance.map((row) => row.reduce((s, v, i) => s + v * gradient[i], 0));
    let size = 1;
    let next = w;
    let nextLoss = Infinity;
    // 行きすぎたら歩幅を半分にする
    while (size > 1e-4) {
      next = w.map((v, i) => v - size * move[i]);
      nextLoss = loss(next);
      if (nextLoss <= current) break;
      size /= 2;
    }
    if (nextLoss > current) break;
    const done = current - nextLoss < 1e-7 * Math.max(1, current);
    w = next;
    current = nextLoss;
    if (done) break;
  }
  return { w, covariance };
}

/** 難易度の数字を 0 の近くに置くための基準。計算を安定させるだけで、結果は変わらない */
const CENTER = 12;

export interface FitOptions {
  now: number;
  settings?: AbilitySettings;
  /** false なら傾向を使わず、総合の地力だけで推定する（比較用） */
  useTraits?: boolean;
}

/**
 * 総合の地力と、傾向ごとのずれを推定する。
 *   達成の見込み = σ(傾き × (地力 + Σ 傾向のずれ × 譜面の傾向の濃さ − 譜面の難易度))
 * まず全ランプ共通で推定し、それを見込みにして、ランプごとに推定し直す。
 */
export function fitAbility(observations: readonly Observation[], { now, settings = DEFAULT_ABILITY_SETTINGS, useTraits = true }: FitOptions): Ability {
  const { slope, slopeSd } = settings;
  const reach = reachOf(observations, settings);
  const weights = observations.map((o) => (settings.dropAbandoned && isAbandoned(o, reach) ? 0 : weightAt(o, now, settings)));
  const design = (o: Observation): number[] => {
    const k = soften(slope, o.difficultySd);
    return [k, (CENTER - o.difficulty) * k, ...(useTraits ? vector(o.traits).map((z) => z * k) : NO_TRAITS)];
  };
  const x = observations.map(design);

  // 全ランプ共通。後ろにランプごとの切片を足す
  const lampCount = TARGET_LAMPS.length;
  const lampOf = observations.map((o) => TARGET_LAMPS.indexOf(o.lamp));
  const pooled = fitLogistic(
    observations.map((o, i) => ({
      x: [...x[i], ...TARGET_LAMPS.map((_, k) => (k === lampOf[i] ? x[i][0] : 0))],
      y: Number(o.cleared),
      weight: weights[i],
    })),
    [slope * (settings.overallMean - CENTER), slope, ...NO_TRAITS, ...TARGET_LAMPS.map((l) => slope * LAMP_PRIOR[l])],
    [slope * settings.overallSd, slopeSd, ...AXES.map(() => slope * settings.traitSd), ...TARGET_LAMPS.map(() => slope * settings.lampSd)]
  );
  const shared = 2 + AXES.length;
  const evidenceOf = (k: number | null): number => weights.reduce((s, v, i) => s + (k === null || lampOf[i] === k ? v : 0), 0);

  const lamps = {} as Record<TargetLamp, LampAbility>;
  for (let k = 0; k < lampCount; k++) {
    const lamp = TARGET_LAMPS[k];
    const rows = observations.flatMap((o, i) => (lampOf[i] === k ? [{ x: x[i], y: Number(o.cleared), weight: weights[i] }] : []));
    const mean = pooled.w.slice(0, shared);
    mean[0] += pooled.w[shared + k];
    const fit = fitLogistic(rows, mean, [slope * settings.lampSd, 0.2 * slope, ...AXES.map(() => slope * settings.lampTraitSd)]);
    lamps[lamp] = describe(fit.w, fit.covariance, evidenceOf(k));
  }
  // 共通の推定は EASY の位置で表す
  const easy = [...pooled.w.slice(0, shared)];
  easy[0] += pooled.w[shared];
  const common = describe(easy, pooled.covariance, evidenceOf(null));

  // 水準の合わせ直し。まず全ランプ共通のずれを、次にランプごとのずれを求める
  const recent = observations.map((o) => recentWeightAt(o, now, settings));
  const shiftFor = (indexes: readonly number[], sd: number): number =>
    !settings.recenter ? 0 : solveOffset(
      indexes.map((i) => {
        const a = lamps[observations[i].lamp];
        return { base: logit(a, observations[i], useTraits), k: a.slope * soften(a.slope, observations[i].difficultySd), y: Number(observations[i].cleared), weight: recent[i] };
      }),
      sd
    );
  const everything = observations.map((_, i) => i);
  const shift = shiftFor(everything, settings.overallSd);
  common.overall.value += shift;
  for (const lamp of TARGET_LAMPS) lamps[lamp].overall.value += shift;
  for (let k = 0; k < lampCount; k++) {
    lamps[TARGET_LAMPS[k]].overall.value += shiftFor(everything.filter((i) => lampOf[i] === k), settings.lampSd);
  }

  // 達成した譜面の分布から読んだ水準と合わせる。最近の記録が多ければほとんど動かず、途切れているほど分布に寄る
  const moves: number[] = [];
  for (let k = 0; k < lampCount; k++) {
    const lamp = TARGET_LAMPS[k];
    const read = reach[lamp]?.ability ?? null;
    if (read === null || !Number.isFinite(settings.reachSd)) continue;
    const a = lamps[lamp];
    let info = 0;
    observations.forEach((o, i) => {
      if (lampOf[i] !== k || recent[i] === 0) return;
      const p = sigmoid(logit(a, o, useTraits));
      info += recent[i] * a.slope ** 2 * p * (1 - p);
    });
    const trust = 1 / settings.reachSd ** 2;
    const move = ((read - a.overall.value) * trust) / (info + trust);
    a.overall.value += move;
    moves.push(move);
  }
  if (moves.length > 0) common.overall.value += moves.reduce((s, v) => s + v, 0) / moves.length;

  const ability: Ability = { common, lamps, chartOffsets: new Map(), settings };
  const byChart = new Map<string, number[]>();
  observations.forEach((o, i) => void (byChart.get(o.chart)?.push(i) ?? byChart.set(o.chart, [i])));
  for (const [chart, indexes] of byChart) {
    // 同じプレイから作った各ランプの結果は互いに似るので、合わせて1回ぶんに抑える
    const share = 1 / new Set(indexes.map((i) => observations[i].lamp)).size;
    const rows = indexes.map((i) => {
      const o = observations[i];
      const a = lamps[o.lamp];
      return { base: logit(a, o, useTraits), k: a.slope * soften(a.slope, o.difficultySd), y: Number(o.cleared), weight: weights[i] * share };
    });
    ability.chartOffsets.set(chart, solveOffset(rows, settings.chartSd));
  }
  return ability;
}

interface OffsetRow {
  base: number;
  k: number;
  y: number;
  weight: number;
}

/** 実績に合うように、地力を1つの数だけずらす。sd が小さいほど、少ない記録では動かない */
function solveOffset(rows: readonly OffsetRow[], sd: number): number {
  let u = 0;
  for (let step = 0; step < 40; step++) {
    let g = u / sd ** 2;
    let h = 1 / sd ** 2;
    for (const r of rows) {
      const p = sigmoid(r.base + r.k * u);
      g += r.weight * r.k * (p - r.y);
      h += r.weight * r.k ** 2 * p * (1 - p);
    }
    const move = Math.max(-0.5, Math.min(0.5, g / h));
    u -= move;
    if (Math.abs(move) < 1e-5) break;
  }
  return u;
}

function describe(w: readonly number[], covariance: readonly number[][], evidence: number): LampAbility {
  // 記録が妙な形をしていても、傾きが 0 や負にならないようにする
  const slope = Math.max(0.3, w[1]);
  const estimate = (i: number, ratio: number): Estimate => ({
    value: ratio,
    // 比の誤差。傾きの誤差も含める
    sd: Math.sqrt(Math.max(0, covariance[i][i] - 2 * ratio * covariance[i][1] + ratio ** 2 * covariance[1][1])) / slope,
  });
  const overall = estimate(0, w[0] / slope);
  return {
    overall: { value: overall.value + CENTER, sd: overall.sd },
    traits: Object.fromEntries(AXES.map((a, i) => [a, estimate(i + 2, w[i + 2] / slope)])) as Record<BmsRadarAxis, Estimate>,
    slope,
    evidence,
  };
}

type Target = Pick<ChartFeatures, 'difficulty' | 'difficultySd' | 'traits'>;

function logit(a: LampAbility, chart: Target, useTraits: boolean, offset = 0): number {
  let ability = a.overall.value + offset;
  if (useTraits && chart.traits) for (const axis of AXES) ability += a.traits[axis].value * chart.traits[axis];
  return a.slope * soften(a.slope, chart.difficultySd) * (ability - chart.difficulty);
}

export interface PredictOptions {
  /** false なら傾向を使わない。逆リコメンドで「総合の地力だけなら」を求める */
  useTraits?: boolean;
  /** 譜面ごとの相性を足すときの、譜面の鍵 */
  chart?: string;
}

/**
 * 必ずこのランプより難しい、と言える相手。NORMAL は EASY より、EX-HARD は HARD より減りやすいだけの同じ型のゲージ。
 * HARD と EASY・NORMAL は型が違い、どちらが易しいかは人と譜面によるので、入れない。
 */
const EASIER: Partial<Record<TargetLamp, TargetLamp>> = { CLEAR: 'EASY', 'EX-HARD': 'HARD', 'FULL COMBO': 'EX-HARD' };

/** 今遊んだら、そのランプ以上を取れる見込み */
export function clearProbability(ability: Ability, lamp: TargetLamp, features: Target, options: PredictOptions = {}): number {
  const { useTraits = true, chart } = options;
  const offset = chart === undefined ? 0 : (ability.chartOffsets.get(chart) ?? 0);
  const p = sigmoid(logit(ability.lamps[lamp], features, useTraits, offset));
  const easier = EASIER[lamp];
  // 記録の少ない帯では、ランプごとの推定が入れ替わることがある
  return easier ? Math.min(p, clearProbability(ability, easier, features, options)) : p;
}

/** 傾向ごとの、見込みへの効き方（difficulty の単位）。推薦の理由に使う */
export function traitContributions(ability: Ability, lamp: TargetLamp, traits: BmsRadarValues): Record<BmsRadarAxis, number> {
  const a = ability.lamps[lamp];
  return Object.fromEntries(AXES.map((axis) => [axis, a.traits[axis].value * traits[axis]])) as Record<BmsRadarAxis, number>;
}

/** 傾向の推定の確かさ。0 は記録なし、1 に近いほど確か */
export function traitConfidence({ common, settings }: Ability, axis: BmsRadarAxis): number {
  const ratio = (common.traits[axis].sd * common.slope) / (settings.slope * settings.traitSd);
  return Math.min(1, Math.max(0, 1 - ratio ** 2));
}
