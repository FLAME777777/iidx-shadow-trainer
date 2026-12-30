import type { TraitTag } from './chartTraits';
import { storageKey } from './identity';
import { GENERATOR_VERSION } from './limits';
import type { TraitGenerationResult } from './traitGenerator';
import { storage } from '../platform/storage';

/**
 * 傾向を選んで作った譜面が、想定の範囲へ直されるまでに何回かかったか、直しきれなかったかの集計。
 * 範囲や直し方を見直すときの材料にする。端末の中にだけ残す。
 */
export interface RefitTally {
  generator: string;
  level: number;
  traits: string;
  charts: number;
  /** 作り直した回数ごとの譜面数。0回から5回まで */
  byFits: number[];
  /** 5回直しても、想定を超えたまま */
  gaveUp: number;
  /** 選んだ傾向が出なかった */
  missing: number;
}

const KEY = storageKey('refit-stats');
const MAX_FITS = 5;
/** 古い版のものから捨てる */
const MAX_ROWS = 400;
let last = '';

export function loadRefits(): RefitTally[] {
  try {
    const raw: unknown = JSON.parse(storage.getItem(KEY) ?? '[]');
    return Array.isArray(raw) ? (raw as RefitTally[]) : [];
  } catch {
    return [];
  }
}

export function addRefit(rows: readonly RefitTally[], { config, missing, excess, fits = 0 }: TraitGenerationResult, targets: readonly TraitTag[]): RefitTally[] {
  const id = { generator: GENERATOR_VERSION, level: config.level, traits: [...targets].sort().join('+') };
  const same = (r: RefitTally) => r.generator === id.generator && r.level === id.level && r.traits === id.traits;
  const old = rows.find(same) ?? { ...id, charts: 0, byFits: new Array<number>(MAX_FITS + 1).fill(0), gaveUp: 0, missing: 0 };
  const next: RefitTally = {
    ...old,
    charts: old.charts + 1,
    byFits: old.byFits.map((n, i) => n + (i === Math.min(MAX_FITS, fits) ? 1 : 0)),
    gaveUp: old.gaveUp + (excess.length > 0 ? 1 : 0),
    missing: old.missing + (missing.length > 0 ? 1 : 0),
  };
  return [...rows.filter((r) => !same(r)), next].slice(-MAX_ROWS);
}

/** 結果をそのまま返し、集計に足す。React が同じ計算を2回呼んでも、1回と数える */
export function tallied(result: TraitGenerationResult, targets: readonly TraitTag[]): TraitGenerationResult {
  if (targets.length === 0) return result;
  const id = JSON.stringify([result.config, targets]);
  if (id === last) return result;
  last = id;
  try {
    storage.setItem(KEY, JSON.stringify(addRefit(loadRefits(), result, targets)));
  } catch {
    // 集計が残らなくても、譜面はそのまま使える
  }
  return result;
}

export function refitsCsv(rows: readonly RefitTally[]): string {
  const head = ['生成の版', 'Lv', '傾向', '譜面数', ...Array.from({ length: MAX_FITS + 1 }, (_, i) => `作り直し${i}回`), '想定を超えたまま', '傾向が出なかった'];
  return [head, ...rows.map((r) => [r.generator, r.level, r.traits, r.charts, ...r.byFits, r.gaveUp, r.missing])].map((c) => c.join(',')).join('\n');
}
