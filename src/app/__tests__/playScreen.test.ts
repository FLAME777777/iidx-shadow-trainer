import { describe, expect, it } from 'vitest';
import { PLAY_PARTS, playKindOf } from '../playScreen';
import type { PlayKind } from '../playScreen';

const none = { arena: false, course: false, tournament: false, bms: false, practice: false };
const having = (test: (k: PlayKind) => boolean) => (Object.keys(PLAY_PARTS) as PlayKind[]).filter(test);

describe('プレイ画面に出すもの（HUD-001）', () => {
  it('種類を見分ける', () => {
    expect(playKindOf(none)).toBe('training');
    expect(playKindOf({ ...none, bms: true })).toBe('bms');
    expect(playKindOf({ ...none, bms: true, practice: true })).toBe('training');
    expect(playKindOf({ ...none, bms: true, course: true })).toBe('course');
    expect(playKindOf({ ...none, bms: true, tournament: true })).toBe('tournament');
    expect(playKindOf({ ...none, bms: true, arena: true, tournament: true })).toBe('arena');
  });
  it('区間の繰り返しは練習だけ、コースの進みは段位だけ、順位はアリーナだけ', () => {
    expect(having((k) => PLAY_PARTS[k].loop)).toEqual(['training']);
    expect(having((k) => PLAY_PARTS[k].course)).toEqual(['course']);
    expect(having((k) => PLAY_PARTS[k].standings)).toEqual(['arena']);
    expect(having((k) => PLAY_PARTS[k].measures === 'always')).toEqual(['training']);
  });
});
