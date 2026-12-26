import type { GeneratorConfig } from './types';

export const ALL_KEYS: readonly number[] = [1, 2, 3, 4, 5, 6, 7];

type LaneConfig = Pick<GeneratorConfig, 'keyLanes'>;

/** 使う鍵盤の指定を整える。7鍵すべて・空・不正な値は「指定なし」とみなす。 */
export function normalizeKeyLanes(raw: unknown): number[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const lanes = ALL_KEYS.filter((k) => raw.includes(k));
  return lanes.length === 0 || lanes.length === ALL_KEYS.length ? undefined : lanes;
}

export function usedKeys({ keyLanes }: LaneConfig): number[] {
  return [...(normalizeKeyLanes(keyLanes) ?? ALL_KEYS)];
}

/**
 * 鍵盤を絞ったときに密度へ掛ける倍率。
 * 密度をそのままにすると1鍵あたりの量が増えすぎ、鍵盤の数に比例させると流れが途切れるので、その中間にする。
 */
export function laneDensityScale(config: LaneConfig): number {
  return Math.sqrt(usedKeys(config).length / ALL_KEYS.length);
}
