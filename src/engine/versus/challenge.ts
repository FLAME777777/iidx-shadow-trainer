import { STORAGE_NAMESPACE } from '../identity';
import { GENERATOR_VERSION } from '../limits';
import { parseBundle, serializeBundle } from '../runArchive';
import type { RunBundle, RunDigest, RunRecord } from '../runTypes';
import type { SavedChartItem } from '../types';
import { cleanName, isPlayerId } from './profile';
import type { PlayerProfile } from './profile';
import { verifyRun } from './verifyRun';
import type { RunCheck } from './verifyRun';

const FORMAT = `${STORAGE_NAMESPACE}/challenge`;
const VERSION = 1;

/** 非同期の対戦。相手のプレイを、打鍵ログと譜面ごと受け取る */
export interface Challenge {
  id: string;
  from: PlayerProfile;
  receivedAt: number;
  record: RunRecord;
  check: RunCheck;
}

export function serializeChallenge(bundle: RunBundle, from: PlayerProfile): string {
  if (bundle.record.versions.generator !== GENERATOR_VERSION) throw new Error('前の版のアプリで遊んだ記録なので、相手が同じ譜面を作れません');
  const check = verifyRun(bundle);
  if (!check.ok) throw new Error(`この記録は挑戦状にできません（${check.problems.join('、')}）`);
  return JSON.stringify({ format: FORMAT, version: VERSION, from, run: JSON.parse(serializeBundle(bundle)) as unknown });
}

/** 受け取ったら、書かれた点数は信用せず、打鍵から採点し直して確かめる */
export function parseChallenge(text: string, now = Date.now()): Challenge {
  let raw: { format?: unknown; version?: unknown; from?: { id?: unknown; name?: unknown }; run?: unknown };
  try {
    raw = JSON.parse(text) as typeof raw;
  } catch {
    throw new Error('挑戦状のファイルではありません');
  }
  if (raw?.format !== FORMAT) throw new Error('挑戦状のファイルではありません');
  if (raw.version !== VERSION) throw new Error('新しい版の挑戦状です。アプリを更新してください');
  if (!isPlayerId(raw.from?.id)) throw new Error('挑戦状が壊れています');
  const bundle = parseBundle(raw.run);
  const check = verifyRun(bundle);
  if (!check.ok) throw new Error(`挑戦状を確かめられませんでした（${check.problems.join('、')}）`);
  if (bundle.record.versions.generator !== GENERATOR_VERSION) throw new Error('違う版のアプリで作られた挑戦状です。同じ譜面を作れません');
  return { id: bundle.record.id, from: { id: raw.from.id, name: cleanName(raw.from.name) || '名前なし' }, receivedAt: now, record: bundle.record, check };
}

/** 相手とまったく同じ譜面・配置・速度で遊ぶための設定 */
export function challengeChart({ from, record }: Challenge): SavedChartItem {
  return {
    id: record.id,
    title: `${from.name} からの挑戦状`,
    comment: '',
    createdAt: record.startedAt,
    config: record.config,
    placement: record.placement,
    placementSeed: record.placementSeed,
    playbackRate: record.initialRate,
  };
}

export interface ChallengeResult {
  mine: Pick<RunRecord, 'id' | 'startedAt' | 'digest' | 'entry'>;
  outcome: 'win' | 'lose' | 'draw';
}

/** 勝敗は EX スコア。同点なら BP の少ない方 */
export function compareDigests(mine: RunDigest, theirs: RunDigest): 'win' | 'lose' | 'draw' {
  const bp = (d: RunDigest) => d.counts.BAD + d.counts.POOR;
  const gap = mine.exScore - theirs.exScore || bp(theirs) - bp(mine);
  return gap > 0 ? 'win' : gap < 0 ? 'lose' : 'draw';
}

const timingOf = (r: RunRecord): string => JSON.stringify(r.judgeTiming?.windows ?? null);

/** 同じ譜面・同じ速度・同じ判定幅で通した自分の記録のうち、いちばん良いもの */
export function challengeResult({ record }: Challenge, runs: readonly RunRecord[]): ChallengeResult | null {
  const mine = runs
    .filter((r) => r.id !== record.id && r.chartHash === record.chartHash && r.initialRate === record.initialRate && timingOf(r) === timingOf(record) && !r.controls.some((c) => c.type === 'rate'))
    .sort((a, b) => b.digest.exScore - a.digest.exScore)[0];
  return mine ? { mine, outcome: compareDigests(mine.digest, record.digest) } : null;
}
