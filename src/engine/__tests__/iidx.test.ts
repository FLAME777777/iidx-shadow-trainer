import { describe, expect, it } from 'vitest';
import { diagnose } from '../ability/diagnosis';
import { recommendFifty } from '../ability/folders';
import { makePractice } from '../ability/practice';
import { lampRank } from '../bms/bmsPlay';
import { parseCsv } from '../iidx/csv';
import { iidxFeatures, iidxLabel, predictIidx } from '../iidx/iidxDifficulty';
import { buildIidxProfile, playsOf } from '../iidx/iidxProfile';
import { radarFinder, readRadarCsv } from '../iidx/radarCsv';
import { IIDX_DIFFICULTIES, readScoreCsv } from '../iidx/scoreCsv';
import type { IidxScore, IidxSnapshot } from '../iidx/scoreCsv';

const encode = (text: string) => new TextEncoder().encode(text);
const FIELDS = ['難易度', 'スコア', 'PGreat', 'Great', 'ミスカウント', 'クリアタイプ', 'DJ LEVEL'];
const HEAD = ['バージョン', 'タイトル', 'ジャンル', 'アーティスト', 'プレー回数', ...IIDX_DIFFICULTIES.flatMap((d) => FIELDS.map((f) => `${d} ${f}`)), '最終プレー日時'];
const NONE = '0,0,0,0,---,NO PLAY,---';
const song = (title: string, another: string, time = '2030-05-01 21:30', work = 'WORK B') =>
  [work, title, 'GENRE', 'ARTIST', '3', NONE, NONE, NONE, another, NONE, time].join(',');
const csv = (...rows: string[]) => encode(`\uFEFF${[HEAD.join(','), ...rows].join('\r\n')}\r\n`);

describe('CSV の読み取り', () => {
  it('引用符・カンマ・改行の入った値を、行番号つきで読む', () => {
    expect(parseCsv('\uFEFFa,"b,""c"""\r\n"x\ny",z\nlast,1')).toEqual([
      { line: 1, cells: ['a', 'b,"c"'] },
      { line: 2, cells: ['x\ny', 'z'] },
      { line: 4, cells: ['last', '1'] },
    ]);
  });

  it('遊んだ譜面には日時が付き、引き継いだだけのランプには付かない', () => {
    const { snapshot, songs, failed } = readScoreCsv(csv(
      song('Alpha', '11,2000,900,200,12,HARD CLEAR,AA'),
      song('Beta', '12,0,0,0,---,EASY CLEAR,---', '2030-04-01 05:00'),
      song('Gamma', '10,0,0,0,---,NO PLAY,---', '2030-04-01 05:00')
    ));
    expect([songs, failed.length, snapshot.work]).toEqual([3, 0, 'WORK B']);
    expect(snapshot.takenAt).toBe(Date.UTC(2030, 4, 1, 12, 30));
    expect(snapshot.scores.map((s) => [s.title, s.difficulty, s.level, s.lamp, s.exScore, s.miss, s.playedAt])).toEqual([
      ['Alpha', 'ANOTHER', 11, 'HARD', 2000, 12, Date.UTC(2030, 4, 1, 12, 30)],
      ['Beta', 'ANOTHER', 12, 'EASY', null, null, null],
      ['Gamma', 'ANOTHER', 10, 'NO PLAY', null, null, null],
    ]);
  });

  it('読めない行は飛ばし、行番号と理由を返す', () => {
    const { songs, failed } = readScoreCsv(csv(
      song('Alpha', '11,2000,900,200,12,HARD CLEAR,AA'),
      song('Beta', '11,2000,900,200,12,SUPER CLEAR,AA'),
      'WORK B,Gamma,too,short',
      song('Delta', '11,20x0,900,200,12,CLEAR,AA')
    ));
    expect(songs).toBe(1);
    expect(failed.map((f) => [f.line, f.title])).toEqual([[3, 'Beta'], [4, 'Gamma'], [5, 'Delta']]);
    expect(failed[0].reason).toContain('SUPER CLEAR');
  });

  it('別の CSV は、何が違うかを伝えて断る', () => {
    expect(() => readScoreCsv(encode('a,b\n1,2'))).toThrow('スコアデータではない');
    expect(() => readRadarCsv(encode('a,b\n1,2'))).toThrow('レーダー値の一覧ではない');
  });
});

