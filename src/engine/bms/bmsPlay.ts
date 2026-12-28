/**
 * BMS を実際に遊んだ記録。beatoraja と LR2 から取り込む。
 * 将来このアプリで BMS を再生できるようになったら、同じ形で足す。
 */

/** 弱い順。値は並べ替えと比較に使うので、保存した後で変えない */
export const BMS_LAMPS = ['NO PLAY', 'FAILED', 'ASSIST', 'EASY', 'CLEAR', 'HARD', 'EX-HARD', 'FULL COMBO'] as const;
export type BmsLamp = (typeof BMS_LAMPS)[number];
export const lampRank = (lamp: BmsLamp): number => BMS_LAMPS.indexOf(lamp);

/** 目標にできるランプ */
export const TARGET_LAMPS = ['EASY', 'CLEAR', 'HARD', 'EX-HARD', 'FULL COMBO'] as const;
export type TargetLamp = (typeof TARGET_LAMPS)[number];

export type BmsGauge = 'assist' | 'easy' | 'normal' | 'hard' | 'ex-hard' | 'hazard';

export const BMS_OPTIONS = [
  'regular', 'mirror', 'random', 'r-random', 's-random', 'spiral', 'h-random', 'all-scratch', 'random-ex', 's-random-ex',
] as const;
export type BmsOption = (typeof BMS_OPTIONS)[number];
export const BMS_OPTION_LABELS: Record<BmsOption, string> = {
  regular: '正規', mirror: '鏡', random: '乱', 'r-random': 'R乱', 's-random': 'S乱', spiral: '螺旋',
  'h-random': 'H乱', 'all-scratch': 'オール皿', 'random-ex': '乱EX', 's-random-ex': 'S乱EX',
};

export interface BmsPlay {
  /** 同じ記録を何度取り込んでも増えないよう、中身から決める */
  id: string;
  source: 'beatoraja' | 'lr2' | 'app';
  /**
   * play   … 1回のプレイ
   * update … 自己ベストを更新したプレイ。更新しなかったプレイは残っていない
   * best   … これまでの最高記録と回数の合計。1回のプレイではない
   */
  kind: 'play' | 'update' | 'best';
  /** 譜面の ID とバージョン。ファイルの中身のハッシュなので、譜面が直されると別の譜面になる */
  md5: string | null;
  sha256: string | null;
  /** 記録に残っていなければ null（LR2 には日時がない）。best では、最後に遊んだ日時 */
  playedAt: number | null;
  gauge: BmsGauge | null;
  lamp: BmsLamp;
  bp: number | null;
  exScore: number | null;
  notes: number | null;
  maxCombo: number | null;
  playCount: number | null;
  clearCount: number | null;
  option: BmsOption | null;
}

/** 手元の譜面、または取り込んだ曲データベースにある譜面 */
export interface BmsChartInfo {
  md5: string;
  sha256: string;
  title: string;
  artist: string;
  level: string;
}

/** 譜面を指す鍵。md5 と sha256 のどちらで記録されていても、同じ譜面にまとめる */
export function chartResolver(charts: Iterable<Pick<BmsChartInfo, 'md5' | 'sha256'>>): (hashes: Pick<BmsPlay, 'md5' | 'sha256'>) => string {
  const md5Of = new Map<string, string>();
  for (const c of charts) if (c.md5 && c.sha256) md5Of.set(c.sha256, c.md5);
  return ({ md5, sha256 }) => md5 ?? md5Of.get(sha256 ?? '') ?? sha256 ?? '';
}

export interface LampRecord {
  lamp: BmsLamp;
  /** 初めて達成した日時。分からなければ null */
  achievedAt: number | null;
}

export interface ChartHistory {
  key: string;
  plays: BmsPlay[];
  /** 過去の最高ランプ。永久に残る事実で、現在の実力の推定には使い回さない */
  best: LampRecord;
  bestBp: number | null;
  bestExScore: number | null;
  maxCombo: number | null;
  playCount: number;
  lastPlayedAt: number | null;
  lastOption: BmsOption | null;
}

const maxOf = (values: readonly (number | null)[]): number | null => {
  const known = values.filter((v) => v !== null);
  return known.length > 0 ? Math.max(...known) : null;
};

export function summarizePlays(plays: readonly BmsPlay[], keyOf: (play: BmsPlay) => string): Map<string, ChartHistory> {
  const groups = new Map<string, BmsPlay[]>();
  for (const p of plays) {
    const key = keyOf(p);
    if (key === '') continue;
    const group = groups.get(key);
    if (group) group.push(p);
    else groups.set(key, [p]);
  }
  return new Map([...groups].map(([key, group]) => [key, summarize(key, group)]));
}

function summarize(key: string, group: BmsPlay[]): ChartHistory {
  const top = Math.max(...group.map((p) => lampRank(p.lamp)));
  // best の日時は最後に遊んだ日なので、達成した日としては使わない
  const times = group.filter((p) => p.kind !== 'best' && lampRank(p.lamp) === top && p.playedAt !== null).map((p) => p.playedAt!);
  const dated = group.filter((p) => p.playedAt !== null).sort((a, b) => b.playedAt! - a.playedAt!);
  const bps = group.map((p) => p.bp).filter((v) => v !== null);
  return {
    key,
    plays: group,
    best: { lamp: BMS_LAMPS[top], achievedAt: times.length > 0 ? Math.min(...times) : null },
    bestBp: bps.length > 0 ? Math.min(...bps) : null,
    bestExScore: maxOf(group.map((p) => p.exScore)),
    maxCombo: maxOf(group.map((p) => p.maxCombo)),
    // 1回ごとの記録は途中から残り始めるので、合計の回数があれば大きい方を使う
    playCount: Math.max(group.filter((p) => p.kind === 'play').length, maxOf(group.map((p) => p.playCount)) ?? 0),
    lastPlayedAt: dated[0]?.playedAt ?? null,
    lastOption: dated.find((p) => p.option !== null)?.option ?? group.find((p) => p.option !== null)?.option ?? null,
  };
}
