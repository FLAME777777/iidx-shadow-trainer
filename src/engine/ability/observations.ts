import type { BmsGauge, BmsPlay, TargetLamp } from '../bms/bmsPlay';
import { TARGET_LAMPS, lampRank } from '../bms/bmsPlay';
import type { BmsRadarValues } from '../bms/bmsRadar';
import { traitsForOption } from './difficulty';
import type { ChartFeatures } from './difficulty';
import type { AbilitySettings } from './settings';

/**
 * その結果が、記録のどこから来たか。
 * - measured … そのまま記録にあるもの（取ったランプと、ゲージの分かる失敗）
 * - implied … 補ったもの。上のランプを取ったので、下のランプも取れるとみなした
 * - guessed … 推定した失敗。ゲージが分からず、同じころに狙っていたランプから判断した
 * - bp … 推定した失敗。狙ったかは分からないが、BP が多すぎて取れない
 */
export type Origin = 'measured' | 'implied' | 'guessed' | 'bp';
export const ORIGINS: readonly Origin[] = ['measured', 'implied', 'guessed', 'bp'];

/** 1つの譜面の1つのランプに、挑んだ結果 */
export interface Observation {
  chart: string;
  lamp: TargetLamp;
  cleared: boolean;
  playedAt: number | null;
  /** 古さなどを反映する前の強さ */
  strength: number;
  origin: Origin;
  difficulty: number;
  difficultySd: number;
  traits: BmsRadarValues | null;
}

/** held … このプレイより前から持っていたランプ。分かっていれば、このとき取ったとは数えない */
export type DatedPlay = BmsPlay & { held?: BmsPlay['lamp'] };

export interface PlayedChart {
  key: string;
  features: ChartFeatures;
  plays: readonly DatedPlay[];
  /** 記録にノーツ数がないときに使う */
  noteCount?: number;
}

const DAY = 86_400_000;
const GAUGE_TARGET: Record<BmsGauge, TargetLamp | null> = {
  assist: null, easy: 'EASY', normal: 'CLEAR', hard: 'HARD', 'ex-hard': 'EX-HARD', hazard: 'FULL COMBO',
};

/** 狙いを推し量る区切り。難易度は★で約2段、時期は約3か月 */
const BIN_DIFFICULTY = 0.6;
const BIN_DAYS = 91;
const MIN_NEIGHBOURS = 8;

/**
 * そのランプを狙って遊んでいたか。
 * ゲージが記録に残っていないと、HARD が付いていない理由が「失敗した」のか「狙っていない」のか分からない。
 * 同じ難しさ・同じ時期の記録でそのランプが一定の割合で出ていれば、狙っていたとみなす。
 */
function attemptFinder(charts: readonly PlayedChart[], share: number): (lamp: TargetLamp, difficulty: number, playedAt: number | null) => boolean {
  type Bin = { total: number; lamps: Map<string, number> };
  const bins = new Map<string, Bin>();
  const cell = (d: number, at: number | null): [number, number | null] =>
    [Math.floor(d / BIN_DIFFICULTY), at === null ? null : Math.floor(at / DAY / BIN_DAYS)];
  for (const { features, plays } of charts) {
    for (const p of plays) {
      const id = cell(features.difficulty, p.playedAt).join();
      const bin = bins.get(id) ?? { total: 0, lamps: new Map() };
      bin.total++;
      bin.lamps.set(p.lamp, (bin.lamps.get(p.lamp) ?? 0) + 1);
      bins.set(id, bin);
    }
  }
  return (lamp, difficulty, playedAt) => {
    const [d, t] = cell(difficulty, playedAt);
    let total = 0;
    let hits = 0;
    for (const dd of [-1, 0, 1]) {
      for (const dt of t === null ? [0] : [-1, 0, 1]) {
        const bin = bins.get([d + dd, t === null ? null : t + dt].join());
        total += bin?.total ?? 0;
        hits += bin?.lamps.get(lamp) ?? 0;
      }
    }
    return total >= MIN_NEIGHBOURS && hits / total >= share;
  };
}

/** 達成したプレイの BP 率（BP ÷ ノーツ数）の上限の目安。本人の記録が足りないときに使う */
const BP_LIMITS: Record<TargetLamp, number> = { EASY: 0.08, CLEAR: 0.07, HARD: 0.045, 'EX-HARD': 0.02, 'FULL COMBO': 0 };
const MIN_BP_SAMPLES = 20;

const bpRate = (p: BmsPlay, chart: PlayedChart): number | null => {
  const notes = p.notes ?? chart.noteCount;
  return p.bp !== null && notes ? p.bp / notes : null;
};

