import { laneOrderOf } from './playChart';
import { createRng } from './prng';
import type { GeneratorConfig } from './types';

export const IDENTITY: readonly number[] = [1, 2, 3, 4, 5, 6, 7];
const BLACK = [2, 4, 6];
const WHITE = [1, 3, 5, 7];
/** 並びは 5040 通りなので、これだけ試せば、まず見つかる */
const MAX_TRIES = 200_000;

/** 「7312645」のような文字を並びにする。1〜7が1回ずつでなければ null */
export function parseOrder(text: string): number[] | null {
  const order = [...text.normalize('NFKC').replace(/\D/g, '')].map(Number);
  return order.length === 7 && IDENTITY.every((k) => order.includes(k)) ? order : null;
}

export const mirrored = (order: readonly number[]): number[] => [...order].reverse();
export const shifted = (order: readonly number[], by: 1 | -1): number[] => (by === 1 ? [order[6], ...order.slice(0, 6)] : [...order.slice(1), order[0]]);

/** 選んだ鍵盤どうしだけを入れ替える。白鍵だけ・黒鍵だけの練習に使う */
export function shuffleAmong(order: readonly number[], groups: readonly (readonly number[])[], seed: number): number[] {
  const rng = createRng(seed);
  const out = [...order];
  for (const group of groups) {
    const places = out.flatMap((k, i) => (group.includes(k) ? [i] : []));
    for (let i = places.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [out[places[i]], out[places[j]]] = [out[places[j]], out[places[i]]];
    }
  }
  return out;
}
export const shuffleByColor = (order: readonly number[], seed: number): number[] => shuffleAmong(order, [WHITE, BLACK], seed);

/**
 * その並びになる RANDOM の Seed を探す。普通の RANDOM として遊べるので、記録もリプレイもそのまま使える。
 * 見つからなければ null（使う鍵盤を絞っているときなど）。
 */
export function seedForOrder(order: readonly number[], config: GeneratorConfig, from = 1): number | null {
  const want = order.join();
  for (let seed = from; seed < from + MAX_TRIES; seed++) {
    if (laneOrderOf(config, 'random', seed)?.join() === want) return seed;
  }
  return null;
}
