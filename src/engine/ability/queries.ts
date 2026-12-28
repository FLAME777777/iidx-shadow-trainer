import type { BmsRadarAxis } from '../bms/bmsRadar';
import type { Profile } from './candidates';
import { recommendFifty, recoverFolder, surpriseFolder, traitFolder } from './folders';
import type { FolderOptions, TraitFolderOptions } from './folders';

/** 画面から頼めること。計算は、画面とは別に動くワーカーが行う */
export const QUERIES = {
  summary: (p: Profile, _: null) => ({
    charts: p.candidates.length,
    owned: p.candidates.filter((c) => c.owned).length,
    analyzed: p.candidates.filter((c) => c.features.traits).length,
    played: p.candidates.filter((c) => c.playCount > 0).length,
  }),
  fifty: (p: Profile, options: FolderOptions) => recommendFifty(p, options),
  recover: (p: Profile, options: FolderOptions) => recoverFolder(p, options),
  surprise: (p: Profile, _: null) => surpriseFolder(p),
  trait: (p: Profile, { axis, ...options }: TraitFolderOptions & { axis: BmsRadarAxis }) => traitFolder(p, axis, options),
};

export type QueryName = keyof typeof QUERIES;
export type QueryOptions<K extends QueryName> = Parameters<(typeof QUERIES)[K]>[1];
export type QueryResult<K extends QueryName> = ReturnType<(typeof QUERIES)[K]>;