/** これより BP 率が高いと、そのランプはまず取れないという線。本人の達成プレイの 95% 点 */
function bpLimits(charts: readonly PlayedChart[]): Record<TargetLamp, number> {
  const limits = { ...BP_LIMITS };
  for (const lamp of TARGET_LAMPS) {
    if (lamp === 'FULL COMBO') continue;
    const rates = charts
      .flatMap((c) => c.plays.filter((p) => p.lamp === lamp && p.kind !== 'best').map((p) => bpRate(p, c)))
      .filter((r) => r !== null)
      .sort((a, b) => a - b);
    if (rates.length >= MIN_BP_SAMPLES) limits[lamp] = rates[Math.floor(rates.length * 0.95)];
  }
  return limits;
}

/** 記録を、ランプごとの成功・失敗に直す。挑んだと言えないランプは、失敗にせず入れない（欠測） */
export function toObservations(charts: readonly PlayedChart[], settings: AbilitySettings): Observation[] {
  const attempted = attemptFinder(charts, settings.attemptShare);
  const limits = bpLimits(charts);
  const out: Observation[] = [];
  for (const chart of charts) {
    const { key, features, plays } = chart;
    const dated = plays.filter((p) => p.kind !== 'best');
    // 最高記録は、1回ごとの記録に同じ以上のランプがあれば使わない（二重に数えない）
    const top = Math.max(-1, ...dated.map((p) => lampRank(p.lamp)));
    const seen = new Set<string>();
    const used = plays
      .filter((p) => (p.kind === 'best' ? lampRank(p.lamp) > top || dated.length === 0 : true))
      // 同じプレイが2つのファイルに載っているときは、詳しい方だけを使う
      .sort((a, b) => Number(b.kind === 'play') - Number(a.kind === 'play'))
      .filter((p) => {
        const id = `${p.playedAt}`;
        if (p.kind === 'best' || !seen.has(id)) {
          seen.add(id);
          return true;
        }
        return false;
      });
    for (const play of used) {
      const rank = lampRank(play.lamp);
      const playedAt = play.kind === 'best' ? null : play.playedAt;
      const goal = play.gauge && GAUGE_TARGET[play.gauge];
      for (const lamp of TARGET_LAMPS) {
        const target = lampRank(lamp);
        const cleared = rank >= target;
        if (cleared && play.held !== undefined && lampRank(play.held) >= target) continue;
        const tried = lamp === goal || (!cleared && (play.gauge === null || lamp === 'FULL COMBO') && attempted(lamp, features.difficulty, playedAt));
        const rate = bpRate(play, chart);
        const inferred = !cleared && !tried && settings.bpWeight > 0 && rate !== null && rate > limits[lamp];
        if (!cleared && !tried && !inferred) continue;
        // 狙ったと言い切れない失敗は弱める。BP が多すぎるものは、狙っていても取れなかったと言える
        const guess = tried && lamp !== goal ? Math.max(settings.guessedWeight, rate !== null && rate > limits[lamp] ? settings.bpWeight : 0) : 1;
        out.push({
          chart: key,
          lamp,
          cleared,
          playedAt,
          strength: inferred ? settings.bpWeight : cleared && rank > target ? settings.impliedWeight : guess,
          origin: inferred ? 'bp' : cleared ? (rank > target ? 'implied' : 'measured') : lamp === goal ? 'measured' : 'guessed',
          difficulty: features.difficulty,
          difficultySd: features.difficultySd,
          traits: features.traits && traitsForOption(features.traits, play.option),
        });
      }
    }
  }
  return thin(out);
}

/** 同じ譜面・同じランプの成功は、いちばん新しい1つだけを使う。得意な1曲を遊び続けても、推定が片寄らない */
function thin(observations: Observation[]): Observation[] {
  const latest = new Map<string, Observation>();
  for (const o of observations) {
    if (!o.cleared) continue;
    const id = `${o.chart}|${o.lamp}`;
    const before = latest.get(id);
    if (!before || (o.playedAt ?? 0) > (before.playedAt ?? 0)) latest.set(id, o);
  }
  return observations.filter((o) => !o.cleared || latest.get(`${o.chart}|${o.lamp}`) === o);
}

/** 水準の合わせ直しに使う重み。成功と失敗を区別しない */
export function recentWeightAt(o: Observation, now: number, settings: AbilitySettings): number {
  if (o.playedAt === null) return 0;
  return o.strength * 0.5 ** (Math.max(0, now - o.playedAt) / DAY / settings.recentHalfLifeDays);
}

export function weightAt(o: Observation, now: number, settings: AbilitySettings): number {
  if (o.playedAt === null) return o.strength * settings.undatedWeight;
  const days = Math.max(0, now - o.playedAt) / DAY;
  return o.strength * 0.5 ** (days / (o.cleared ? settings.successHalfLifeDays : settings.failureHalfLifeDays));
}
