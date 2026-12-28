import { describe, expect, it } from 'vitest';
import { decodeBms, parseBms } from '../../../tools/calibration/bmsParser';
import {
  RADAR_AXES,
  TRAIT_GROUPS,
  TRAIT_TAGS,
  analyzeChart,
  RADAR_REFERENCE,
  radarValue,
  traitLabel,
} from '../chartTraits';
import type { SpeedPoint, TraitTag } from '../chartTraits';
import type { ChartNote, GeneratorConfig } from '../types';
import { generateChart } from '../generator';
import { createRng } from '../prng';
import { DEFAULT_GENERATOR_CONFIG } from '../share';
import { analyzeGenerated, configForTraits, missingTraits, reseedForTraits } from '../traitGenerator';

const FLAT: SpeedPoint[] = [{ timeMs: 0, speed: 150 }];
type Put = (ms: number, lanes: number[], holdMs?: number) => void;

function build(stepMs: number, seconds: number, at: (i: number, ms: number, put: Put) => void) {
  const notes: ChartNote[] = [];
  const put: Put = (ms, lanes, holdMs) => {
    for (const l of lanes) {
      notes.push({
        id: notes.length + 1, t: ms / 400, timeMs: ms, l, type: holdMs ? 1 : 0,
        ...(holdMs ? { end: (ms + holdMs) / 400, endTimeMs: ms + holdMs } : {}),
      });
    }
  };
  for (let i = 0; i * stepMs < seconds * 1000; i++) at(i, i * stepMs, put);
  return notes.sort((a, b) => a.timeMs - b.timeMs || a.l - b.l);
}

function randomLanes(seed: number) {
  const rng = createRng(seed);
  let recent: number[] = [];
  return {
    single: () => {
      const pool = [1, 2, 3, 4, 5, 6, 7].filter((l) => !recent.includes(l));
      const l = pool[Math.floor(rng() * pool.length)];
      recent = [l, ...recent].slice(0, 2);
      return [l];
    },
    chord: (n: number) => {
      const pool = [1, 2, 3, 4, 5, 6, 7];
      return Array.from({ length: n }, () => pool.splice(Math.floor(rng() * pool.length), 1)[0]);
    },
  };
}
const zigzag = (i: number) => [i % 12 < 7 ? (i % 12) + 1 : 13 - (i % 12)];

