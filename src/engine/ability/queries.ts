import type { BmsRadarAxis } from '../bms/bmsRadar';
import type { Profile } from './candidates';
import { diagnose } from './diagnosis';
import { HASH_PREFIX } from '../arena/protocol';
import { buildCard, compareRival, serializeCard } from '../versus/rivalCard';
import type { PlayerProfile } from '../versus/profile';
import { difficultyLabel } from './difficulty';
import { traitConfidence } from './model';
import { CONFIDENT, recommendFifty, recoverFolder, surpriseFolder, traitFolder } from './folders';
import { makePractice, weakPoints } from './practice';
import type { PracticeStage } from './practice';
import type { FolderOptions, TraitFolderOptions } from './folders';

const confidentIn = (p: Profile) => (axis: BmsRadarAxis): boolean => traitConfidence(p.ability, axis) >= CONFIDENT;

/** 画面から頼めること。計算は、画面とは別に動くワーカーが行う */
export const QUERIES = {
  weakPoints: (p: Profile) => weakPoints(p),
  practice: (p: Profile, { axis, stage }: { axis: BmsRadarAxis; stage: PracticeStage }) => makePractice(p, axis, stage),
  summary: (p: Profile) => ({
    charts: p.candidates.length,
    owned: p.candidates.filter((c) => c.owned).length,
    analyzed: p.candidates.filter((c) => c.features.traits).length,
    played: p.candidates.filter((c) => c.playCount > 0).length,
  }),
  fifty: (p: Profile, options: FolderOptions) => recommendFifty(p, options),
  recover: (p: Profile, options: FolderOptions) => recoverFolder(p, options),
  /** 手元にある譜面。対戦相手と照らし合わせるのに使う */
  owned: (p: Profile) =>
    p.candidates
      .filter((c) => c.owned && c.md5 !== '')
      .map((c) => ({ hash: c.md5.slice(0, HASH_PREFIX), title: c.title, level: c.features.levelLabel ?? `≒${difficultyLabel(c.features.difficulty)}` })),
  /** 人に渡すカードの中身 */
  card: (p: Profile, player: PlayerProfile) => serializeCard(buildCard(p, player, p.rivals.map((r) => r.id), confidentIn(p))),
  rivals: (p: Profile, { myId }: { myId: string }) => p.rivals.map((card) => compareRival(p, card, myId, confidentIn(p))),
  diagnosis: (p: Profile) => diagnose(p),
  surprise: (p: Profile) => surpriseFolder(p),
  trait: (p: Profile, { axis, ...options }: TraitFolderOptions & { axis: BmsRadarAxis }) => traitFolder(p, axis, options),
};

export type QueryName = keyof typeof QUERIES;
export type QueryOptions<K extends QueryName> = Parameters<(typeof QUERIES)[K]> extends [Profile, infer O] ? O : null;
export type QueryResult<K extends QueryName> = ReturnType<(typeof QUERIES)[K]>;
