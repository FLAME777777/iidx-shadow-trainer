import { describe, expect, it } from 'vitest';
import { addCourseResult, allowedPlacement, constraintText, courseKey, courseResult, courseWindows, coursesOf } from '../course';
import type { Course, CourseLink, StageScore } from '../course';
import { chartFromNotes } from '../chartFromNotes';
import { JUDGE_TIMINGS, JudgeEngine } from '../judge';
import { DEFAULT_GENERATOR_CONFIG, DEFAULT_PLAY_SETTINGS } from '../share';
import { PlaySession } from '../playSession';
import { verifyReplay } from '../replay';
import { bmsRuns } from '../runStore';
import type { RunBundle } from '../runTypes';
import type { ChartNote, InputEdgeKind } from '../types';
import { courseEntries, foldersAt, ownedRows, parentOf, placeKey } from '../bms/selectTree';
import { needsUpdate } from '../bms/tableStore';

const md5 = (c: string) => c.repeat(32);
const four = [md5('a'), md5('b'), md5('c'), md5('d')];

describe('難易度表の段位コースを読む（DAN-001）', () => {
  it('course は入れ子でも平らでも読め、charts の書き方も読める', () => {
    const row = { name: '初段', constraint: ['grade_mirror', 'gauge_lr2'], trophy: [{ name: 'goldmedal', missrate: 2.5, scorerate: 85 }], md5: four };
    const nested = coursesOf({ course: [[row], [{ name: '二段', charts: [{ sha256: 'e'.repeat(64), title: '曲' }] }]] });
    expect(nested.map((c) => [c.name, c.charts.length])).toEqual([['初段', 4], ['二段', 1]]);
    expect(coursesOf({ course: [row] })[0]).toEqual(nested[0]);
    expect(nested[0].trophies).toEqual([{ name: 'goldmedal', missrate: 2.5, scorerate: 85 }]);
  });
  it('古い grade も読む。曲の分からないコースや、形の違うものは入れない', () => {
    expect(coursesOf({ grade: [{ name: '初段', md5: four, style: 'x' }] })[0].constraints).toEqual(['grade_mirror']);
    for (const bad of [null, [], { course: 'x' }, { course: [{ name: '', md5: four }] }, { course: [{ name: 'x', md5: ['zz'] }] }, { course: [{ name: 'x' }] }]) expect(coursesOf(bad)).toEqual([]);
  });
  it('段位を読む前の版が保存した表は、その日のうちでも読み直す', () => {
    expect(needsUpdate({ source: 'https://example.com/', fetchedAt: 100 }, 101)).toBe(true);
    expect(needsUpdate({ source: 'https://example.com/', fetchedAt: 100, courses: [] }, 101)).toBe(false);
  });
});

describe('段位の制約（DAN-004）', () => {
  it('使えない配置は正規になる', () => {
    expect(allowedPlacement({ constraints: ['grade'] }, 'mirror')).toBe('regular');
    expect(allowedPlacement({ constraints: ['grade_mirror'] }, 'mirror')).toBe('mirror');
    expect(allowedPlacement({ constraints: ['grade_mirror'] }, 'random')).toBe('regular');
    expect(allowedPlacement({ constraints: ['grade_random'] }, 'random')).toBe('random');
    expect(constraintText({ constraints: ['grade_mirror', 'no_speed'] })).toBe('正規・ミラー・ハイスピード変更なし');
  });
  it('GOOD なしでは、GOOD の幅が BAD になる', () => {
    const w = courseWindows(JUDGE_TIMINGS.normal, ['no_good']).tap;
    expect([w.GREAT, w.GOOD, w.BAD]).toEqual([33.33, 33.33, 150]);
    expect(courseWindows(JUDGE_TIMINGS.normal, ['no_great']).tap.GOOD).toBe(16.67);
    expect(courseWindows(JUDGE_TIMINGS.normal, [])).toEqual(JUDGE_TIMINGS.normal);
  });
});

