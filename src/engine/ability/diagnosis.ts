import { TARGET_LAMPS } from '../bms/bmsPlay';
import type { TargetLamp } from '../bms/bmsPlay';
import type { BmsRadarAxis } from '../bms/bmsRadar';
import type { Candidate, Profile } from './candidates';
import { RULERS } from './domains';
import type { Domain } from './domains';
import { reachOf } from './reach';
import { CONFIDENT } from './folders';
import { clearProbability, traitConfidence } from './model';
import { linkedLabel } from './tableScale';
import { ORIGINS } from './observations';
import type { Observation, Origin } from './observations';

export interface LampDiagnosis {
  lamp: TargetLamp;
  /** 半分の確率で取れる難しさ。記録が足りなければ null */
  label: string | null;
  /** 同じ地力を sl・st で表したもの。表がなければ null */
  linked: string | null;
  /** 誤差の範囲（95%）。段数 */
  marginSteps: number;
  evidence: number;
  /** 達成した譜面の分布から読んだ、届いている水準（上位2割の境目）。IIDX だけ */
  reached: string | null;
}

export interface Example {
  chart: Pick<Candidate, 'key' | 'title' | 'artist' | 'best' | 'features'>;
  lamp: TargetLamp;
  cleared: boolean;
  /** その傾向がふつうの濃さだったら、どれだけ取れるはずだったか */
  otherwise: number;
}

export interface TraitDiagnosis {
  axis: BmsRadarAxis;
  /** その傾向が目立つ譜面で、地力が何段変わるか。＋が得意 */
  steps: number;
  marginSteps: number;
  confidence: number;
  state: 'measured' | 'estimating';
  /** 根拠。傾向の濃い譜面での結果と、その傾向がふつうの濃さだった場合の予想 */
  attempts: number;
  cleared: number;
  expected: number;
  examples: Example[];
}

export interface Diagnosis {
  domain: Domain;
  /** 段数の単位。その人のいる帯で決まる */
  unit: string;
  lamps: LampDiagnosis[];
  /** sl・st の表があるか */
  hasLinked: boolean;
  traits: TraitDiagnosis[];
  /** 推定に使った結果の数を、出どころごとに数えたもの */
  origins: Record<Origin, number>;
  /** うち、いつの記録か分からないもの */
  undated: number;
}

/** 誤差がこの難易度より大きければ、数字を出さずに「推定中」とする */
export const MAX_SD = 0.6;
const RICH = 1;
const DAY = 86_400_000;
const EVIDENCE_DAYS = 180;

export function diagnose({ domain, ability, observations, candidates, now, scales }: Profile): Diagnosis {
  const ruler = RULERS[domain];
  const reach = domain === 'iidx' ? reachOf(observations, ability.settings) : {};
  // 段数の単位は、いちばん確かなランプの地力で決める
  const surest = TARGET_LAMPS.map((l) => ability.lamps[l]).reduce((a, b) => (b.evidence > a.evidence ? b : a));
  const at = surest.overall.value;
  const byKey = new Map(candidates.map((c) => [c.key, c]));
  // 同じ譜面での失敗を何度も数えないように、譜面とランプごとに最新の結果だけを見る
  const latest = new Map<string, Observation>();
  for (const o of observations) {
    if (o.origin === 'bp' || !o.traits || (o.playedAt !== null && now - o.playedAt > EVIDENCE_DAYS * DAY)) continue;
    const id = `${o.chart}|${o.lamp}`;
    if ((latest.get(id)?.playedAt ?? -1) < (o.playedAt ?? 0)) latest.set(id, o);
  }
  const recent = [...latest.values()];
  // 1つの軸だけを外して比べる。総合だけの予想と比べると、ほかの得意・不得意が混ざる
  const without = (o: Observation, axis: BmsRadarAxis) => clearProbability(ability, o.lamp, { ...o, traits: { ...o.traits!, [axis]: 0 } });

  return {
    domain,
    unit: ruler.unit(at),
    lamps: TARGET_LAMPS.map((lamp) => {
      const { overall, evidence } = ability.lamps[lamp];
      return {
        lamp,
        label: overall.sd <= MAX_SD ? ruler.label(overall.value) : null,
        linked: overall.sd <= MAX_SD ? linkedLabel(scales, overall.value) : null,
        marginSteps: ruler.steps(1.96 * overall.sd, overall.value),
        evidence,
        reached: reach[lamp] ? ruler.label(reach[lamp].edge) : null,
      };
    }),
    origins: Object.fromEntries(ORIGINS.map((k) => [k, observations.filter((o) => o.origin === k).length])) as Record<Origin, number>,
    undated: observations.filter((o) => o.playedAt === null).length,
    hasLinked: scales.some((s) => s.symbol === 'sl' || s.symbol === 'st'),
    traits: ruler.axes.map((axis) => {
      const { value, sd } = ability.common.traits[axis];
      const confidence = traitConfidence(ability, axis);
      const rich = recent.filter((o) => o.traits![axis] >= RICH);
      const results = rich.map((o) => ({ o, otherwise: without(o, axis) }));
      // 予想からいちばん外れた、得意・不得意の向きに合う譜面を代表にする
      const sign = value >= 0;
      const seen = new Set<string>();
      const examples = results
        .filter(({ o }) => o.cleared === sign && byKey.has(o.chart))
        .sort((a, b) => (sign ? a.otherwise - b.otherwise : b.otherwise - a.otherwise))
        .filter(({ o }) => !seen.has(o.chart) && seen.add(o.chart))
        .slice(0, 3)
        .map(({ o, otherwise }) => {
          const { key, title, artist, best, features } = byKey.get(o.chart)!;
          return { chart: { key, title, artist, best, features }, lamp: o.lamp, cleared: o.cleared, otherwise };
        });
      return {
        axis,
        steps: ruler.steps(value, at),
        marginSteps: ruler.steps(1.96 * sd, at),
        confidence,
        state: confidence >= CONFIDENT ? 'measured' : 'estimating',
        attempts: results.length,
        cleared: rich.filter((o) => o.cleared).length,
        expected: results.reduce((s, r) => s + r.otherwise, 0),
        examples,
      };
    }),
  };
}
