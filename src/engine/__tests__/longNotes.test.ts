import { describe, expect, it } from 'vitest';
import { computeChartHash } from '../chartHash';
import { validateChart } from '../chartValidator';
import { appendInfiniteMeasures, createPlacementProcessor, generateChart } from '../generator';
import { JudgeEngine } from '../judge';
import { countLongNotes } from '../longNotes';
import { DEFAULT_GENERATOR_CONFIG, sanitizeGeneratorConfig } from '../share';
import { configForTraits } from '../traitGenerator';
import type { TraitTag } from '../chartTraits';
import type { ChartNote, DifficultyLevel, GeneratorConfig, PlacementOption } from '../types';

const LEVELS: DifficultyLevel[] = [1, 5, 9, 12, 16];
const make = (tags: TraitTag[], level: DifficultyLevel, patch: Partial<GeneratorConfig> = {}) =>
  configForTraits({ ...DEFAULT_GENERATOR_CONFIG, ...patch }, level, tags);
const held = (notes: readonly ChartNote[]) => notes.filter((n) => n.l === 0 && n.type === 1);

describe('BSS・MSS・HCN の生成', () => {
  it('CN・皿・連皿の譜面に、どのレベルでも BSS か MSS が出て、狙った傾向も保つ', () => {
    for (const tags of [['cn'], ['scratch'], ['rensara'], ['cn', 'scratch'], ['cn', 'rensara']] as TraitTag[][])
      for (const level of LEVELS) {
        const { config, missing } = make(tags, level);
        const chart = generateChart(config);
        const name = `${tags.join('+')} Lv${level}`;
        expect(missing, name).toEqual([]);
        expect(held(chart.notes).length, name).toBeGreaterThan(0);
        expect(validateChart(chart), name).toEqual([]);
      }
    const multi = [1, 2, 3].flatMap((seed) => held(generateChart(make(['cn'], 12, { seed }).config).notes));
    expect(multi.some((n) => (n.mss ?? 0) >= 1)).toBe(true);
    expect(multi.some((n) => n.mss === undefined)).toBe(true);
  });

  it('32小節あれば BSS と MSS の両方が出る。CN の譜面は Lv.11 から', () => {
    for (const tags of [['cn'], ['scratch'], ['rensara']] as TraitTag[][])
      for (const level of LEVELS.filter((lv) => tags[0] !== 'cn' || lv >= 11))
        for (const seed of [1, 2, 3, 4]) {
          const counts = countLongNotes(generateChart(make(tags, level, { seed, measures: 32 }).config).notes);
          expect(counts.bss, `${tags} Lv${level} seed${seed} BSS`).toBeGreaterThan(0);
          expect(counts.mss, `${tags} Lv${level} seed${seed} MSS`).toBeGreaterThan(0);
        }
  });

  it('MSS の区間はすき間なくつながり、回している間の鍵盤は片手で押せる数に収まる', () => {
    for (const level of LEVELS)
      for (const seed of [1, 2, 3]) {
        const { notes } = generateChart(make(['cn'], level, { seed }).config);
        const scratches = notes.filter((n) => n.l === 0);
        scratches.forEach((n, i) => {
          if (n.mss) {
            expect(scratches[i - 1].endTimeMs).toBe(n.timeMs);
            expect(scratches[i - 1].mss).toBe(n.mss - 1);
          } else if (i > 0) {
            expect(n.timeMs - (scratches[i - 1].endTimeMs ?? scratches[i - 1].timeMs)).toBeGreaterThan(100);
          }
        });
        for (const s of held(notes))
          for (const at of notes.filter((n) => n.l && n.timeMs >= s.timeMs && n.timeMs < s.endTimeMs!)) {
            const down = notes.filter(
              (n) =>
                n.l && (Math.abs(n.timeMs - at.timeMs) < 0.5 || (n.timeMs < at.timeMs && (n.endTimeMs ?? 0) > at.timeMs + 1))
            );
            expect(down.length).toBeLessThanOrEqual(3);
          }
      }
  });

  it('なしにでき、HCN は選んだときだけ出る', () => {
    const cn = (level: DifficultyLevel, patch: Partial<GeneratorConfig>) =>
      generateChart(make(['cn'], level, patch).config).notes.filter((n) => n.type === 1);
    const kinds = (notes: readonly ChartNote[]) => [...new Set(held(notes).map((n) => (n.mss === undefined ? 'bss' : 'mss')))];
    expect(kinds(cn(12, { bss: 'off', mss: 'off' }))).toEqual([]);
    expect(kinds(cn(12, { bss: 'off' }))).toEqual(['mss']);
    expect(kinds(cn(12, { mss: 'off' }))).toEqual(['bss']);
    expect(cn(12, {}).some((n) => n.hell)).toBe(false);
    for (const level of [1, 12] as const)
      expect(cn(level, { hcn: 'all' }).every((n) => n.hell || n.mss !== undefined)).toBe(true);
    const some = cn(12, { hcn: 'some' });
    const share = some.filter((n) => n.hell).length / some.length;
    expect(share).toBeGreaterThan(0.15);
    expect(share).toBeLessThan(0.55);
  });

  it('配置オプションと無限モードでも、長押しに別の皿が重ならない', () => {
    const { config } = make(['cn'], 12, { hcn: 'some' });
    for (const placement of ['s-random', 'all-scratch', 'alt-mirror', 'no-scratch'] as PlacementOption[]) {
      const chart = generateChart(config);
      const { process } = createPlacementProcessor(placement, 1, 40, chart.leadInBeats, config);
      const scratches = process(chart.notes).filter((n) => n.l === 0);
      for (let i = 1; i < scratches.length; i++)
        expect(scratches[i].timeMs, placement).toBeGreaterThanOrEqual(
          (scratches[i - 1].endTimeMs ?? scratches[i - 1].timeMs) - 0.5
        );
    }
    const infinite = generateChart({ ...config, infinite: true });
    const before = held(infinite.notes).length;
    appendInfiniteMeasures(infinite, 16);
    appendInfiniteMeasures(infinite, 16);
    expect(validateChart(infinite)).toEqual([]);
    expect(held(infinite.notes).length).toBeGreaterThan(before);
  });

  it('設定は共有コードの読み込みで残り、照合用の値は長押しの種類で変わる', () => {
    const config = sanitizeGeneratorConfig({ ...DEFAULT_GENERATOR_CONFIG, hcn: 'some', longScratch: 'off' });
    // 以前の「BSS・MSS なし」は、両方なしとして読む
    expect(config).toMatchObject({ hcn: 'some', bss: 'off', mss: 'off' });
    expect(config).not.toHaveProperty('longScratch');
    expect(sanitizeGeneratorConfig({ ...DEFAULT_GENERATOR_CONFIG, hcn: 'x' })).not.toHaveProperty('hcn');
    const note: ChartNote = { id: 1, t: 4, timeMs: 2000, l: 1, type: 1, end: 6, endTimeMs: 3000 };
    const hash = (n: ChartNote) => computeChartHash({ leadInBeats: 4, bpmTimeline: [], notes: [n] });
    expect(new Set([hash(note), hash({ ...note, hell: true }), hash({ ...note, mss: 0 })]).size).toBe(3);
  });
});

