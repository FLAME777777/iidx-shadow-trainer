/** 1曲ごとの得点。1位2点、2位1点、3位と4位は0点。同じ順位なら同じ点（F の決定、2026-12-31。MATCH-004） */
const POINTS = [2, 1, 0, 0] as const;

export const pointsFor = (rank: number | null): number => (rank === null ? 0 : (POINTS[rank - 1] ?? 0));

/** 大きい方から数えた順位。同じ値なら同じ順位で、次の順位は人数分あける */
export const placeOf = (value: number, all: readonly number[]): number => 1 + all.filter((v) => v > value).length;
