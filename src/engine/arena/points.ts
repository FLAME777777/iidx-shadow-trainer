/** 1曲ごとの得点の初めの値。順位が上の約半分に入り、1位は人数の半分（MATCH-004）。4人なら 2・1・0・0 */
export const defaultPoints = (players: number): number[] => Array.from({ length: players }, (_, i) => Math.max(0, Math.ceil(players / 2) - i));

export const MAX_POINT = 99;

/** table は部屋主が決めた、1位からの得点。null なら人数に合わせる。書かれていない順位は0点 */
export const pointsFor = (rank: number | null, players: number, table: readonly number[] | null): number => (rank === null ? 0 : ((table ?? defaultPoints(players))[rank - 1] ?? 0));

/** 自分より大きい値の数 + 1。同じ値なら同じ順位で、次の順位は人数分あける（MATCH-003） */
export const placeOf = (value: number, all: readonly number[]): number => 1 + all.filter((v) => v > value).length;
