import { describe, expect, it } from 'vitest';
import { analyzeSong } from '../song/analyzeSong';
import { profileOf } from '../song/blueprint';
import { makeDrill } from '../song/drill';
import { SONG_NOTES, blueprintOfNote, noteChartId, pendingOf, sizesOf } from '../song/songNotes';
import type { SongNote } from '../song/songNotes';

const numbers = { bars: 8, bpm: 180, notesPerBeat: 5, meanSize: 1.5, scratchPerBeat: 0.25 };
const note: SongNote = {
  songId: 'x', title: '架空の曲', artist: '', aliases: [], difficulty: 'ANOTHER', level: 12, noteCount: 1500, bpm: { min: 90, max: 180 }, mainLoad: 'sofran', tags: [],
  sources: [{ url: 'https://example.com/', title: '解説', kind: 'commentary', read: 'full', checkedOn: '2026-12-28' }],
  sections: [
    { role: 'hard', where: '前半', why: '', loads: ['density'], patterns: { stairs: 'some' }, evidence: [0], numbers },
    { role: 'rest', where: '中盤', why: '', loads: [], patterns: {}, evidence: [0], numbers },
    { role: 'hard', where: '加速', why: '', loads: ['sofran'], patterns: {}, trend: 'up', evidence: [0], numbers: { ...numbers, bpm: 90, bpmTo: 180 } },
  ],
};

describe('曲メモ', () => {
  it('収録したメモは、出所を持ち、配置を書いていない', () => {
    expect(new Set(SONG_NOTES.map(noteChartId)).size).toBe(SONG_NOTES.length);
    for (const n of SONG_NOTES) {
      expect(n.sources.some((s) => s.kind === 'commentary' && s.read !== 'unread')).toBe(true);
      for (const s of n.sections) {
        expect(s.evidence.length).toBeGreaterThan(0);
        for (const e of s.evidence) expect(n.sources[e].read).not.toBe('unread');
        // 鍵盤の番号の並びや、長い引き写しを入れない
        expect(s.why).not.toMatch(/[1-7]{3,}|\d鍵/);
        expect(s.why.length).toBeLessThan(120);
      }
    }
  });
  it('足りない数値は埋めずに「要確認」とし、ドリルを作らない', () => {
    const open = { ...note, sections: [{ ...note.sections[2], numbers: { bars: 8 } }] };
    expect(pendingOf(open)[0].items).toEqual(['BPM', '1拍あたりのノーツ数', '同時押しの平均', '1拍あたりの皿', '終わりの BPM']);
    expect(blueprintOfNote(open)).toBeNull();
    expect(blueprintOfNote(SONG_NOTES.find((n) => n.songId === 'mei')!)).toBeNull();
  });
  it('解説が休憩とした所は、数値があってもドリルに入れない', () => {
    const blueprint = blueprintOfNote(note)!;
    expect(blueprint.hard).toHaveLength(2);
    expect(blueprint.hard.map((h) => h.reasons)).toEqual([['density'], ['sofran']]);
  });
  it('数値がそろえば、密度・同時押し・加速のそろったドリルになる', () => {
    const drill = makeDrill(blueprintOfNote(note)!, 'same', 9);
    const [front, ramp] = drill.parts.map((p) => profileOf(drill.data, p.fromBeat, p.toBeat));
    expect(front.notesPerBeat).toBeCloseTo(5, 0);
    expect(front.sizes.reduce((s, v, i) => s + v * (i + 1), 0)).toBeCloseTo(1.5, 0);
    expect(ramp.tempo).toMatchObject({ bpm: 90, trend: 'up' });
    expect(ramp.tempo.ratios.at(-1)).toBeCloseTo(2);
    expect(analyzeSong(drill.data).sections.length).toBeGreaterThan(0);
  });
  it('平均の鍵数どおりの同時押しの割合を作る', () => {
    for (const mean of [1, 1.4, 2.2, 3]) expect(sizesOf(mean).reduce((s, v, i) => s + v * (i + 1), 0)).toBeCloseTo(mean);
  });
});