function patterns(): Record<string, { notes: ChartNote[]; has: TraitTag[]; not?: TraitTag[] }> {
  const r = randomLanes(7);
  return {
    '16分階段': { notes: build(83.3, 40, (i, t, put) => put(t, zigzag(i))), has: ['stairs'], not: ['delay', 'axis', 'randa'] },
    '32分階段': { notes: build(41.7 / 1.1, 40, (i, t, put) => put(t, zigzag(i))), has: ['stairs'], not: ['delay'] },
    '1つ飛ばしの階段（BPM146の16分）': { notes: build(102.7, 40, (i, t, put) => put(t, [[1, 3, 5, 7, 5, 3][i % 6]])), has: ['stairs', 'randa'], not: ['delay'] },
    '不規則な乱打': { notes: build(102.7, 40, (_, t, put) => put(t, r.single())), has: ['randa'], not: ['stairs'] },
    トリル: { notes: build(83.3, 40, (i, t, put) => put(t, [i % 2 ? 3 : 5])), has: ['trill'], not: ['axis', 'jack'] },
    軸: {
      notes: build(100, 40, (i, t, put) => put(t, i % 2 ? [[1, 2, 6, 7, 3, 5][(i * 5) % 6]] : [4])),
      has: ['axis'],
    },
    '乱打（拍頭に3鍵）': {
      notes: build(83.3, 40, (i, t, put) => put(t, i % 8 ? r.single() : r.chord(3))),
      has: ['randa'],
      not: ['chord', 'gachi', 'delay'],
    },
    縦連: { notes: build(100, 40, (i, t, put) => put(t, [1 + (Math.floor(i / 4) % 7)])), has: ['jack'], not: ['gachi'] },
    'ガチ押し（BPM125の16分）': { notes: build(120, 40, (_, t, put) => put(t, r.chord(4))), has: ['gachi'], not: ['jack', 'chord', 'randa'] },
    '1鍵が挟まるガチ押し（BPM128の16分）': { notes: build(117.2, 40, (i, t, put) => put(t, r.chord([3, 1, 3, 2][i % 4]))), has: ['gachi'], not: ['randa', 'chord'] },
    '帯の中の薄い流れ（BPM128の16分）': { notes: build(117.2, 40, (i, t, put) => put(t, i % 2 ? r.single() : r.chord(2))), has: ['randa'], not: ['gachi'] },
    'ガチ押しより速い厚い連打（BPM150の16分）': { notes: build(100, 40, (_, t, put) => put(t, r.chord(4))), has: ['randa'], not: ['gachi', 'jack', 'chord'] },
    '同じ形の速い連打': { notes: build(100, 40, (_, t, put) => put(t, [1, 3, 5, 7])), has: ['jack'], not: ['gachi', 'chord'] },
    '片手に収まる同時押し': { notes: build(200, 40, (i, t, put) => put(t, i % 2 ? [1, 3] : [2, 3])), has: [], not: ['chord'] },
    '間隔の広い2鍵同時押し（BPM180の8分）': { notes: build(166.7, 40, (i, t, put) => put(t, i % 2 ? [1, 5] : [3, 7])), has: ['chord'], not: ['gachi'] },
    'ディレイの混じる乱打': {
      notes: build(100, 40, (i, t, put) => {
        const [a, b] = r.chord(2);
        put(t, [a]);
        if (i % 6 === 0) put(t + 20, [b]);
      }),
      has: ['delay', 'randa'],
    },
    ゆっくりした同時押し: { notes: build(200, 40, (_, t, put) => put(t, r.chord(4))), has: ['chord'], not: ['gachi', 'randa'] },
    '同時押しの厚い16分乱打（BPM140〜200）': {
      notes: build(83.3, 40, (_, t, put) => put(t, r.chord(1 + (Math.round(t / 83.3) % 3)))),
      has: ['randa'],
      not: ['chord'],
    },
    '遅い同時押しに速い乱打が半分混じる': {
      notes: build(166.7, 40, (i, t, put) => {
        put(t, r.chord(i % 8 < 4 ? 3 : 2));
        if (i % 8 >= 4) put(t + 83.3, r.chord(2));
      }),
      has: ['randa'],
      not: ['chord'],
    },
    ディレイ: {
      notes: build(250, 40, (_, t, put) => r.chord(4).forEach((l, k) => put(t + k * 20, [l]))),
      has: ['delay'],
      not: ['chord'],
    },
    皿: { notes: build(100, 40, (i, t, put) => put(t, i % 4 ? r.single() : [0, ...r.single()])), has: ['scratch'], not: ['rensara'] },
    連皿: { notes: build(100, 40, (i, t, put) => put(t, i % 8 < 4 ? [0] : r.single())), has: ['rensara', 'scratch'] },
    CN: { notes: build(200, 40, (i, t, put) => put(t, [zigzag(i)[0]], i % 3 ? undefined : 150)), has: ['cn'] },
    '一部だけガチ押しの乱打（12秒・全体の約13%）': {
      notes: build(120, 172, (_, t, put) => put(t, t < 160_000 ? r.single() : r.chord(2))),
      has: ['randa'],
      not: ['gachi'],
    },
    '長い乱打の中に15秒のトリル': {
      notes: build(100, 125, (i, t, put) => put(t, t < 110_000 ? r.single() : [i % 2 ? 3 : 5])),
      has: ['randa', 'trill'],
    },
  };
}

