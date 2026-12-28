import { TARGET_LAMPS } from '../bms/bmsPlay';
import type { BmsOption, TargetLamp } from '../bms/bmsPlay';
import { BMS_RADAR_AXES } from '../bms/bmsRadar';
import type { BmsRadarAxis } from '../bms/bmsRadar';
import { createRng } from '../prng';
import { openLamps } from './candidates';
import type { Candidate, Profile } from './candidates';
import { RULERS } from './domains';
import type { Domain } from './domains';
import { clearProbability, traitConfidence, traitContributions } from './model';
import { reachOf } from './reach';

const DAY = 86_400_000;

/** 更新できそうと言える見込みの範囲。85% を超えるものは「下埋め・回収」に回す */
export const TARGET_RANGE = { min: 0.45, max: 0.85 } as const;
const CORE_MIN = 0.6;

export type RecommendSlot = 'core' | 'challenge' | 'strength' | 'weakness' | 'unmeasured';
export const SLOT_LABELS: Record<RecommendSlot, string> = {
  core: '本命', challenge: '挑戦', strength: '得意', weakness: '苦手克服', unmeasured: '未測定の探索',
};
/** 50選の内訳。決めた理由は docs/recommend.md */
export const SLOT_COUNTS: Record<RecommendSlot, number> = { core: 20, challenge: 10, strength: 8, weakness: 7, unmeasured: 5 };
/** 簡単な譜面のフルコンボばかりにならないようにする */
const FULL_COMBO_LIMIT = 10;
/** 同じ曲の別の譜面が並びすぎないようにする */
const SAME_TITLE_LIMIT = 2;

/** 傾向が目立つと言える濃さと、効いていると言える大きさ（難易度の単位） */
const NOTABLE_TRAIT = 0.7;
const NOTABLE_EFFECT = 0.15;
/** これより確かさが低い傾向は「推定中」 */
export const CONFIDENT = 0.5;

export interface TraitReason {
  axis: BmsRadarAxis;
  /** 見込みへの効き方。難易度の単位で、＋なら取りやすくなる */
  effect: number;
}

export interface FolderItem {
  chart: Candidate;
  lamp: TargetLamp;
  chance: number;
  /** なぜここに入ったか */
  why: string;
  traits: TraitReason[];
  slot?: RecommendSlot;
}

export interface FolderOptions {
  /** 手元にない譜面も出す */
  includeMissing?: boolean;
  /** IIDX で、これより低い公式レベルを出さない。省くと、届いている水準から決める */
  minLevel?: number;
}

/** 自動のときの下限。届いている水準の、2つ下のレベル。易しい譜面のフルコンボばかりを勧めないため */
const LEVELS_BELOW = 2;
export function autoMinLevel({ ability, observations }: Pick<Profile, 'ability' | 'observations'>): number {
  const { CLEAR, HARD, 'EX-HARD': exHard } = reachOf(observations, ability.settings);
  const edge = Math.max(1, ...[CLEAR, HARD, exHard].flatMap((r) => (r ? [r.edge] : [])));
  return Math.max(1, Math.min(12, Math.floor(edge)) - LEVELS_BELOW);
}

function pool(profile: Profile, { includeMissing = false, minLevel }: FolderOptions): Candidate[] {
  const owned = includeMissing ? profile.candidates : profile.candidates.filter((c) => c.owned);
  if (profile.domain !== 'iidx') return owned;
  const min = minLevel ?? autoMinLevel(profile);
  return owned.filter((c) => c.features.difficulty >= min);
}

/** 効き方の大きい順 */
function reasons(profile: Profile, chart: Candidate, lamp: TargetLamp): TraitReason[] {
  if (!chart.features.traits) return [];
  const effects = traitContributions(profile.ability, lamp, chart.features.traits);
  return BMS_RADAR_AXES.map((axis) => ({ axis, effect: effects[axis] }))
    .filter((r) => Math.abs(r.effect) >= NOTABLE_EFFECT)
    .sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect));
}

