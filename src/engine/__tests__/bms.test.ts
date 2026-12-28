import { describe, expect, it } from 'vitest';
import { BMS_RADAR_AXES, analyzeBms } from '../bms/bmsRadar';
import { md5 } from '../bms/md5';
import { parseBms } from '../bms/parseBms';

/** 16分が perStep 鍵ずつ流れる譜面 */
const stream = (perStep: number, measures = 24, bpm = 180): string => {
  const lanes = ['11', '12', '13', '14', '15', '18', '19'];
  const lines = ['#TITLE test', `#BPM ${bpm}`];
  for (let m = 1; m <= measures; m++) {
    const cells = lanes.map(() => new Array<string>(16).fill('00'));
    for (let s = 0; s < 16; s++) for (let k = 0; k < perStep; k++) cells[(s * perStep + k) % 7][s] = '01';
    lanes.forEach((ch, i) => lines.push(`#${String(m).padStart(3, '0')}${ch}:${cells[i].join('')}`));
  }
  return lines.join('\n');
};
const radarOf = (source: string) => {
  const { notes, speeds } = parseBms(source);
  return analyzeBms(notes, speeds).radar;
};

describe('BMS のレーダー', () => {
  it('同じ譜面なら同じ値になり、10軸すべてを持つ', () => {
    const radar = radarOf(stream(2));
    expect(radarOf(stream(2))).toEqual(radar);
    expect(Object.keys(radar)).toEqual([...BMS_RADAR_AXES]);
    expect(Object.values(radar).every((v) => Number.isInteger(v) && v >= 0)).toBe(true);
  });

  it('IIDX の表示上限の200で止まらず、濃いほど大きくなる', () => {
    const values = [2, 3, 4].map((k) => radarOf(stream(k)));
    for (let i = 1; i < values.length; i++) {
      expect(values[i].NOTES).toBeGreaterThan(values[i - 1].NOTES);
      expect(values[i].CHORD).toBeGreaterThan(values[i - 1].CHORD);
    }
    expect(values[2].NOTES).toBeGreaterThan(400);
    expect(values[2].CHORD).toBeGreaterThan(400);
  });

  it('LN は CHARGE に入る', () => {
    const ln = Array.from({ length: 24 }, (_, m) => `#${String(m + 1).padStart(3, '0')}51:0100000100000000`).join('\n');
    const taps = stream(1).replace(/^#\d{3}11:.*$/gm, '');
    expect(radarOf(`${taps}\n${ln}`).CHARGE).toBeGreaterThan(0);
    expect(radarOf(taps).CHARGE).toBe(0);
  });
});

describe('md5', () => {
  // 期待値は Python の hashlib で求めたもの
  it.each([
    [0, 'd41d8cd98f00b204e9800998ecf8427e'],
    [55, 'a3568e0d5726f9fc5fd036f6088e0419'],
    [56, 'f9b7b28b4ee69bb6a99c048cc7af24c6'],
    [63, '934a2258e2d5687c8f8306e075470deb'],
    [64, '54b5b017472bd429fa0f7ff72119dac2'],
    [65, '18ed0eec7353a843706b3e55ba02569d'],
    [119, 'f45c4bc290f565025703177a60366f97'],
    [120, '429491b0b11d68462062bf7543d0d1d5'],
    [70001, 'bfe28e37d76c81cdcfd943604431558e'],
  ])('%i バイトで標準の実装と一致する', (length, expected) => {
    const bytes = Uint8Array.from({ length }, (_, i) => (i * 37 + length) & 255);
    expect(md5(bytes)).toBe(expected);
  });
});