const RADAR_HEAD = 'title,source_version,play_style,difficulty,level,note_count,bpm,notes,chord,peak,charge,scratch,soflan';
const radarCsv = (...rows: string[]) => encode([RADAR_HEAD, ...rows].join('\n'));

describe('レーダー値の一覧', () => {
  const { rows, skipped } = readRadarCsv(radarCsv(
    'Café “Night”,W,SP,ANOTHER,11,1200,150,100,80,95,0,40,0',
    'Same!,W,SP,ANOTHER,11,1200,150,100,80,95,0,40,0',
    'Same?,W,SP,ANOTHER,12,1500,150,130,80,95,0,40,0',
    'Empty,W,SP,ANOTHER,11,1200,150,,,,,,',
    'Double,W,DP,ANOTHER,11,1200,150,100,80,95,0,40,0'
  ));
  const find = radarFinder(rows);

  it('SP の値のある行だけを読む', () => {
    expect([rows.length, skipped]).toEqual([3, 1]);
    expect(rows[0].radar).toEqual({ NOTES: 100, PEAK: 95, SCRATCH: 40, SOFRAN: 0, CHARGE: 0, CHORD: 80 });
    expect(() => readRadarCsv(radarCsv('Double,W,DP,ANOTHER,11,1200,150,100,80,95,0,40,0'))).toThrow('DP');
  });

  it('表記の違いをならして見つけ、紛らわしいときはレベルで決める', () => {
    expect(find('Cafe "Night"', 'ANOTHER', 11)?.title).toBe('Café “Night”');
    expect(find('SAME', 'ANOTHER', 12)?.title).toBe('Same?');
    expect(find('SAME', 'ANOTHER', 10)).toBeNull();
    expect(find('Cafe "Night"', 'HYPER', 11)).toBeNull();
  });
});

const row = (title: string, lamp: IidxScore['lamp'], playedAt: number | null, level = 12): IidxScore => ({
  title, artist: '', difficulty: 'ANOTHER', level, lamp, exScore: playedAt === null ? null : 2000, miss: playedAt === null ? null : 10, playedAt,
});
const DAY = 86_400_000;
const NOW = Date.UTC(2030, 5, 1);
const snapshot = (work: string, takenAt: number, scores: IidxScore[]): IidxSnapshot => ({ id: `${work}|${takenAt}`, work, takenAt, scores });

describe('いつの記録か', () => {
  it('前の CSV で持っていたランプは、新しい作品で遊んでも、そのとき取ったことにしない', () => {
    const plays = playsOf([
      snapshot('B', NOW, [row('x', 'HARD', NOW - DAY), row('y', 'EX-HARD', NOW - DAY), row('z', 'CLEAR', null)]),
      snapshot('A', NOW - 300 * DAY, [row('x', 'HARD', NOW - 310 * DAY), row('y', 'CLEAR', NOW - 310 * DAY), row('z', 'CLEAR', NOW - 310 * DAY)]),
    ]);
    expect(plays.get('x|ANOTHER')!.map((p) => [p.lamp, p.held])).toEqual([['HARD', undefined], ['HARD', 'HARD']]);
    expect(plays.get('y|ANOTHER')!.map((p) => [p.lamp, p.held])).toEqual([['CLEAR', undefined], ['EX-HARD', 'CLEAR']]);
    // 引き継いだだけの同じランプは、二重に数えない
    expect(plays.get('z|ANOTHER')).toHaveLength(1);
  });

  it('成功は、最初に取ったときの日付で数える', () => {
    const { observations } = buildIidxProfile({
      snapshots: [snapshot('A', NOW - 300 * DAY, [row('x', 'HARD', NOW - 310 * DAY)]), snapshot('B', NOW, [row('x', 'HARD', NOW - DAY)])],
      radars: [], now: NOW,
    });
    expect(observations.filter((o) => o.cleared && o.lamp === 'HARD').map((o) => o.playedAt)).toEqual([NOW - 310 * DAY]);
  });

  it('引き継いだだけのランプは、日時のない記録になる', () => {
    const { observations } = buildIidxProfile({ snapshots: [snapshot('B', NOW, [row('x', 'HARD', null)])], radars: [], now: NOW });
    expect(observations.length).toBeGreaterThan(0);
    expect(observations.every((o) => o.playedAt === null)).toBe(true);
  });
});

