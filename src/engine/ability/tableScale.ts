import type { DifficultyTable } from '../bms/difficultyTable';

/**
 * ものさし（☆・★）との対応が決まっていない表を、両方の表に載っている譜面から結び付ける。
 * 対応表を書き写さず、利用者の端末にある表だけから決めるので、表が更新されても合い続ける。
 */
export interface TableScale {
  symbol: string;
  /** 段が 0 のときの、ものさしの値 */
  base: number;
  /** 1段上がるごとの増え方 */
  step: number;
  /** 表にある数字の段の範囲 */
  range: readonly [number, number];
  /** 根拠にした譜面の数 */
  overlap: number;
}

/** Satellite と Stella。並び順は易しい方から */
export const LINKED_SYMBOLS: readonly string[] = ['sl', 'st'];

/** 1段につき、これだけの譜面がないと使わない */
const MIN_PER_LEVEL = 3;
const MIN_LEVELS = 4;

const median = (values: number[]): number => {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

export const plainLevel = (level: string): number | null => (/^\d+$/.test(level) ? Number(level) : null);

/** known は、ハッシュから難易度を引く。段ごとの中央値に、譜面数で重みを付けた直線を当てはめる */
export function fitTableScale(table: DifficultyTable, known: (hash: string) => number | null): TableScale | null {
  const levels = new Map<number, number[]>();
  for (const e of table.entries) {
    const n = plainLevel(e.level);
    if (n === null) continue;
    if (!levels.has(n)) levels.set(n, []);
    const d = (e.md5 ? known(e.md5) : null) ?? (e.sha256 ? known(e.sha256) : null);
    if (d !== null) levels.get(n)!.push(d);
  }
  const points = [...levels].filter(([, ds]) => ds.length >= MIN_PER_LEVEL).map(([n, ds]) => ({ n, d: median(ds), w: ds.length }));
  if (points.length < MIN_LEVELS) return null;
  const total = points.reduce((s, p) => s + p.w, 0);
  const n0 = points.reduce((s, p) => s + p.n * p.w, 0) / total;
  const d0 = points.reduce((s, p) => s + p.d * p.w, 0) / total;
  const step = points.reduce((s, p) => s + p.w * (p.n - n0) * (p.d - d0), 0) / points.reduce((s, p) => s + p.w * (p.n - n0) ** 2, 0);
  if (!(step > 0)) return null;
  const all = [...levels.keys()];
  return { symbol: table.symbol, base: d0 - step * n0, step, range: [Math.min(...all), Math.max(...all)], overlap: total };
}

export const scaleValue = (scale: TableScale, level: string): number | null => {
  const n = plainLevel(level);
  return n === null ? null : scale.base + scale.step * n;
};

/** ものさしの値を sl・st の段で表す。両方で表せるときは、範囲に収まる易しい方の表を使う。表がなければ null */
export function linkedLabel(scales: readonly TableScale[], difficulty: number): string | null {
  const ordered = LINKED_SYMBOLS.flatMap((s) => scales.filter((x) => x.symbol === s));
  const fits = ordered.map((s) => ({ s, n: (difficulty - s.base) / s.step })).filter(({ s, n }) => n >= s.range[0] - 0.5);
  const inside = fits.find(({ s, n }) => n <= s.range[1] + 0.5);
  return inside ? `${inside.s.symbol}${Math.max(inside.s.range[0], Math.min(inside.s.range[1], inside.n)).toFixed(1)}` : null;
}
