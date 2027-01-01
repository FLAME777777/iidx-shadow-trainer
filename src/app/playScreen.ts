import type { Guide } from './keyGuide';

/** プレイ画面の種類。何を出すかは、この表だけで決める（docs/specs/screens.md の HUD-001） */
export type PlayKind = 'bms' | 'training' | 'course' | 'arena' | 'tournament' | 'replay';

export interface PlayParts {
  /** 映像・画像の場所 */
  media: boolean;
  /** 小節のグラフ。setting は「グラフを出す」の設定に従う */
  measures: 'always' | 'setting' | 'never';
  /** 区間の繰り返しと、小節を選んでの移動 */
  loop: boolean;
  course: boolean;
  standings: boolean;
  /** 自己ベストのレーン */
  best: boolean;
  /** 止まっている間の鍵の案内 */
  guide: readonly Guide[];
}

const OPTIONS: Guide = { keys: 'START・SELECT', text: 'オプション' };
const READY: readonly Guide[] = [{ keys: '白鍵', text: '始める' }, { keys: '2鍵', text: '戻る' }, { keys: '4鍵', text: '詳しい設定' }, OPTIONS];

export const PLAY_PARTS: Record<PlayKind, PlayParts> = {
  bms: { media: true, measures: 'setting', loop: false, course: false, standings: false, best: true, guide: READY },
  training: { media: false, measures: 'always', loop: true, course: false, standings: false, best: true, guide: READY },
  course: { media: true, measures: 'never', loop: false, course: true, standings: false, best: false, guide: [] },
  arena: { media: false, measures: 'never', loop: false, course: false, standings: true, best: false, guide: [] },
  tournament: { media: true, measures: 'never', loop: false, course: false, standings: false, best: true, guide: READY },
  replay: { media: true, measures: 'never', loop: false, course: false, standings: false, best: false, guide: [{ keys: '白鍵', text: '再生・一時停止' }, { keys: '皿', text: '小節を送る' }, { keys: '4・6鍵', text: '速さ' }, { keys: '2鍵', text: '閉じる' }] },
};

/** 途中で止まっているとき。自分では止められない BMS では、コントローラーが抜けたときだけここに来る */
export const HALT_GUIDE = { keys: [{ keys: '白鍵', text: '続ける' }, { keys: '2鍵', text: '選ぶ画面へ戻る' }], button: [{ keys: '再生ボタン', text: '続ける' }, OPTIONS] } satisfies Record<string, readonly Guide[]>;

/** 始まる前の空白 */
export const PAUSE_GUIDE: readonly Guide[] = [{ keys: 'START を押している間', text: '待つ' }, { keys: 'START＋鍵盤', text: 'ハイスピード' }, { keys: 'START＋皿', text: 'カバー' }];

/** 今のプレイが、どの種類か。上のものほど優先する */
export function playKindOf(now: { arena: boolean; course: boolean; tournament: boolean; bms: boolean; practice: boolean }): PlayKind {
  if (now.arena) return 'arena';
  if (now.course) return 'course';
  if (now.tournament) return 'tournament';
  return now.bms && !now.practice ? 'bms' : 'training';
}