describe('IIDX の難しさ', () => {
  const thin = { NOTES: 110, PEAK: 105, SCRATCH: 40, SOFRAN: 0, CHARGE: 0, CHORD: 90 };
  const thick = { NOTES: 170, PEAK: 160, SCRATCH: 40, SOFRAN: 0, CHARGE: 0, CHORD: 150 };

  it('同じ☆12でも、濃い譜面ほど難しい', () => {
    expect(predictIidx(thick)).toBeGreaterThan(predictIidx(thin));
    expect(iidxFeatures(12, thick).difficulty).toBeGreaterThan(iidxFeatures(12, thin).difficulty + 0.5);
    expect(iidxFeatures(12, thin).difficulty).toBeGreaterThanOrEqual(12.3);
  });

  it('レーダー値がなければ、傾向は出さず、難しさの誤差を広げる', () => {
    const f = iidxFeatures(12, null);
    expect(f.traits).toBeNull();
    expect(f.difficultySd).toBeGreaterThan(iidxFeatures(12, thin).difficultySd);
  });

  it('☆12 は地力表の段で表す', () => {
    expect(iidxLabel(9.5)).toBe('☆9.5');
    expect(iidxLabel(12.3)).toBe('☆12 地力F');
    expect(iidxLabel(13.7)).toBe('☆12 地力B');
    expect(iidxLabel(17)).toBe('☆12 地力S+ より上');
  });
});

describe('IIDX の得意・不得意', () => {
  // 皿の多い譜面だけ、同じ難しさでも取れない人
  const names = Array.from({ length: 240 }, (_, i) => i);
  const radars = names.map((i) => ({
    id: `s${i}|ANOTHER`, title: `s${i}`, difficulty: 'ANOTHER' as const, level: 12, notes: 1500,
    radar: { NOTES: 100 + (i % 12) * 6, PEAK: 100 + (i % 12) * 5, SCRATCH: i % 3 === 0 ? 110 : 20, SOFRAN: 0, CHARGE: 0, CHORD: 90 + (i % 12) * 4 },
  }));
  const scores = names.slice(0, 200).map((i) => row(`s${i}`, i % 12 < (i % 3 === 0 ? 1 : 10) ? 'HARD' : 'EASY', NOW - (i % 60) * DAY));
  const profile = buildIidxProfile({ snapshots: [snapshot('B', NOW, [...scores, ...names.slice(200).map((i) => row(`s${i}`, 'NO PLAY', null))])], radars, now: NOW });

  it('皿が苦手と出て、IIDX にない軸は出ない', () => {
    const d = diagnose(profile);
    expect(d.traits.map((t) => t.axis)).toEqual(['NOTES', 'PEAK', 'CHORD', 'SCRATCH', 'SOFRAN', 'CHARGE']);
    const scratch = d.traits.find((t) => t.axis === 'SCRATCH')!;
    expect(scratch.steps + scratch.marginSteps).toBeLessThan(0);
    expect(d.lamps.find((l) => l.lamp === 'HARD')!.reached).toMatch(/^☆12 地力/);
  });

  it('まだ取っていないランプを勧める', () => {
    const items = recommendFifty(profile);
    expect(items.length).toBeGreaterThan(0);
    // ☆12 に届いているので、☆10 より下は勧めない
    expect(items.every((i) => i.chart.features.difficulty >= 10)).toBe(true);
    expect(items.every((i) => lampRank(i.lamp) > lampRank(i.chart.best))).toBe(true);
  });

  it('苦手な傾向の練習譜面を、IIDX のものさしで作る', () => {
    const p = makePractice(profile, 'SCRATCH', 'main', 7);
    expect(p.spec.targetTags).toEqual(['scratch']);
    expect(p.spec.reason).toContain('☆');
    expect(p.spec.reason).not.toContain('★');
  });
});
