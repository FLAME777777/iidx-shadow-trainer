import { describe, expect, it } from 'vitest';
import { analyzeSong } from '../song/analyzeSong';
import { profileOf } from '../song/blueprint';
import { makeDrill } from '../song/drill';
import { mixOf } from '../song/mix';
import type { Mix } from '../song/mix';
import { STRENGTHS } from '../song/scale';
import { climbShare, closeRunOf, stepsOf, within } from '../song/steps';
import { anchorShare, closingRun, cycleShare, drillPrint, laneRepeats, practiceFor, steadiness, trillMoves } from '../song/songPractice';
import { SONG_NOTES, blueprintOfNote, noteChartId, pendingOf, seedsOfNote, sizesOf } from '../song/songNotes';
import type { SongNote } from '../song/songNotes';

const numbers = { bars: 8, bpm: 180, notesPerBeat: 5, meanSize: 1.5, scratchPerBeat: 0.25 };
const note: SongNote = {
  songId: 'x', title: '架空の曲', artist: '', aliases: [], difficulty: 'ANOTHER', level: 12, noteCount: 1500, bpm: { min: 90, max: 180 }, mainLoad: 'sofran', tags: [],
  sources: [{ url: 'https://example.com/', title: '解説', kind: 'commentary', read: 'full', checkedOn: '2026-12-28' }],
  sections: [
    { role: 'hard', where: '前半', why: '', loads: ['density'], main: ['density'], patterns: { stairs: 'some' }, evidence: [0], numbers },
    { role: 'rest', where: '中盤', why: '', loads: [], main: [], patterns: {}, evidence: [0], numbers },
    { role: 'hard', where: '加速', why: '', loads: ['sofran'], main: ['sofran'], patterns: {}, trend: 'up', gaps: { before: 0, after: 0 }, evidence: [0],
      bands: [{ to: 120, bars: 4, notesPerBeat: 5, meanSize: 1.5, scratchPerBeat: 0.25, jack: false }, { to: 180, bars: 4, notesPerBeat: 5, meanSize: 1.5, scratchPerBeat: 0.25, jack: false }], numbers: { ...numbers, bpm: 90, bpmTo: 180 } },
  ],
};