describe('譜面の傾向とレーダー', () => {
  for (const [name, { notes, has, not = [] }] of Object.entries(patterns())) {
    it(`${name} を見分ける`, () => {
      const { tags } = analyzeChart(notes, FLAT);
      for (const t of has) expect(tags).toContain(t);
      for (const t of not) expect(tags).not.toContain(t);
    });
  }

  it('ディレイが強い譜面では、乱打の割合が高くてもディレイを先頭にする', () => {
    const { shares, tags } = analyzeChart(patterns()['ディレイの混じる乱打'].notes, FLAT);
    expect(shares.randa).toBeGreaterThan(shares.delay);
    expect(tags.slice(0, 2)).toEqual(['delay', 'randa']);
  });

  it('左右反転・開始位置のずれ・ノーツの並び順に左右されない', () => {
    for (const { notes } of Object.values(patterns())) {
      const base = analyzeChart(notes, FLAT);
      const mirrored = notes.map((n) => ({ ...n, l: n.l === 0 ? 0 : 8 - n.l })).reverse();
      const shifted = notes.map((n) => ({
        ...n, timeMs: n.timeMs + 4000,
        ...(n.endTimeMs === undefined ? {} : { endTimeMs: n.endTimeMs + 4000 }),
      }));
      for (const variant of [mirrored, shifted]) {
        const other = analyzeChart(variant, FLAT);
        expect(other.tags).toEqual(base.tags);
        expect(other.radar).toEqual(base.radar);
      }
    }
  });

  it('レーダーの項目は IIDX と同じ配置（上から時計回り）', () => {
    expect(RADAR_AXES).toEqual(['NOTES', 'PEAK', 'SCRATCH', 'SOFRAN', 'CHARGE', 'CHORD']);
  });

  it('レーダーは要素の量を表し、定義どおりの値になる', () => {
    const notes = build(125, 40, (i, t, put) => put(t, [1 + (i % 3) * 2, 2 + (i % 3) * 2]));
    const { radar } = analyzeChart(notes, FLAT);
    // 毎秒 16 ノーツ・毎秒 8 組の2鍵同時押し（両端の数え方の差は1点以内）
    expect(Math.abs(radar.NOTES - 151)).toBeLessThanOrEqual(1);
    expect(radar.PEAK).toBe(84);
    expect(Math.abs(radar.CHORD - 159)).toBeLessThanOrEqual(1);
    expect([radar.SCRATCH, radar.CHARGE, radar.SOFRAN]).toEqual([0, 0, 0]);
  });

  it('24分の流れはズレに数えない。再生倍率を変えても同じ', () => {
    const r = randomLanes(3);
    // 8分ごとに、beats 拍ずれた2打を置く
    const chart = (bpm: number, beats: number) => {
      const beat = 60_000 / bpm;
      return build(beat / 2, 40, (_, t, put) => r.chord(2).forEach((l, k) => put(t + k * beat * beats, [l])));
    };
    const tags = (bpm: number, beats: number, rate = 1) =>
      analyzeChart(chart(bpm, beats), [{ timeMs: 0, speed: bpm }], rate).tags;
    expect(tags(146, 1 / 12)).toContain('delay'); // 48分 = 34ms
    expect(tags(282, 1 / 12)).toContain('delay');
    expect(tags(282, 1 / 6)).not.toContain('delay'); // 24分 = 35ms
    expect(tags(220, 1 / 6, 1.25)).not.toContain('delay');
  });

  it('タグはどれも、ちょうど1つの分類に入る', () => {
    expect(TRAIT_GROUPS.flatMap((g) => g.tags).sort()).toEqual([...TRAIT_TAGS].sort());
  });

  it('速い階段だけを坂とみなし、一部でも全体の7%あれば階段の派生として示す', () => {
    const r = randomLanes(5);
    const all = (ms: number) => analyzeChart(build(ms, 40, (i, t, put) => put(t, zigzag(i))), FLAT);
    expect(all(50).slope).toBe(true);
    expect(all(83.3)).toMatchObject({ slope: false, slopeShare: 0 });
    expect(all(83.3).tags).toContain('stairs');
    // 100ms の乱打の合間に、4秒ごとに seconds 秒の坂が入る
    const partly = (slopeMs: number) =>
      analyzeChart(
        build(50, 40, (i, t, put) => {
          if (t % 4000 < slopeMs) put(t, zigzag(i));
          else if (i % 2 === 0) put(t, r.single());
        }),
        FLAT
      );
    const some = partly(400);
    expect(some.slope).toBe(true);
    expect(some.tags).toContain('stairs');
    expect(some.tags).toContain('randa');
    expect(partly(0).slope).toBe(false);
    expect(traitLabel('stairs', some)).toBe('階段（坂）');
    expect(traitLabel('randa', some)).toBe('乱打');
  });

  it('乱打に点在する短い縦連だけを微縦連とみなす', () => {
    const r = randomLanes(9);
    // 105ms の乱打に、everySteps 打ごとに、hits 打の縦連を sets 回続けて混ぜる
    const mixed = (hits: number, sets: number, everySteps: number) => {
      let lane = 1;
      return analyzeChart(
        build(105, 60, (i, t, put) => {
          const at = i % everySteps;
          if (at >= hits * sets) return put(t, r.single());
          if (at % hits === 0) lane = (lane % 7) + 1;
          put(t, [lane, ((lane + 2) % 7) + 1]);
        }),
        FLAT
      );
    };
    const micro = mixed(2, 1, 24);
    expect(micro.microJack).toBe(true);
    expect(micro.tags.indexOf('jack')).toBeGreaterThan(micro.tags.indexOf('randa'));
    expect(traitLabel('jack', micro)).toBe('縦連（微縦連）');
    // 短い縦連でも、切れ目なく続く地帯が何度もあれば、ふつうの縦連
    const zones = mixed(2, 6, 96);
    expect(zones.microJack).toBe(false);
    expect(zones.tags).toContain('jack');
    // ふつうの縦連は、縦連のまま
    const solid = analyzeChart(patterns()['縦連'].notes, FLAT);
    expect(solid.tags).toContain('jack');
    expect(solid.microJack).toBe(false);
    expect(missingTraits(micro, ['jack'], false)).toEqual(['jack']);
  });

  it('100 を超えた分は4指標だけ縮める。上限は設けない', () => {
    for (const axis of RADAR_AXES) {
      const base = RADAR_REFERENCE[axis];
      expect(radarValue(axis, 0)).toBe(0);
      expect(radarValue(axis, base / 2)).toBe(50);
      expect(radarValue(axis, base)).toBe(100);
      const straight = axis === 'NOTES' || axis === 'PEAK';
      if (straight) expect(radarValue(axis, base * 3)).toBe(300);
      else if (axis === 'CHORD') expect(radarValue(axis, base * 3)).toBe(230);
      else expect(radarValue(axis, base * 3)).toBeLessThan(200);
      expect(radarValue(axis, base * 100)).toBeGreaterThan(300);
    }
  });

  it('SOFRAN は速度変化・スクロール変化・停止で増え、ノーツのない場所の変化は数えない', () => {
    const notes = build(200, 40, (i, t, put) => put(t, zigzag(i)));
    const value = (s: SpeedPoint[]) => analyzeChart(notes, [...FLAT, ...s]).radar.SOFRAN;
    // 幅の小さい変化でも、影響するノーツが多ければタグが付く
    const small = [10_000, 14_000, 18_000, 22_000].map((timeMs, i) => ({ timeMs, speed: FLAT[0].speed * (i % 2 ? 1 : 0.9) }));
    expect(analyzeChart(notes, [...FLAT, ...small]).tags).toContain('sofran');
    expect(analyzeChart(notes, FLAT).tags).not.toContain('sofran');
    expect(value([{ timeMs: 30_000, speed: 300 }])).toBeGreaterThan(40);
    expect(value([{ timeMs: 20_000, speed: 150, stopMs: 500 }])).toBeGreaterThan(0);
    expect(value([{ timeMs: 90_000, speed: 300 }])).toBe(0);
    // 同じ速度変化でも、直後のノーツが多い譜面ほど大きい
    const sparse = notes.filter((_, i) => i % 2 === 0);
    const change = [...FLAT, { timeMs: 20_000, speed: 300 }];
    expect(analyzeChart(sparse, change).amounts.SOFRAN).toBeLessThan(
      analyzeChart(notes, change).amounts.SOFRAN * 0.6
    );
  });

  it('CHARGE は本数と保持中に叩く量、CHORD は皿との同時も数える', () => {
    const at = (id: number, timeMs: number, l: number, endTimeMs?: number) =>
      ({ id, l, timeMs, type: endTimeMs ? 1 : 0, endTimeMs }) as ChartNote;
    // 0〜10秒。CN 1本の間に2ノーツ、最後は皿と鍵盤の同時
    const notes = [at(0, 0, 1, 2000), at(1, 500, 3), at(2, 1000, 5), at(3, 10_000, 0), at(4, 10_000, 4)];
    const { amounts } = analyzeChart(notes, FLAT);
    expect(amounts.CHARGE).toBeCloseTo(0.3);
    // CN を重ねて押さえても、間のノーツは重複して数えない（CN 2本＋保持中 4）
    const stacked = [...notes, at(5, 0, 7, 2000)].sort((a, b) => a.timeMs - b.timeMs);
    expect(analyzeChart(stacked, FLAT).amounts.CHARGE).toBeCloseTo(0.6);
    expect(amounts.SCRATCH).toBeCloseTo(0.1);
    expect(amounts.CHORD).toBeCloseTo(0.1);
  });

  it('倍率を上げると密度が上がり、空の譜面でも壊れない', () => {
    const { notes } = patterns()['16分階段'];
    expect(analyzeChart(notes, FLAT, 1.5).radar.NOTES).toBeGreaterThan(
      analyzeChart(notes, FLAT).radar.NOTES * 1.4
    );
    expect(analyzeChart([], FLAT).tags).toEqual([]);
  });
});

