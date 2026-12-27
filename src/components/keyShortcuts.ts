import { ALL_KEYS } from '../engine/keyLanes';
import type { PlaySide } from '../engine/types';

type Shortcut = { label: string; lanes: readonly number[] };

/** 皿のある側を3鍵、反対側を4鍵にする。1P と 2P で左右が入れ替わる */
export const SHORTCUTS: Record<PlaySide, readonly Shortcut[]> = {
  '1P': [
    { label: '全部', lanes: ALL_KEYS },
    { label: '左側（1〜3）', lanes: [1, 2, 3] },
    { label: '右側（4〜7）', lanes: [4, 5, 6, 7] },
  ],
  '2P': [
    { label: '全部', lanes: ALL_KEYS },
    { label: '左側（1〜4）', lanes: [1, 2, 3, 4] },
    { label: '右側（5〜7）', lanes: [5, 6, 7] },
  ],
};
