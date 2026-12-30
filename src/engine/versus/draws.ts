import { hash64Hex } from '../chartHash';
import { storageKey } from '../identity';
import type { PlacementOption } from '../types';
import { storage } from '../../platform/storage';

/**
 * 大会の配置の引き方。n 回目の挑戦の Seed を、大会・課題曲・参加者から決める。
 * 当たり配置を選んだり、同じ配置で粘ったりできなくするため。受け取った側も、同じ計算で確かめられる。
 */
const DRAWN: readonly PlacementOption[] = ['random', 'r-random', 's-random', 's-random-pure'];
/** 1人が1曲で引ける回数。これより先は、確かめるときに見つからない */
export const MAX_DRAWS = 999;
const KEY = storageKey('tournament-draws');

/** 引くたびに変わる配置か。正規とミラーは、いつも同じ並びになる */
export const isDrawn = (placement: PlacementOption): boolean => DRAWN.includes(placement);

export const drawSeed = (tournamentId: string, chartHash: string, playerId: string, n: number): number =>
  (parseInt(hash64Hex(`${tournamentId}/${chartHash}/${playerId}/${n}`).slice(0, 8), 16) % 2_147_483_646) + 1;

/** 何回目に引いた配置か。自分で決めた配置なら null */
export function drawNumber(tournamentId: string, chartHash: string, playerId: string, seed: number): number | null {
  for (let n = 1; n <= MAX_DRAWS; n++) if (drawSeed(tournamentId, chartHash, playerId, n) === seed) return n;
  return null;
}

type Counts = Record<string, number>;

function loadCounts(): Counts {
  try {
    const raw: unknown = JSON.parse(storage.getItem(KEY) ?? '{}');
    return typeof raw === 'object' && raw !== null ? (raw as Counts) : {};
  } catch {
    return {};
  }
}

/** 次の配置を引く。引いた回数は端末に残し、開き直しても同じ配置に戻らない */
export function nextDraw(tournamentId: string, chartHash: string, playerId: string): number {
  const key = `${tournamentId}/${chartHash}`;
  const counts = loadCounts();
  const n = (Number.isInteger(counts[key]) ? counts[key] : 0) + 1;
  if (n > MAX_DRAWS) throw new Error(`配置を引けるのは、1曲につき ${MAX_DRAWS} 回までです`);
  try {
    storage.setItem(KEY, JSON.stringify({ ...counts, [key]: n }));
  } catch {
    // 保存できなくても、この回は遊べる
  }
  return drawSeed(tournamentId, chartHash, playerId, n);
}