describe('曲メモ', () => {
  it('収録したメモは、出所を持ち、配置を書いていない', () => {
    expect(new Set(SONG_NOTES.map(noteChartId)).size).toBe(SONG_NOTES.length);
    for (const n of SONG_NOTES) {
      // 機械で解析したものは、解説の代わりに、解析の記録と「要確認」を必ず持つ
      if (n.analysis) expect(n.unconfirmed!.length).toBeGreaterThan(0);
      else expect(n.sources.some((s) => s.kind === 'commentary' && s.read !== 'unread')).toBe(true);
      for (const s of n.sections) {
        expect(s.loads).toEqual(expect.arrayContaining(s.main));
        expect(s.role === 'rest').toBe(s.main.length === 0);
        expect(s.evidence.length).toBeGreaterThan(0);
        for (const e of s.evidence) expect(n.sources[e].read).not.toBe('unread');
        // 鍵盤の番号の並びや、長い引き写しを入れない
        expect(s.why).not.toMatch(/[1-7]{3,}|\d鍵/);
        expect(s.why.length).toBeLessThan(120);
      }
    }
  });
  it('機械で解析した曲は、確かめた Seed だけから、確かめたときと同じドリルができる', () => {
    const measured = SONG_NOTES.filter((n) => n.analysis);
    expect(measured.length).toBeGreaterThan(50);
    for (const n of measured) {
      const seeds = seedsOfNote(n)!;
      const blueprint = blueprintOfNote(n)!;
      for (const s of STRENGTHS) {
        expect(seeds[s].length, n.title).toBeGreaterThanOrEqual(10);
        expect(practiceFor(blueprint, s, seeds[s][0]), n.title).toMatchObject({ passed: true, tries: 1, seed: seeds[s][0] });
      }
      // 作り方を変えたのに確かめ直していなければ、ここで止まる（tools/calibration/songPilot.ts で作り直す）
      expect(drillPrint(blueprint, 'same', seeds.same[0]), n.title).toBe(n.analysis!.print);
      expect(blueprint.hard.length).toBeLessThanOrEqual(4);
    }
  }, 30_000);
  it('作り方の版が変わったら、確かめ直すまで Seed を出さない', () => {
    const old = SONG_NOTES.find((n) => n.analysis)!;
    expect(seedsOfNote({ ...old, analysis: { ...old.analysis!, engine: '0' } })).toEqual({ gentle: [], same: [], hard: [] });
    expect(seedsOfNote(note)).toBeNull();
  });
  it('足りない数値は埋めずに「要確認」とし、ドリルを作らない', () => {
    const open = { ...note, sections: [{ ...note.sections[2], bands: undefined, gaps: undefined, numbers: { bars: 8 } }] };
    expect(pendingOf(open)[0].items).toEqual(['BPM', '1拍あたりのノーツ数', '同時押しの平均', '1拍あたりの皿', '終わりの BPM', '速度帯ごとの中身（どの成分が、どの BPM まで出るか）', '前後の空白の有無']);
    expect(blueprintOfNote(open)).toBeNull();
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

describe('冥のドリル', () => {
  const mei = SONG_NOTES.find((n) => n.songId === 'mei')!;
  const blueprint = blueprintOfNote(mei)!;

  it('要確認が残っていない。回復の区間は入れず、ラスト直前まで4つの難所がそろう', () => {
    expect(pendingOf(mei)).toEqual([]);
    expect(blueprint.hard.map((h) => h.main)).toEqual(['density', 'sofran', 'jack', 'jack']);
    for (const s of STRENGTHS) {
      const practice = practiceFor(blueprint, s, 11);
      expect(practice).toMatchObject({ passed: true, difficulty: null });
      expect(practice.drill.parts.map((p) => p.hard)).toEqual([0, 1, 2, 3]);
    }
  });
  it('中盤は 100 から 200 まで上がり続け、2つの鍵だけが小節ごとに同じリズムを繰り返す', () => {
    for (const seed of [1, 2, 3]) {
      const { data, parts } = makeDrill(blueprint, 'same', seed);
      const from = data.timeline.findLast((t) => t.beat <= parts[1].fromBeat)!.beat;
      const bpms = data.timeline.filter((t) => t.beat >= from && t.beat < parts[1].toBeat).map((t) => Math.round(t.bpm));
      expect([bpms[0], bpms.at(-1)]).toEqual([100, 200]);
      expect(bpms).toEqual([...bpms].sort((a, b) => a - b));
      expect(laneRepeats(data, parts[1].fromBeat + parts[1].bands![0].bars * 4, 7).filter((v) => v >= 0.8)).toHaveLength(2);
      expect(anchorShare(data, parts[2].fromBeat, parts[2].toBeat)).toBeGreaterThan(0.2);
    }
  });
  it('縦連は BPM170 まで。それより速い所と、始まりの BPM100 には出ない', () => {
    for (const strength of STRENGTHS) for (let seed = 1; seed <= 10; seed++) {
      const { data, parts } = makeDrill(blueprint, strength, seed);
      const { fromBeat, toBeat } = parts.find((p) => p.hard === 1)!;
      const speed = data.timeline.findLast((t) => t.beat <= fromBeat)!.bpm / 100;
      for (let bar = fromBeat; bar < toBeat; bar += 4) {
        const bpm = Math.round(data.timeline.findLast((t) => t.beat <= bar + 0.01)!.bpm / speed);
        if (bpm <= 100 || bpm > 170) expect(mixOf(data, bar, bar + 4).jack).toBe(0);
      }
    }
  });
  it('加速の前後に空白を作らない。加速の始まる小節は、元の曲（5小節目）と必ず違う', () => {
    for (const strength of STRENGTHS) for (let seed = 1; seed <= 10; seed++) {
      const { data, parts } = makeDrill(blueprint, strength, seed);
      const { fromBeat, toBeat } = parts.find((p) => p.hard === 1)!;
      for (const edge of [fromBeat, toBeat]) {
        const before = data.notes.findLast((n) => n.t < edge - 0.01)!;
        expect(data.notes.find((n) => n.t >= edge - 0.01)!.t - before.t).toBeLessThanOrEqual(1);
      }
      expect(data.timeline.find((t) => t.beat > fromBeat + 0.01)!.beat - fromBeat).not.toBe(16);
    }
  });
  it('反復する鍵とリズムは、作るたびに変わる', () => {
    const shape = (seed: number) => {
      const { data, parts } = makeDrill(blueprint, 'same', seed);
      return data.notes.filter((n) => n.t >= parts[1].fromBeat && n.t < parts[1].fromBeat + 4).map((n) => `${n.l}@${n.t}`).join();
    };
    expect(new Set([1, 2, 3, 4, 5].map(shape)).size).toBe(5);
  });
  it('ラスト直前に、同じ鍵の16分3連打が2回ある', () => {
    const { data, parts } = makeDrill(blueprint, 'same', 4);
    const own = data.notes.filter((n) => n.t >= parts[3].fromBeat && n.t < parts[3].toBeat);
    const threes = own.filter((n) => [0.25, 0.5].every((d) => own.some((m) => m.l === n.l && Math.abs(m.t - n.t - d) < 0.01)));
    expect(threes.length).toBeGreaterThanOrEqual(2);
  });
  it('どの段階でも、縦連とトリル状の打鍵が、メモより多く混ざらない', () => {
    for (const s of STRENGTHS) {
      const mixes = [1, 2, 3, 4, 5].flatMap((seed) => {
        const { data, parts } = makeDrill(blueprint, s, seed);
        return parts.map((p) => ({ hard: p.hard, ...mixOf(data, p.fromBeat, p.toBeat) }));
      });
      const mean = (hard: number, key: keyof Mix) => {
        const own = mixes.filter((m) => m.hard === hard);
        return own.reduce((sum, m) => sum + m[key], 0) / own.length;
      };
      // 前半は、2連までの微縦連が少しだけ
      expect(mean(0, 'doubles')).toBeGreaterThan(0.1);
      expect(mean(0, 'triples')).toBe(0);
      // 中盤の縦連は 25% ほど。控えめは、それより少ない
      expect(mean(1, 'jack')).toBeLessThan(s === 'gentle' ? 0.24 : 0.3);
      // 後半は8分と階段が主体で、トリル状にならない
      expect(mean(2, 'eighth')).toBeGreaterThan(0.5);
      expect(mean(2, 'stairs')).toBeGreaterThan(0.35);
      for (const hard of [2, 3]) {
        expect(mean(hard, 'trill')).toBeLessThan(0.15);
        expect(mean(hard, 'offSize')).toBeLessThan(1.2);
      }
    }
  });
  it('後半に、8分の3連が2回以上ある', () => {
    const { data, parts } = makeDrill(blueprint, 'same', 4);
    const own = data.notes.filter((n) => n.l > 0 && n.t >= parts[2].fromBeat && n.t < parts[2].toBeat);
    const has = (l: number, t: number) => own.some((m) => m.l === l && Math.abs(m.t - t) < 0.01);
    expect(own.filter((n) => !has(n.l, n.t - 0.5) && has(n.l, n.t + 0.5) && has(n.l, n.t + 1) && !has(n.l, n.t + 1.5)).length).toBeGreaterThanOrEqual(2);
  });
});

describe('The Limbo(L) と CADENZA のドリル', () => {
  const noteOf = (id: string) => SONG_NOTES.find((n) => n.songId === id)!;
  const limbo = blueprintOfNote(noteOf('the-limbo'))!;
  const cadenza = blueprintOfNote(noteOf('cadenza'))!;

  it('3段階とも基準に合格し、メモの区間がすべて入る。ブレイクは入らない', () => {
    for (const [blueprint, count] of [[limbo, 3], [cadenza, 3]] as const) {
      expect(blueprint.hard).toHaveLength(count);
      for (const s of STRENGTHS) {
        const practice = practiceFor(blueprint, s, 23);
        expect(practice.passed).toBe(true);
        expect(new Set(practice.drill.parts.map((p) => p.hard)).size).toBe(count);
      }
    }
  });
  it('CADENZA の中盤は、1小節に8枚以上のジャリが8小節続く。階段は後半にもある', () => {
    for (const s of STRENGTHS) for (let seed = 1; seed <= 5; seed++) {
      const { data, parts } = makeDrill(cadenza, s, seed);
      const [jari, , last] = [0, 1, 2].map((hard) => parts.find((p) => p.hard === hard)!);
      for (let bar = jari.fromBeat; bar < jari.toBeat; bar += 4) expect(data.notes.filter((n) => n.l === 0 && n.t >= bar - 0.01 && n.t < bar + 3.99).length).toBeGreaterThanOrEqual(8);
      expect(climbShare(stepsOf(within(data.notes, last.fromBeat, last.toBeat)).map((x) => x.mask))).toBeGreaterThan(0.12);
    }
  });
  it('どの曲のドリルも、同じ鍵の16分が元より長く続かない。区間のつなぎ目でも続かない', () => {
    for (const n of SONG_NOTES) {
      const blueprint = blueprintOfNote(n)!;
      const caps = blueprint.hard.map((h) => h.closeMax);
      if (caps.some((c) => c === undefined)) continue;
      for (const s of STRENGTHS) expect(closeRunOf(makeDrill(blueprint, s, seedsOfNote(n)?.[s][0] ?? 1).data.notes), n.title).toBeLessThanOrEqual(Math.max(...(caps as number[])));
    }
  });
  it('n/a のソフランは、元と同じ順に並び、いちばん速い所まで上がる', () => {
    const n = SONG_NOTES.find((x) => x.title === 'n/a')!;
    const { data, parts } = makeDrill(blueprintOfNote(n)!, 'same', seedsOfNote(n)!.same[0]);
    const part = parts.find((p) => p.bands)!;
    const first = data.timeline.findLast((t) => t.beat <= part.fromBeat)!.bpm;
    const ratios = data.timeline.filter((t) => t.beat > part.fromBeat && t.beat < part.toBeat).map((t) => t.bpm / first);
    // 半分に落ち、戻ってから、少しずつ1.5倍まで上がる
    expect(ratios.length).toBeGreaterThan(8);
    expect(ratios[0]).toBeCloseTo(0.5, 2);
    expect(ratios[1]).toBeCloseTo(1, 2);
    expect(ratios.at(-1)).toBeCloseTo(1.5, 2);
    expect(ratios).toEqual([...ratios].sort((a, b) => a - b));
  });
  it('皿は2小節の周期で同じリズムを繰り返し、そのリズムは作るたびに変わる', () => {
    const rhythm = (seed: number) => {
      const { data, parts } = makeDrill(limbo, 'same', seed);
      expect(cycleShare(data, parts[0].fromBeat, 6, 2)).toBe(1);
      return data.notes.filter((n) => n.l === 0 && n.t >= parts[0].fromBeat && n.t < parts[0].fromBeat + 8).map((n) => n.t).join();
    };
    expect(new Set([1, 2, 3, 4, 5, 6].map(rhythm)).size).toBeGreaterThan(2);
  });
  it('32分のトリルが隣の鍵へ3回移る。移るまでの打数は、同じ数が続かない', () => {
    const { movingTrill } = limbo.hard[1].figures!;
    for (let seed = 1; seed <= 10; seed++) {
      const { data, parts } = makeDrill(limbo, 'same', seed);
      const { fromBeat, toBeat } = parts.find((p) => p.hard === 1)!;
      expect(trillMoves(data, fromBeat, toBeat, movingTrill!)).toBe(4);
      // 2つの鍵の離れ方は、メモで許したものだけ
      const fast = data.notes.filter((n) => n.t >= fromBeat && n.t < toBeat && n.l > 0).sort((a, b) => a.t - b.t);
      const apart = fast.slice(1).flatMap((n, i) => (Math.abs(n.t - fast[i].t - 0.125) < 0.001 ? [Math.abs(n.l - fast[i].l)] : []));
      expect(apart.filter((d) => movingTrill!.apart.includes(d)).length).toBeGreaterThanOrEqual(12);
      const runs: number[] = [];
      const own = fast.filter((n, i) => [fast[i - 1], fast[i + 1]].some((m) => m && Math.abs(Math.abs(m.t - n.t) - 0.125) < 0.001));
      for (let i = 0; i + 1 < own.length; i += 2) {
        if (i > 0 && own[i].l === own[i - 2].l) runs[runs.length - 1] += 2;
        else runs.push(2);
      }
      expect(runs.slice(1).every((r, i) => r !== runs[i])).toBe(true);
    }
  });
  it('ラストの終わりにだけ、24分の階段が1回ある', () => {
    const { closingStairs } = limbo.hard[2].figures!;
    for (let seed = 1; seed <= 10; seed++) {
      const { data, parts } = makeDrill(limbo, 'same', seed);
      for (const p of parts.filter((x) => x.hard === 2)) {
        expect(closingRun(data, p.toBeat, closingStairs!)).toBe(6);
        expect(mixOf(data, p.fromBeat, p.toBeat - 4).finer).toBe(0);
      }
    }
  });
  it('CADENZA は、薄い小節がないまま続く', () => {
    for (const seed of [1, 2, 3]) {
      const { data, parts } = makeDrill(cadenza, 'same', seed);
      for (const p of parts) expect(steadiness(data, p.fromBeat, p.toBeat)).toBeGreaterThan(0.55);
    }
  });
});