const long = (id: number, l: number, from: number, to: number, extra: Partial<ChartNote> = {}): ChartNote => ({
  id, l, type: 1, t: from / 500, timeMs: from, end: to / 500, endTimeMs: to, ...extra,
});
const start = (notes: ChartNote[]) => {
  const judge = new JudgeEngine();
  judge.reset(notes, 'normal');
  return judge;
};
const summary = (judge: JudgeEngine) =>
  judge.getRecords().filter((r) => !r.isEmptyPoor).map((r) => `${r.noteId}:${r.phase}:${r.judge}`);

describe('皿の長押しの判定', () => {
  it('BSS は、終点で逆に回しても止めても取れ、途中で返すと切れて戻れない', () => {
    for (const end of ['press', 'release'] as const) {
      const judge = start([long(1, 0, 1000, 2000)]);
      judge.handleInput(0, 'press', 1000, 0);
      expect(judge.getSnapshot().holdingNoteIds.has(1)).toBe(true);
      judge.handleInput(0, end, 2000, 0);
      expect(summary(judge)).toEqual(['1:cn-head:PGREAT', '1:cn-tail:PGREAT']);
    }
    const judge = start([long(1, 0, 1000, 2000)]);
    judge.handleInput(0, 'press', 1000, 0);
    judge.handleInput(0, 'press', 1500, 0);
    judge.handleInput(0, 'press', 1700, 0);
    judge.update(3000, 0);
    expect(summary(judge)).toEqual(['1:cn-head:PGREAT', '1:cn-tail:POOR']);
    expect(judge.getSnapshot().combo).toBe(0);
  });

  it('MSS は、逆回転1回で中間点の2つを判定し、途中で切れても次の区間から戻れる', () => {
    const notes = [
      long(1, 0, 1000, 1500, { mss: 0 }), long(2, 0, 1500, 2000, { mss: 1 }), long(3, 0, 2000, 2500, { mss: 2 }),
    ];
    const judge = start(notes);
    for (const t of [1000, 1500, 2000, 2500]) judge.handleInput(0, 'press', t, 0);
    expect(judge.getSnapshot()).toMatchObject({ exScore: 12, combo: 6, totalJudgements: 6 });

    const broken = start(notes);
    broken.handleInput(0, 'press', 1000, 0);
    broken.handleInput(0, 'release', 1250, 0);
    broken.handleInput(0, 'press', 1500, 0);
    broken.handleInput(0, 'press', 2000, 0);
    broken.handleInput(0, 'release', 2500, 0);
    expect(broken.getSnapshot()).toMatchObject({ exScore: 10, combo: 4 });
    expect(broken.getSnapshot().counts.POOR).toBe(1);
  });
});

