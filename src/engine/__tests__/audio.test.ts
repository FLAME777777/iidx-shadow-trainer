import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HandclapEngine } from '../audio';
import type { BmsSound } from '../bms/bmsMixer';
import type { BpmSegment, ChartNote } from '../types';
import { fakeAudio } from './fakeAudio';

const note = (id: number, timeMs: number, l: number): ChartNote => ({ id, timeMs, l, beat: timeMs / 500 }) as unknown as ChartNote;
const notes = [note(1, 0, 1), note(2, 0, 3), note(3, 0, 0), note(4, 50, 2), note(5, 300, 0), note(6, 900, 7)];
const timeline: BpmSegment[] = [{ beat: 0, bpm: 120, timeMs: 0 }];

let audio: ReturnType<typeof fakeAudio>;
let engine: HandclapEngine;
const at = (sec: number): void => {
  audio.contexts[0].currentTime = sec;
  vi.advanceTimersByTime(20);
};

beforeEach(() => {
  vi.useFakeTimers();
  let seed = 7;
  vi.spyOn(Math, 'random').mockImplementation(() => (seed = (seed * 16807) % 2147483647) / 2147483647);
  audio = fakeAudio();
  vi.stubGlobal('AudioContext', audio.FakeAudioContext);
  vi.stubGlobal('window', globalThis);
  engine = new HandclapEngine();
  engine.setChartTiming(timeline);
});
afterEach(() => {
  engine.reset();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('音の鳴らし方（出入口を分ける前後で変わらない）', () => {
  it('手拍子と皿の音は、少し先まで予約し、同時の鍵盤は1つにまとめる', () => {
    engine.start(notes, 0, 100);
    expect(audio.take()).toMatchSnapshot('開始');
    at(0.35);
    at(0.95);
    expect(audio.take()).toMatchSnapshot('続き');
    expect(engine.getCurrentTimeMs()).toBeCloseTo(850);
    expect(engine.pause()).toBeCloseTo(850);
    expect(audio.take()).toMatchSnapshot('一時停止');
  });

  it('ほかの種類の音と、試し聞き・校正の音', () => {
    for (const [key, scratch] of [['crisp-clap', 'vinyl-zip'], ['wood-tick', 'low-thud'], ['light-click', 'deep-perc']] as const) {
      engine.updateAudioConfig(true, true, key, scratch, 0.6, 0);
      engine.playPreview('key');
      engine.playPreview('scratch');
    }
    engine.scheduleCalibrationClick(1.5, true);
    engine.scheduleCalibrationClick(2, false);
    expect(audio.take()).toMatchSnapshot();
  });

  it('拍の音は、表・裏・16分裏で別の音と大きさ', () => {
    engine.updateMetronomeConfig(true, 0.7, 0.4, 0.2);
    engine.start([], 0);
    for (let i = 1; i <= 40; i++) at(i / 20);
    expect(audio.take()).toMatchSnapshot();
  });

  it('途中で速さを変えると、予約を取り消して、その場から組み直す', () => {
    engine.start(notes, 0);
    at(0.25);
    audio.take();
    engine.setPlaybackRate(0.5);
    expect(audio.take()).toMatchSnapshot();
    at(1);
    expect(engine.getCurrentTimeMs()).toBeCloseTo(250 + 750 * 0.5);
  });

  it('自作の音は、読んだものが鳴り、消すと元の音に戻る', async () => {
    await engine.loadCustomSound('key', new File([new Uint8Array(12)], 'a.wav'));
    engine.playPreview('key');
    engine.clearCustomSound('key');
    engine.playPreview('key');
    expect(audio.take()).toMatchSnapshot();
    await expect(engine.loadCustomAudioBuffer('key', new ArrayBuffer(6_000_000))).rejects.toThrow('5MB');
  });

  it('BMS の音は、曲・キー音・録画・余韻まで同じ順で鳴る', () => {
    const buffer = (name: string, duration: number) => ({ name, duration, length: 1, numberOfChannels: 1 }) as unknown as AudioBuffer;
    const sound: BmsSound = {
      bgm: [{ timeMs: 0, id: 'A' }, { timeMs: 1200, id: 'B' }],
      keys: new Map([[1, 'K'], [4, 'K'], [6, 'B']]),
      buffers: new Map([['A', buffer('A', 10)], ['B', buffer('B', 2)], ['K', buffer('K', 0.4)]]),
    };
    engine.setBmsOptions({ keyMode: 'press', bgmVolume: 0.3, keyVolume: 0.8, pressOffsetMs: 0 });
    engine.setBmsSound(sound);
    engine.captureAudio();
    engine.start(notes, 0);
    engine.pressKeySound(1, 5);
    at(0.6);
    engine.pressKeySound(7, 880);
    engine.setBmsOptions({ keyMode: 'auto', bgmVolume: 0.2, keyVolume: 0.5, pressOffsetMs: 0 });
    at(1.15);
    engine.finish();
    expect(audio.take()).toMatchSnapshot();
    expect(engine.isPlaying()).toBe(false);
  });

  it('止まっていた音声は起こし、閉じたものは作り直す', () => {
    const first = engine.ensureOutput();
    audio.contexts[0].state = 'suspended';
    expect(engine.ensureOutput()).toBe(first);
    expect(audio.take()).toEqual(['resume']);
    audio.contexts[0].state = 'closed';
    expect(engine.ensureOutput()).not.toBe(first);
  });
});