describe('傾向からの譜面生成', () => {
  it('選んだ傾向が、ほぼ全レベルで実際の譜面に出る', () => {
    const failed: string[] = [];
    for (const tag of TRAIT_TAGS) {
      for (const level of [1, 3, 5, 8, 11, 13, 16] as const) {
        let hits = 0;
        for (const seed of [1, 2, 3, 4]) {
          const r = configForTraits({ ...DEFAULT_GENERATOR_CONFIG, seed }, level, [tag]);
          const ok = missingTraits(analyzeGenerated(generateChart(r.config)), [tag], false).length === 0;
          expect(ok).toBe(r.missing.length === 0);
          if (ok) hits++;
        }
        if (hits < 3) failed.push(`${tag}/${level}: ${hits}`);
      }
    }
    expect(failed).toEqual([]);
  });

  it('同じ条件なら同じ設定になり、直前に選んでいた傾向の影響を受けない', () => {
    const base = { ...DEFAULT_GENERATOR_CONFIG, seed: 42 };
    const direct = configForTraits(base, 8, ['cn', 'stairs']);
    expect(configForTraits(base, 8, ['cn', 'stairs'])).toEqual(direct);
    for (const before of TRAIT_TAGS) {
      const via = configForTraits(configForTraits(base, 8, [before]).config, 8, ['cn', 'stairs']);
      expect(generateChart(via.config).notes).toEqual(generateChart(direct.config).notes);
    }
  });

  it('坂を狙うと、どのレベルでも坂になり、密度はレベルに見合う', () => {
    const amounts = ([1, 5, 8, 12, 16] as const).map((level) => {
      const { config, missing } = configForTraits(DEFAULT_GENERATOR_CONFIG, level, ['stairs'], true);
      expect(missing).toEqual([]);
      const made = analyzeGenerated(generateChart(config));
      expect(made.slope).toBe(true);
      return made.radar.NOTES;
    });
    // Lv.12 から上は、平均ではなく濃淡で難しくする
    const lower = amounts.slice(0, 4);
    expect(lower).toEqual([...lower].sort((a, b) => a - b));
    expect(amounts[4]).toBeGreaterThan(amounts[3] * 0.94);
    expect(amounts[0]).toBeLessThan(130);
  });

  it('坂を選んだあと「おまかせ」に戻すと、最初から選んだときと同じ譜面になる', () => {
    const slope = configForTraits(DEFAULT_GENERATOR_CONFIG, 2, ['stairs'], true).config;
    const notes = (c: GeneratorConfig) => generateChart(configForTraits(c, 8, ['stairs']).config).notes;
    expect(notes(slope)).toEqual(notes(DEFAULT_GENERATOR_CONFIG));
  });

  it('作れない組み合わせは黙って通さず、足りない傾向を返す', () => {
    expect(configForTraits(DEFAULT_GENERATOR_CONFIG, 1, ['chord', 'delay']).missing).toEqual(['delay']);
  });

  it('引き直しても狙いを保つ', () => {
    const { config } = configForTraits(DEFAULT_GENERATOR_CONFIG, 8, ['stairs']);
    const next = reseedForTraits(config, ['stairs'], 99);
    expect(next.config.seed).toBe(99);
    expect(next.missing).toEqual([]);
  });
});

