import { STORAGE_NAMESPACE } from '../identity';
import { BMS_LAMPS, BMS_OPTIONS, TARGET_LAMPS, lampRank } from '../bms/bmsPlay';
import type { BmsLamp, BmsOption } from '../bms/bmsPlay';
import { BMS_RADAR_AXES } from '../bms/bmsRadar';
import type { BmsRadarAxis } from '../bms/bmsRadar';
import type { Candidate, Profile } from '../ability/candidates';
import type { FolderItem } from '../ability/folders';
import { levelSteps } from '../ability/difficulty';
import { cleanName, isPlayerId } from './profile';
import type { PlayerProfile } from './profile';

const FORMAT = `${STORAGE_NAMESPACE}/rival-card`;
const VERSION = 1;
const MAX_RECORDS = 200_000;

export interface RivalRecord {
  md5: string;
  sha256: string;
  lamp: BmsLamp;
  exScore: number | null;
  bp: number | null;
  playCount: number;
  option: BmsOption | null;
}

/** 人に渡せる、自分の記録のまとめ。打鍵や設定は含まない */
export interface RivalCard {
  id: string;
  name: string;
  exportedAt: number;
  records: RivalRecord[];
  /** 傾向ごとの得意・不得意（難易度の単位）。推定中の軸は入れない */
  traits: Partial<Record<BmsRadarAxis, number>>;
  /** 自分が持っているカードの相手。お互いに入っていれば、相互ライバル */
  rivals: string[];
}

export function buildCard(profile: Profile, player: PlayerProfile, rivals: readonly string[], confident: (axis: BmsRadarAxis) => boolean): RivalCard {
  return {
    id: player.id,
    name: player.name,
    exportedAt: profile.now,
    records: profile.candidates
      .filter((c) => c.playCount > 0)
      .map((c) => ({ md5: c.md5, sha256: c.sha256, lamp: c.best, exScore: c.bestExScore, bp: c.bestBp, playCount: c.playCount, option: c.lastOption })),
    traits: Object.fromEntries(BMS_RADAR_AXES.filter(confident).map((a) => [a, Number(profile.ability.common.traits[a].value.toFixed(3))])),
    rivals: [...rivals],
  };
}

export const serializeCard = (card: RivalCard): string => JSON.stringify({ format: FORMAT, version: VERSION, ...card });

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const count = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 1e7 ? v : null);
const hash = (v: unknown, length: number): string => (typeof v === 'string' && v.length === length && /^[0-9a-f]+$/.test(v) ? v : '');

/** 人から受け取ったファイルなので、使う項目だけを、型と範囲を確かめて取り出す */
export function parseCard(text: string): RivalCard {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('ライバルカードのファイルではありません');
  }
  if (!isObject(raw) || raw.format !== FORMAT) throw new Error('ライバルカードのファイルではありません');
  if (raw.version !== VERSION) throw new Error('新しい版のカードです。アプリを更新してください');
  if (!isPlayerId(raw.id) || !Array.isArray(raw.records) || raw.records.length > MAX_RECORDS) throw new Error('ライバルカードが壊れています');
  const records = raw.records.flatMap((r: unknown): RivalRecord[] => {
    if (!isObject(r)) return [];
    const [md5, sha256] = [hash(r.md5, 32), hash(r.sha256, 64)];
    const lamp = BMS_LAMPS.find((l) => l === r.lamp);
    if ((!md5 && !sha256) || !lamp) return [];
    return [{ md5, sha256, lamp, exScore: count(r.exScore), bp: count(r.bp), playCount: count(r.playCount) ?? 0, option: BMS_OPTIONS.find((o) => o === r.option) ?? null }];
  });
  const traits = isObject(raw.traits) ? raw.traits : {};
  return {
    id: raw.id,
    name: cleanName(raw.name) || '名前なし',
    exportedAt: typeof raw.exportedAt === 'number' && raw.exportedAt > 0 && raw.exportedAt < 8.64e15 ? raw.exportedAt : 0,
    records,
    traits: Object.fromEntries(BMS_RADAR_AXES.flatMap((a) => (typeof traits[a] === 'number' && Math.abs(traits[a]) < 20 ? [[a, traits[a]]] : []))),
    rivals: Array.isArray(raw.rivals) ? raw.rivals.filter(isPlayerId).slice(0, 1000) : [],
  };
}

export interface Tally {
  win: number;
  lose: number;
  draw: number;
}

