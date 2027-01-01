import { SELECT_KEYS, START_KEYS, codeName } from '../engine/keyboard';
import type { KeyboardMapping } from '../engine/keyboard';
import type { PlaySide } from '../engine/types';

/** 操作の説明。画面の案内とボタン設定は、どちらもここから出す（説明だけが古くなるのを防ぐ） */
export interface Guide {
  /** 押すもの。START・SELECT・皿・白鍵・1鍵 など */
  keys: string;
  text: string;
}

export const MENU_GUIDE: readonly Guide[] = [{ keys: '皿', text: '選ぶ' }, { keys: '白鍵', text: '決める' }, { keys: '黒鍵', text: '戻る' }, { keys: 'START・SELECT', text: 'オプション' }];
/** 専用の操作がない画面（NAV-002） */
export const TOOL_GUIDE: readonly Guide[] = [{ keys: '皿', text: '選ぶ' }, { keys: '白鍵', text: '押す' }, { keys: '4・6鍵', text: '値を変える' }, { keys: '2鍵', text: '戻る' }];

export type Button = 'e1' | 'e2' | 'e3' | 'e4';
/** 画面で使う名前。E1〜E4 は、物理ボタンを指すときだけ添える */
export const BUTTON_NAMES: Record<Button, string> = { e1: 'START', e2: 'SELECT', e3: '再生', e4: 'プレイ中の START' };

/** 何をしている間に、どのボタンで、何が起きるか（controls.md の NAV・OPT、play-aids.md の AID） */
export const BUTTON_GUIDE: Record<Button, readonly { when: string; text: string }[]> = {
  e1: [
    { when: '止まっている間', text: '押している間、OPTION。SELECT も押すと SUB OPTION' },
    { when: 'プレイ中', text: '2回押すと SUDDEN+ の入切。押しながら、皿でカバー、鍵盤でハイスピード、SELECT で緑数字の固定' },
    { when: '始まる前の空白', text: '押している間は始まらない' },
    { when: '最後のノーツの後', text: 'リザルトへ' },
  ],
  e2: [
    { when: '止まっている間', text: '押している間、ASSIST OPTION' },
    { when: 'プレイ中', text: 'START と一緒に1秒押し続けると、曲を終わらせる' },
    { when: '最後のノーツの後', text: 'リザルトへ' },
  ],
  e3: [{ when: '止まっている間', text: '始める' }, { when: '始まる前の空白', text: '取りやめる' }],
  e4: [{ when: 'プレイ中', text: 'START と同じ' }, { when: '止まっている間', text: '自動生成の譜面を引き直す' }],
};

/** キーボードの操作。Enter は、止まっている間は「決める」に使うので、START になるのはプレイ中だけ */
export function keyboardGuide(mapping: KeyboardMapping, side: PlaySide): Guide[] {
  const { keys, scratch } = mapping.sides[side];
  return [
    { keys: keys.map(codeName).join(' '), text: '1〜7鍵' },
    { keys: scratch.map(codeName).join('・'), text: '皿' },
    { keys: START_KEYS.map(codeName).join('・'), text: 'START（プレイ中は Enter も）' },
    { keys: SELECT_KEYS.map(codeName).join('・'), text: 'SELECT' },
    { keys: '矢印・Enter・Esc', text: '止まっている間の、皿・1鍵・2鍵' },
    { keys: 'Space', text: '始める。自動生成の譜面では、一時停止も' },
    { keys: 'プレイ中の Esc', text: '曲を終わらせる' },
    { keys: 'START＋上下', text: 'プレイ中のカバーの高さ' },
  ];
}