describe('調整用の BMS 読み取り', () => {
  it('小節長・BPM変更・停止・LN・皿と7鍵の割り当てを読む', () => {
    const bms = parseBms(
      [
        '#BPM 120', '#BPM01 240', '#STOP01 96', '#LNTYPE 1',
        '#00016:01', '#00018:0001', '#00019:01', '#00102:0.5',
        '#00108:01', '#00109:01', '#00111:01', '#00151:0001', '#00251:01', '#00213:01', '#002D1:01',
      ].join('\n')
    );
    const seen = bms.notes.map((n) => [Math.round(n.timeMs), n.l, n.endTimeMs && Math.round(n.endTimeMs)]);
    expect(seen).toEqual([
      [0, 0, undefined],
      [0, 7, undefined],
      [1000, 6, undefined],
      [2000, 1, undefined], // 停止より前に置かれる
      [2750, 1, 3000], // 停止 500ms の後、BPM 240
      [3000, 3, undefined],
    ]);
  });

  it('文字コードを見分け、2P側のある譜面は断る', () => {
    expect(decodeBms(new Uint8Array([0x91, 0xba]))).toBe('村');
    expect(decodeBms(new TextEncoder().encode('村'))).toBe('村');
    expect(() => parseBms('#00121:01')).toThrow(/2P/);
    expect(() => parseBms('#00111:01')).toThrow(/5鍵/);
  });
});