const notes = (n: number): ChartNote[] => Array.from({ length: n }, (_, i) => ({ id: i, t: 4 + i, l: 1 + (i % 7), type: 0, timeMs: 1000 + i * 300 }) as ChartNote);
const playAll = (judge: JudgeEngine, list: readonly ChartNote[], hit: (i: number) => boolean) => {
  list.forEach((n, i) => hit(i) && judge.handleInput(n.l, 'press', n.timeMs, 0));
  judge.update(1e6, 0);
};

describe('段位のゲージ（DAN-002）と引き継ぎ（DAN-003）', () => {
  it('見逃しは3%、32%未満では6割。2%を切ると終わる', () => {
    const judge = new JudgeEngine();
    const list = notes(60);
    judge.reset(list, 'class');
    expect(judge.getSnapshot().gauge).toBe(100);
    playAll(judge, list.slice(0, 0), () => false);
    const s = judge.getSnapshot();
    // 100 から 3 ずつ 23回で 31、そこから 1.8 ずつ 17回で 0.4 → 0
    expect([s.gaugeDead, s.gaugeDeadAtMs]).toEqual([true, list[39].timeMs]);
  });
  it('曲Aの終わりのゲージとコンボで、曲Bが始まる。切れるまでコンボが続いて見える', () => {
    const a = new JudgeEngine();
    const list = notes(20);
    a.reset(list, 'class');
    playAll(a, list, (i) => i !== 9);
    const end = a.getSnapshot();
    expect(end.gauge).toBeCloseTo(100 - 3 + 10 * 0.1);
    expect(a.linked).toEqual({ combo: 10, longest: 10 });
    const b = new JudgeEngine();
    b.reset(list, 'class');
    b.carry(end.gauge, a.linked.combo);
    expect(b.getSnapshot().gauge).toBeCloseTo(98);
    b.handleInput(list[0].l, 'press', list[0].timeMs, 0);
    expect(b.getSnapshot().lastFeedback?.combo).toBe(11);
    expect(b.getSnapshot().maxCombo).toBe(1);
    b.update(1e6, 0);
    expect(b.linked).toEqual({ combo: 0, longest: 11 });
  });

  const session = (link: CourseLink | null, last: number) => {
    const saved: RunBundle[] = [];
    const s = new PlaySession(() => ({ settings: { ...DEFAULT_PLAY_SETTINGS, gaugeType: 'hard' }, rate: 1, gamepadId: null, estimatedHz: 60, appVersion: 't' }), (b) => saved.push(b));
    const list = notes(20);
    const chart = { ...chartFromNotes({ config: DEFAULT_GENERATOR_CONFIG, leadInBeats: 4, bpmTimeline: [{ beat: 0, bpm: 200, timeMs: 0 }] as never, notes: list }), source: { kind: 'bms' as const, md5: md5('a'), title: 'A', artist: '', level: '1' } };
    s.setCourse(link);
    s.loadChart(chart, 'regular', 1, 'hard');
    s.resume(0);
    const list2 = chart.notes;
    for (const n of list2.slice(0, last)) for (const kind of ['press', 'release'] as InputEdgeKind[]) s.input({ lane: n.l, kind, source: 'keyboard', chartMs: n.timeMs + (kind === 'press' ? 0 : 40), perfMs: 0, quantMs: 0 }, true);
    s.finish('end', 1e6, 0);
    return { s, bundle: saved.at(-1)! };
  };
  it('記録に引き継いだ値が残り、再生しても同じ成績になる。曲ごとの成績には数えない', () => {
    const { bundle } = session({ name: '初段', stage: 1, stages: 4, gauge: 50, combo: 7, constraints: ['no_good'] }, 15);
    expect(bundle.record.initialGaugeType).toBe('class');
    expect(bundle.record.course).toMatchObject({ gauge: 50, combo: 7 });
    expect(bundle.record.judgeTiming?.windows.tap.GOOD).toBe(33.33);
    expect(bundle.record.digest.gauge).toBeCloseTo(50 + 1.5 - 15);
    expect(verifyReplay(bundle).matches).toBe(true);
    expect(bmsRuns([bundle.record])).toEqual([]);
  });
  it('段位をやめた後は、選んでいたゲージに戻る', () => {
    const { bundle } = session(null, 20);
    expect([bundle.record.initialGaugeType, bundle.record.course]).toEqual(['hard', undefined]);
    expect(bmsRuns([bundle.record])).toHaveLength(1);
  });
});

