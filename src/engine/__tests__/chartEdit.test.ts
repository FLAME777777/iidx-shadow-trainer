import { describe, expect, it } from 'vitest';
import { clearRange, copyRange, mirrorRange, noteAt, pasteAt, putNote, snapTo, toggleNote, tooClose } from '../bms/chartEdit';
import { decodeBms, parseBms } from '../bms/parseBms';
import { encodeBms, writeBms } from '../bms/writeBms';
import type { EditNote } from '../bms/writeBms';
import { createRng } from '../prng';

const SONG = ['#TITLE 元の曲', '#ARTIST 誰か', '#BPM 150', '#PLAYLEVEL 7', '#TOTAL 300', '#LNOBJ ZZ', '#WAV01 a.wav', '#WAV02 b.wav', '#WAV03 c.wav', '#WAVZZ z.wav', '#BPM01 75', '#STOP01 96',
  '#00101:02', '#00111:01000200', '#00118:00030000', '#00202:0.75', '#00208:0001', '#00212:010203', '#00309:00000100', '#00316:0100', '#00313:01ZZ', '#RANDOM 2', '#IF 1', '#00419:01', '#ENDIF', '#IF 2', '#00419:0202', '#ENDIF'].join('\r\n');
const original = parseBms(SONG);
const own: EditNote[] = original.notes.map((n) => ({ t: n.t, l: n.l, ...(n.end === undefined ? {} : { end: n.end }) }));
const shape = (text: string) => parseBms(text).notes.map((n) => [n.t.toFixed(4), n.l, n.end?.toFixed(4) ?? '', n.timeMs.toFixed(2)].join());
/** 鳴る音の全部。ノーツと BGM を合わせる */
const heard = (text: string) => {
  const p = parseBms(text);
  return [...p.sound.bgm.map((b) => `${b.timeMs.toFixed(1)} ${b.id}`), ...p.notes.map((n) => `${n.timeMs.toFixed(1)} ${p.sound.keys.get(n.id)}`)].sort();
};
const meta = { title: '自作', level: '9' };

describe('作った譜面を BMS に書く（EDIT-002）', () => {
  it('元の譜面のまま書くと、ノーツも、変速・停止・小節の長さも、鳴る音も変わらない', () => {
    const text = writeBms(SONG, own, meta);
    expect(shape(text)).toEqual(shape(SONG));
    expect(heard(text)).toEqual(heard(SONG));
    expect(parseBms(text).timeline).toEqual(original.timeline);
    expect(parseBms(text).headers).toMatchObject({ TITLE: '自作', PLAYLEVEL: '9', ARTIST: '誰か', TOTAL: '300' });
    expect(text).not.toMatch(/#(RANDOM|IF|LNOBJ)/);
  });
  it('ノーツを減らしても増やしても動かしても、元の曲の音は全部、同じ時刻に鳴る', () => {
    const fewer = own.filter((n) => n.l !== 1);
    const moved = own.map((n) => ({ ...n, l: n.l === 0 ? 0 : 8 - n.l }));
    const more = putNote(own, { t: 5.5, l: 7 });
    for (const notes of [fewer, moved]) expect(heard(writeBms(SONG, [...notes, { t: 6.25, l: 6 }], meta)).filter((x) => !/ZY$/.test(x))).toEqual(heard(SONG));
    const text = writeBms(SONG, more, meta);
    expect(heard(text).filter((x) => !x.endsWith('ZY'))).toEqual(heard(SONG));
    // 音のない所に置いたノーツには、使われていない番号が付く
    expect(parseBms(text).sound.files.has('ZY')).toBe(false);
  });
  it('でたらめに置いた200通りの譜面を、書いて読み直しても同じ', () => {
    const rng = createRng(7);
    for (let i = 0; i < 200; i++) {
      let notes: EditNote[] = [{ t: 1, l: 6 }];
      for (let k = 0; k < 30; k++) {
        const snap = [4, 8, 12, 16, 24, 32, 48][Math.floor(rng() * 7)];
        const t = snapTo(rng() * 20, snap, original.bars);
        notes = putNote(notes, { t, l: Math.floor(rng() * 8), ...(rng() < 0.2 ? { end: t + 4 / snap } : {}) });
      }
      const read = parseBms(writeBms(SONG, notes, meta)).notes;
      expect(read.map((n) => [n.l, n.t.toFixed(3), (n.end ?? n.t).toFixed(3)].join()).sort()).toEqual(notes.map((n) => [n.l, n.t.toFixed(3), (n.end ?? n.t).toFixed(3)].join()).sort());
    }
  });
  it('日本語は Shift_JIS で書き、表せない字があれば UTF-8 にする。どちらも読める', () => {
    const sjis = encodeBms('#TITLE 表示ソ能①ｱ');
    expect(sjis.length).toBe(7 + 2 * 5 + 1);
    expect(decodeBms(sjis)).toBe('#TITLE 表示ソ能①ｱ');
    expect(decodeBms(encodeBms('#TITLE 🎵'))).toBe('#TITLE 🎵');
  });
});

describe('譜面の編集（EDIT-003）', () => {
  it('置く・消す。重なるものは置き換える', () => {
    const a = toggleNote([], 1, 4);
    expect(a).toEqual([{ t: 4, l: 1 }]);
    expect(toggleNote(a, 1, 4)).toEqual([]);
    expect(putNote(a, { t: 3, l: 1, end: 5 })).toEqual([{ t: 3, l: 1, end: 5 }]);
    expect(putNote(a, { t: 4, l: 2 })).toHaveLength(2);
    expect(noteAt([{ t: 3, l: 1, end: 5 }], 1, 4)).toBeDefined();
  });
  it('目盛りは小節の頭から数え、次の小節線を越えない', () => {
    const bars = [0, 4, 7, 11];
    expect(snapTo(4.9, 4, bars)).toBe(5);
    expect(snapTo(6.9, 8, bars)).toBe(7);
    expect(snapTo(7.3, 12, bars)).toBeCloseTo(7 + 1 / 3);
  });
  it('小節を写す・貼る・反転・消す', () => {
    const list: EditNote[] = [{ t: 0, l: 1 }, { t: 1, l: 0 }, { t: 2, l: 3, end: 3 }, { t: 4, l: 2 }];
    const copy = copyRange(list, 0, 4);
    expect(pasteAt(list, copy, 4).filter((n) => n.t >= 4)).toEqual([{ t: 4, l: 1 }, { t: 4, l: 2 }, { t: 5, l: 0 }, { t: 6, l: 3, end: 7 }]);
    expect(mirrorRange(list, 0, 4).map((n) => n.l)).toEqual([7, 0, 5, 2]);
    expect(clearRange(list, 0, 4)).toEqual([{ t: 4, l: 2 }]);
  });
  it('同じ鍵が40ミリ秒より近い所を知らせる', () => {
    expect(tooClose([{ t: 0, l: 1 }, { t: 0.05, l: 1 }, { t: 0.05, l: 2 }, { t: 1, l: 1 }], (b) => b * 500)).toEqual([0.05]);
  });
});