describe('HCN の判定', () => {
  const notes = [long(1, 1, 1000, 5000, { hell: true })];

  it('押している間はゲージが増え、離すと減り続け、押し直すとゲージだけ戻る', () => {
    const judge = start(notes);
    const gauge = () => judge.getSnapshot().gauge;
    judge.handleInput(1, 'press', 1000, 0);
    const first = gauge();
    judge.update(2000, 0);
    const high = gauge();
    expect(high).toBeGreaterThan(first);

    judge.handleInput(1, 'release', 2010, 0);
    expect(judge.getSnapshot()).toMatchObject({ combo: 0 });
    expect(judge.getSnapshot().failedCnIds.has(1)).toBe(true);
    judge.update(3000, 0);
    const low = gauge();
    expect(low).toBeLessThan(high);
    expect(judge.getSnapshot().lastFeedback?.judge).toBe('POOR');
    expect(judge.getSnapshot().counts.emptyPoor).toBe(7);

    judge.handleInput(1, 'press', 3010, 0);
    expect(judge.getSnapshot().holdingNoteIds.has(1)).toBe(true);
    judge.update(4000, 0);
    expect(gauge()).toBeGreaterThan(low);
    judge.handleInput(1, 'release', 5000, 0);
    judge.update(6000, 0);
    expect(judge.getSnapshot()).toMatchObject({ combo: 0, exScore: 2 });
    expect(judge.getSnapshot().holdingNoteIds.size).toBe(0);
    expect(summary(judge)).toEqual(['1:cn-head:PGREAT', '1:cn-tail:POOR']);
  });

  it('最後まで押せば CN と同じ2回の判定になり、普通の CN はゲージが動き続けない', () => {
    const judge = start(notes);
    judge.handleInput(1, 'press', 1000, 0);
    judge.handleInput(1, 'release', 5000, 0);
    expect(judge.getSnapshot()).toMatchObject({ combo: 2, exScore: 4 });
    judge.update(6000, 0);
    expect(judge.getSnapshot().counts.emptyPoor).toBe(0);

    const plain = start([long(1, 1, 1000, 5000)]);
    plain.handleInput(1, 'press', 1000, 0);
    const before = plain.getSnapshot().gauge;
    plain.update(4000, 0);
    expect(plain.getSnapshot().gauge).toBe(before);
    plain.handleInput(1, 'release', 4000, 0);
    plain.handleInput(1, 'press', 4200, 0);
    expect(plain.getSnapshot().holdingNoteIds.size).toBe(0);
  });

  it('始点を逃しても途中から押せて、刻み方を変えても結果は同じ', () => {
    const run = (step: number) => {
      const judge = start([...notes, long(2, 0, 1200, 3200, { hell: true })]);
      const inputs: [number, number, 'press' | 'release'][] = [
        [1190, 0, 'press'], [1800, 0, 'press'], [2300, 1, 'press'], [2600, 0, 'release'], [3900, 1, 'release'],
      ];
      let i = 0;
      for (let t = 0; t <= 6000; t += step) {
        while (i < inputs.length && inputs[i][0] <= t) {
          const [at, lane, kind] = inputs[i++];
          judge.handleInput(lane, kind, at, 0);
        }
        judge.update(t, 0);
      }
      judge.update(6000, 0);
      return { records: judge.getRecords(), gauge: judge.getSnapshot().gauge, history: judge.getGaugeHistory() };
    };
    expect(run(7)).toEqual(run(6000));
  });
});