export interface TraitMatch {
  axis: BmsRadarAxis;
  /** 傾向の濃い譜面でのランプの勝敗 */
  lamps: Tally;
  /** 得意・不得意の段数。推定中なら null */
  mine: number | null;
  theirs: number | null;
}

export interface RivalReport {
  id: string;
  name: string;
  exportedAt: number;
  /** 相手のカードにも自分がいる */
  mutual: boolean;
  shared: number;
  lamps: Tally;
  scores: Tally;
  traits: TraitMatch[];
  /** 挑戦状: 相手が上を行っていて、今の自分に届きそうな譜面 */
  challenges: ChallengeItem[];
}

export interface ChallengeItem extends FolderItem {
  theirs: { lamp: BmsLamp; exScore: number | null; bp: number | null };
  behind: 'lamp' | 'score';
}

const tally = (values: readonly number[]): Tally => ({
  win: values.filter((v) => v > 0).length,
  lose: values.filter((v) => v < 0).length,
  draw: values.filter((v) => v === 0).length,
});

/** 届きそうと言える下限。リコメンドより広く、少し無理めの挑戦も出す */
const REACHABLE = 0.25;
const SHOWN = 40;

export function compareRival(profile: Profile, card: RivalCard, myId: string, confident: (axis: BmsRadarAxis) => boolean): RivalReport {
  const byMd5 = new Map(card.records.filter((r) => r.md5).map((r) => [r.md5, r]));
  const bySha = new Map(card.records.filter((r) => r.sha256).map((r) => [r.sha256, r]));
  const pairs = profile.candidates.flatMap((c) => {
    const theirs = byMd5.get(c.md5) ?? bySha.get(c.sha256);
    return theirs ? [{ mine: c, theirs }] : [];
  });
  const both = pairs.filter((p) => p.mine.playCount > 0);
  const lampGap = (p: { mine: Candidate; theirs: RivalRecord }) => lampRank(p.mine.best) - lampRank(p.theirs.lamp);
  const at = profile.ability.lamps.EASY.overall.value;

  const challenges = pairs.flatMap(({ mine, theirs }): ChallengeItem[] => {
    const facts = { lamp: theirs.lamp, exScore: theirs.exScore, bp: theirs.bp };
    if (lampRank(theirs.lamp) > lampRank(mine.best)) {
      // 相手のランプに並ぶのが目標。低すぎるなら、間のランプから
      const lamp = TARGET_LAMPS.filter((l) => lampRank(l) > lampRank(mine.best) && lampRank(l) <= lampRank(theirs.lamp) && mine.chance[l] >= REACHABLE).at(-1);
      if (!lamp) return [];
      const why = lamp === theirs.lamp ? `相手は ${theirs.lamp}。並べる見込みがある` : `相手は ${theirs.lamp}。まず ${lamp} から`;
      return [{ chart: mine, lamp, chance: mine.chance[lamp], why, traits: [], theirs: facts, behind: 'lamp' }];
    }
    const lamp = TARGET_LAMPS.find((l) => l === mine.best);
    if (lamp && theirs.lamp === mine.best && theirs.exScore !== null && mine.bestExScore !== null && theirs.exScore > mine.bestExScore) {
      return [{ chart: mine, lamp, chance: mine.chance[lamp], why: `ランプは同じ。EX スコアで ${theirs.exScore - mine.bestExScore} 点差`, traits: [], theirs: facts, behind: 'score' }];
    }
    return [];
  });
  const distance = (c: ChallengeItem) => (c.behind === 'lamp' ? Math.abs(c.chance - 0.65) : 0.5 + (c.theirs.exScore! - c.chart.bestExScore!) / Math.max(1, c.theirs.exScore!));
  challenges.sort((a, b) => distance(a) - distance(b));

  return {
    id: card.id,
    name: card.name,
    exportedAt: card.exportedAt,
    mutual: card.rivals.includes(myId),
    shared: both.length,
    lamps: tally(both.map(lampGap)),
    scores: tally(both.filter((p) => p.mine.bestExScore !== null && p.theirs.exScore !== null).map((p) => p.mine.bestExScore! - p.theirs.exScore!)),
    traits: BMS_RADAR_AXES.map((axis) => ({
      axis,
      lamps: tally(both.filter((p) => (p.mine.features.traits?.[axis] ?? 0) >= 1).map(lampGap)),
      mine: confident(axis) ? levelSteps(profile.ability.common.traits[axis].value, at) : null,
      theirs: card.traits[axis] === undefined ? null : levelSteps(card.traits[axis], at),
    })),
    challenges: challenges.slice(0, SHOWN),
  };
}