describe('コースの成績（DAN-005）', () => {
  const course: Course = { name: '初段', constraints: ['grade_mirror'], charts: four.map((m) => ({ md5: m, sha256: '' })), trophies: [{ name: 'silvermedal', missrate: 5, scorerate: 70 }, { name: 'goldmedal', missrate: 2.5, scorerate: 85 }] };
  const stage = (over: Partial<StageScore> = {}): StageScore => ({ title: '', exScore: 160, maxEx: 200, bp: 3, gauge: 80, maxCombo: 50, passed: true, ...over });
  it('全部通れば合格で、条件を満たしたメダルが付く', () => {
    const r = courseResult(course, [stage(), stage(), stage({ maxCombo: 120 }), stage()], 0, 1);
    expect(r).toMatchObject({ passed: true, exScore: 640, maxEx: 800, bp: 12, maxCombo: 120, trophies: ['silvermedal'] });
  });
  it('途中で終わると不合格で、残りの曲のノーツは BP に入る', () => {
    const r = courseResult(course, [stage(), stage({ passed: false })], 400, 1);
    expect(r).toMatchObject({ passed: false, maxEx: 800, bp: 206, trophies: [] });
  });
  it('一度合格したら、その後の不合格では消えない', () => {
    const won = addCourseResult(undefined, courseResult(course, Array.from({ length: 4 }, () => stage()), 0, 5));
    const next = addCourseResult(won, courseResult(course, [stage({ passed: false, exScore: 10 })], 600, 9));
    expect(next).toMatchObject({ passed: true, passedAt: 5, bestEx: 640, minBp: 12, plays: 2, lastAt: 9 });
  });
  it('鍵は、コースの名前が変わっても同じ', () => {
    expect(courseKey(course)).toBe(courseKey({ ...course, name: 'x' } as Course));
  });
});

describe('選曲の階層（SEL-001）', () => {
  const entry = (level: string, c: string) => ({ level, title: `曲${c}`, artist: '', md5: md5(c), sha256: '', url: 'http://example.com/', urlDiff: '' });
  const table = { source: 's', name: '表', symbol: '▼', levels: ['1', '2'], entries: [entry('1', 'a'), entry('2', 'b'), entry('2', 'c')], courses: coursesOf({ course: [{ name: '初段', md5: four }] }) };
  it('表の中は、段位コース → レベル → すべて の順に並ぶ', () => {
    expect(foldersAt({ kind: 'table', source: 's' }, [table], 0, 0, () => 0)!.map((n) => [n.label, n.count])).toEqual([['表 段位コース', 1], ['▼1', 1], ['▼2', 2], ['すべてのレベル', 3]]);
    expect(foldersAt({ kind: 'dan' }, [table, { ...table, courses: [] }], 0, 0, () => 0)).toHaveLength(1);
    expect(foldersAt({ kind: 'owned' }, [table], 0, 0, () => 0)).toBeNull();
  });
  it('戻ると1つ上へ。いちばん上では動かない', () => {
    const root = { kind: 'root' } as const;
    const up = (p: Parameters<typeof parentOf>[0]) => parentOf(p, root);
    expect(up(root)).toBeNull();
    expect(up({ kind: 'level', source: 's', level: '1' })).toEqual({ kind: 'table', source: 's' });
    expect(up({ kind: 'table', source: 's' })).toEqual(root);
    expect(parentOf({ kind: 'courses', source: 's' }, { kind: 'dan' })).toEqual({ kind: 'dan' });
    expect(placeKey({ kind: 'table', source: 's' })).not.toBe(placeKey({ kind: 'courses', source: 's' }));
  });
  it('コースの曲名と入手先は、読み込んである表から補う', () => {
    expect(courseEntries(table.courses[0], [table]).map((e) => [e.level, e.title, e.url !== ''])).toEqual([['▼1', '曲a', true], ['▼2', '曲b', true], ['▼2', '曲c', true], ['', '（曲名の分からない譜面）', false]]);
    expect(ownedRows([])).toEqual([]);
  });
});
