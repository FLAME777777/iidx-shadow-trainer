import type { CnLength, CnStyle, DifficultyLevel, GeneratorConfig } from './types';

/**
 * CN の BMS 範囲。Lv.1〜16 が LN難易度表の ◆10〜◆25（Luminous の ln も同じ段）にあたる。
 * IIDX の範囲の続きで、◆9 までは IIDX の Lv.16 以下に入る。
 * 値は LN 専門の実譜面 49 譜面の集計に合わせたもの（docs/cn-bms.md）。
 */
export const FIRST_LN_TABLE_LEVEL = 10;

/** CN だけの譜面で、BMS 範囲を選んでいるか。ほかの系統では選んであっても働かない */
export const isBmsCn = (config: Pick<GeneratorConfig, 'mode' | 'cnRange'>): boolean =>
  config.mode === 'cn' && config.cnRange === 'bms';

export const bmsCnBandLabel = (level: DifficultyLevel): string => `LN ◆${level + FIRST_LN_TABLE_LEVEL - 1}`;

/** ◆10・15・20・25 での値。間は直線でつなぐ */
const ANCHORS = {
  /** 目標の密度（CN を含む鍵盤、打/秒）。押さえている鍵盤には置けないので、実際は約7%薄くなる */
  density: [9.2, 10.2, 14.2, 20.4],
  /** 打鍵のうち CN で始めるものの割合 */
  share: [0.31, 0.41, 0.49, 0.57],
  /** 同時に押さえている本数の平均 */
  held: [1.35, 1.5, 1.7, 1.8],
  /** 16分の裏に置く量の割合。低い段は拍と8分に集めて、同時押しの多い形にする */
  offbeat: [0.4, 0.4, 0.55, 0.75],
  /** 押さえている間に叩く、ふつうのノーツの量 */
  holdTaps: [0.4, 0.4, 0.35, 0.3],
  /** 何も押さえていないときの、ふつうのノーツの量 */
  freeTaps: [1.1, 1, 0.95, 0.85],
  /** CN の番の量 */
  cnWeight: [1.25, 1.25, 1.3, 1.3],
} as const;

const at = (values: readonly number[], level: DifficultyLevel): number => {
  const i = Math.min(2, Math.floor((level - 1) / 5));
  return values[i] + ((values[i + 1] - values[i]) * (level - 1 - i * 5)) / 5;
};

export const bmsCnDensity = (level: DifficultyLevel): number => at(ANCHORS.density, level);
export const bmsCnBpm = (level: DifficultyLevel): number => Math.round(140 + (level - 1) * 2);

/** 同時に押さえる本数の上限。設定が3本（この範囲の既定）なら、実譜面にならって4〜5本まで使う */
export const bmsCnMaxHolds = (level: DifficultyLevel, setting: 1 | 2 | 3): number =>
  setting < 3 ? setting : level <= 8 ? 4 : 5;

export interface BmsCnLoad {
  share: number;
  /** CN の長さの平均（ms） */
  lengthMs: number;
  /** 小節の密度の倍率 */
  wave: number;
  offbeat: number;
  holdTaps: number;
  freeTaps: number;
  cnWeight: number;
  /** CN の番・ふつうのノーツの番を、この刻み数（16分）ごとに選び直す */
  runSteps: number;
}

/** 8小節ごとの山と谷。実譜面の4秒間の最大は、平均の1.6〜1.8倍ある */
const WAVE = [0.4, 0.65, 1.05, 1.15, 0.45, 0.8, 1.7, 1.8];

const LENGTH_SCALE: Record<CnLength, { length: number; share: number }> = {
  long: { length: 1.7, share: 0.75 },
  short: { length: 0.6, share: 1.1 },
};

/** 1回の打鍵を、CN だけ・ふつうのノーツだけにそろえる割合。残りは混ざる */
export const BMS_CN_UNIFORM = 0.92;

export function bmsCnLoadAt(
  level: DifficultyLevel,
  style: CnStyle,
  measureIdx: number,
  length?: CnLength
): BmsCnLoad {
  const share = at(ANCHORS.share, level);
  const lengthMs = (1000 * at(ANCHORS.held, level)) / (bmsCnDensity(level) * share);
  const swap = style === 'complex-swap' || (style === 'mixed' && Math.floor(measureIdx / 2) % 2 === 1);
  // 入れ替えは短い CN を多く、拘束は長い CN を少なめに置く
  const shape = swap ? { length: 0.75, share: 1.12 } : { length: 1.2, share: 0.95 };
  const scale = length ? LENGTH_SCALE[length] : { length: 1, share: 1 };
  return {
    share: Math.min(0.9, share * shape.share * scale.share),
    lengthMs: lengthMs * shape.length * scale.length,
    wave: WAVE[measureIdx % WAVE.length],
    offbeat: at(ANCHORS.offbeat, level),
    holdTaps: at(ANCHORS.holdTaps, level),
    freeTaps: at(ANCHORS.freeTaps, level),
    cnWeight: at(ANCHORS.cnWeight, level),
    runSteps: 8,
  };
}