/** 譜面と日付から決まる 0〜1 の数。同じ日なら同じ並び、日が変わると入れ替わる */
function daily(profile: Profile, key: string): number {
  let h = 2166136261;
  for (const c of `${Math.floor(profile.now / DAY)}|${key}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return createRng(h >>> 0)();
}

const signed = (v: number): string => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}`;

/** 「皿が多く、得意（+0.8段）」のように、譜面の特徴と本人の得意・不得意をつなげて書く */
export function describeTrait({ axis, effect }: TraitReason, chart: Candidate, domain: Domain): string {
  const rich = (chart.features.traits?.[axis] ?? 0) > 0;
  const steps = signed(RULERS[domain].steps(effect, chart.features.difficulty));
  const label = RULERS[domain].axisLabels[axis];
  if (rich) return `${label}が濃く、${effect > 0 ? '得意' : '苦手'}（${steps}段）`;
  return effect > 0 ? `苦手な${label}が薄い（${steps}段）` : `得意な${label}が薄い（${steps}段）`;
}

function item(profile: Profile, chart: Candidate, lamp: TargetLamp, why: string, slot?: RecommendSlot): FolderItem {
  return { chart, lamp, chance: chart.chance[lamp], why, traits: reasons(profile, chart, lamp).slice(0, 2), slot };
}

const percent = (p: number): string => `${Math.round(p * 100)}%`;

/** 次に狙うランプ。更新できそうな範囲にあるもののうち、いちばん上 */
export function nextTarget(chart: Candidate): TargetLamp | null {
  const inRange = openLamps(chart).filter((l) => chart.chance[l] >= TARGET_RANGE.min && chart.chance[l] <= TARGET_RANGE.max);
  return inRange.at(-1) ?? null;
}

const baseTitle = (title: string): string => title.replace(/\s*[[(（【<〈-].*$/, '').trim().toLowerCase() || title;

/** 上から順に取る。同じ譜面は入れず、同じ曲とフルコンボ狙いは数を抑える */
class Picker {
  private readonly used = new Set<string>();
  private readonly titles = new Map<string, number>();
  private fullCombos = 0;
  readonly items: FolderItem[] = [];

  take(sorted: readonly FolderItem[], count: number): void {
    let left = count;
    for (const it of sorted) {
      if (left <= 0) return;
      const title = baseTitle(it.chart.title);
      const same = this.titles.get(title) ?? 0;
      if (this.used.has(it.chart.key) || same >= SAME_TITLE_LIMIT) continue;
      if (it.lamp === 'FULL COMBO' && this.fullCombos >= FULL_COMBO_LIMIT) continue;
      this.used.add(it.chart.key);
      this.titles.set(title, same + 1);
      if (it.lamp === 'FULL COMBO') this.fullCombos++;
      this.items.push(it);
      left--;
    }
  }
}

/** ① リコメンド50選 */
export function recommendFifty(profile: Profile, options: FolderOptions = {}): FolderItem[] {
  const { ability } = profile;
  const found = pool(profile, options).flatMap((chart) => {
    const lamp = nextTarget(chart);
    return lamp ? [{ chart, lamp }] : [];
  });
  // 見込みの順に並べると、候補が多いときに同じ見込みの譜面ばかりになる。範囲の中から日替わりで選ぶ
  const shuffled = (items: FolderItem[]): FolderItem[] =>
    items.map((it) => ({ it, order: daily(profile, it.chart.key) })).sort((a, b) => a.order - b.order).map((x) => x.it);
  const total = (it: FolderItem) => Object.values(it.chart.features.traits ? traitContributions(ability, it.lamp, it.chart.features.traits) : {}).reduce((s, v) => s + v, 0);
  const notable = (it: FolderItem, sign: 1 | -1): TraitReason | undefined =>
    reasons(profile, it.chart, it.lamp).find((r) =>
      Math.sign(r.effect) === sign && it.chart.features.traits![r.axis] >= NOTABLE_TRAIT && traitConfidence(ability, r.axis) >= CONFIDENT);
  const unmeasuredAxis = (it: FolderItem) => BMS_RADAR_AXES.find((axis) =>
    (it.chart.features.traits?.[axis] ?? 0) >= 1 && traitConfidence(ability, axis) < CONFIDENT);
  const make = (slot: RecommendSlot, why: (it: FolderItem) => string | null): FolderItem[] =>
    found.flatMap(({ chart, lamp }) => {
      const it = item(profile, chart, lamp, '', slot);
      const text = why(it);
      return text === null ? [] : [{ ...it, why: text }];
    });

  const picker = new Picker();
  // 条件の狭い枠から先に埋める
  picker.take(shuffled(make('unmeasured', (it) => {
    const axis = unmeasuredAxis(it);
    return axis ? `${RULERS[profile.domain].axisLabels[axis]}の記録がまだ少ない。得意か苦手かを測れる` : null;
  })), SLOT_COUNTS.unmeasured);
  picker.take(make('weakness', (it) => (notable(it, -1) ? '苦手な傾向だが、届く難しさ' : null)).sort((a, b) => total(a) - total(b)), SLOT_COUNTS.weakness);
  picker.take(make('strength', (it) => (notable(it, 1) ? '得意な傾向が活きる' : null)).sort((a, b) => total(b) - total(a)), SLOT_COUNTS.strength);
  const challenge = make('challenge', (it) => (it.chance < CORE_MIN ? '少し背伸び。更新できれば大きい' : null))
    .sort((a, b) => b.chart.features.difficulty - a.chart.features.difficulty);
  picker.take(challenge, SLOT_COUNTS.challenge);
  const core = shuffled(make('core', (it) => (it.chance >= CORE_MIN ? '今の地力で更新できそう' : null)));
  picker.take(core, SLOT_COUNTS.core);
  // 枠が埋まらなければ、本命と挑戦で 50 まで足す
  picker.take(core, 50 - picker.items.length);
  picker.take(challenge, 50 - picker.items.length);
  const order = Object.keys(SLOT_COUNTS);
  return picker.items.sort((a, b) => order.indexOf(a.slot!) - order.indexOf(b.slot!));
}

const RECOVER_AFTER_DAYS = 90;

/** ② 下埋め・回収。今なら高い見込みで取れるのに、古いランプのまま残っている譜面 */
export function recoverFolder(profile: Profile, options: FolderOptions & { count?: number } = {}): FolderItem[] {
  const { now } = profile;
  const age = (c: Candidate) => (now - (c.lastPlayedAt ?? c.bestAt ?? 0)) / DAY;
  const items = pool(profile, options).flatMap((chart) => {
    if (chart.playCount === 0 || age(chart) < RECOVER_AFTER_DAYS) return [];
    const lamp = openLamps(chart).filter((l) => chart.chance[l] > TARGET_RANGE.max).at(-1);
    if (!lamp) return [];
    const since = chart.lastPlayedAt === null ? '日付のない古い記録' : `${Math.round(age(chart))}日遊んでいない`;
    return [item(profile, chart, lamp, `${chart.best} のまま、${since}。今の見込みは ${percent(chart.chance[lamp])}`)];
  });
  // 上がる幅の大きいものから。同じなら、難しいものから
  const gain = (it: FolderItem) => TARGET_LAMPS.indexOf(it.lamp) - TARGET_LAMPS.indexOf(it.chart.best as TargetLamp);
  items.sort((a, b) => gain(b) - gain(a) || b.chart.features.difficulty - a.chart.features.difficulty);
  const picker = new Picker();
  picker.take(items, options.count ?? 50);
  return picker.items;
}

export type SurpriseKind = 'weapon' | 'over' | 'slip';
export const SURPRISE_LABELS: Record<SurpriseKind, string> = { weapon: '武器の譜面', over: '上振れ', slip: '予想外の失敗' };

export interface SurpriseItem extends FolderItem {
  kind: SurpriseKind;
  /** 傾向を使わないときの見込み */
  overallChance: number;
  option: BmsOption | null;
  bp: number | null;
}

/** 達成していて、この見込みより低ければ想定外 */
const UNEXPECTED = 0.35;
const EXPECTED_WITH_TRAITS = 0.5;
const OVER = 0.25;
/** 失敗していて、この見込みより高ければ想定外 */
const SLIP = 0.8;
const SLIP_DAYS = 90;

/**
 * ③ 逆リコメンド。実績と予測の差が大きい譜面。
 * その譜面の結果から求めた相性は使わず、ほかの譜面から見た見込みと比べる。
 */
export function surpriseFolder(profile: Profile): Record<SurpriseKind, SurpriseItem[]> {
  const out: Record<SurpriseKind, SurpriseItem[]> = { weapon: [], over: [], slip: [] };
  const failures = new Map<string, TargetLamp>();
  for (const o of profile.observations) {
    if (o.cleared || o.origin === 'bp' || o.playedAt === null || profile.now - o.playedAt > SLIP_DAYS * DAY) continue;
    const before = failures.get(o.chart);
    if (!before || TARGET_LAMPS.indexOf(o.lamp) < TARGET_LAMPS.indexOf(before)) failures.set(o.chart, o.lamp);
  }
  for (const chart of profile.candidates) {
    if (chart.playCount === 0 && chart.best === 'NO PLAY') continue;
    const add = (kind: SurpriseKind, lamp: TargetLamp, why: (withTraits: number, overall: number) => string | null) => {
      const chance = clearProbability(profile.ability, lamp, chart.features);
      const overallChance = clearProbability(profile.overallOnly, lamp, chart.features, { useTraits: false });
      const text = why(chance, overallChance);
      if (text === null) return;
      out[kind].push({ ...item(profile, chart, lamp, text), chance, overallChance, kind, option: chart.lastOption, bp: chart.bestBp });
    };
    const lamp = TARGET_LAMPS.find((l) => l === chart.best);
    if (lamp) {
      add('weapon', lamp, (p, overall) => (overall <= UNEXPECTED && p >= EXPECTED_WITH_TRAITS ? `総合の地力だけなら ${percent(overall)}。得意な傾向で説明がつく` : null));
      add('over', lamp, (p) => (p <= OVER ? `傾向を含めても ${percent(p)}。相性・配置・調子のどれかが良かった` : null));
    }
    const failed = failures.get(chart.key);
    if (failed && openLamps(chart).includes(failed)) {
      add('slip', failed, (p) => (p >= SLIP ? `見込み ${percent(p)} で取れていない。まだ測れていない弱点の手がかり` : null));
    }
  }
  const gap = (a: SurpriseItem) => (a.kind === 'weapon' ? a.chance - a.overallChance : a.kind === 'over' ? 1 - a.chance : a.chance);
  for (const kind of Object.keys(out) as SurpriseKind[]) out[kind] = out[kind].sort((a, b) => gap(b) - gap(a)).slice(0, 30);
  return out;
}

export interface TraitFolderOptions extends FolderOptions {
  seed: number;
  count?: number;
  /** 2週間以内に遊んだ譜面を外す */
  skipRecent?: boolean;
  /** 遊んだことのない譜面を先に選ぶ */
  preferUnplayed?: boolean;
}

const RECENT_DAYS = 14;

/** ④ 傾向別ランダム。届く難しさに絞ってから、くじ引きする */
export function traitFolder(profile: Profile, axis: BmsRadarAxis, options: TraitFolderOptions): FolderItem[] {
  const { seed, count = 20, skipRecent = true, preferUnplayed = false } = options;
  const rng = createRng(seed);
  const items = pool(profile, options).flatMap((chart) => {
    const depth = chart.features.traits?.[axis] ?? 0;
    if (depth < 1 || (skipRecent && chart.lastPlayedAt !== null && profile.now - chart.lastPlayedAt < RECENT_DAYS * DAY)) return [];
    const lamp = nextTarget(chart);
    return lamp ? [{ order: rng(), it: item(profile, chart, lamp, `${RULERS[profile.domain].axisLabels[axis]}が、同じ難しさの譜面より濃い（${signed(depth)}）`) }] : [];
  });
  items.sort((a, b) => (preferUnplayed ? Number(a.it.chart.playCount > 0) - Number(b.it.chart.playCount > 0) : 0) || a.order - b.order);
  const picker = new Picker();
  picker.take(items.map((x) => x.it), count);
  return picker.items;
}
