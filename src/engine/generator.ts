import { createRng } from './prng';
import type { ChartData, ChartNote, GeneratorConfig, MeasureStat } from './types';

export function beatToMs(beat: number, bpm: number): number {
  return (beat * 60_000) / bpm;
}

function shuffleInPlace<T>(arr: T[], rng: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function generateChart(rawConfig: GeneratorConfig): ChartData {
  const measures = Math.max(4, Math.min(1024, Math.round(rawConfig.measures)));
  const bpm = Math.max(60, Math.min(360, rawConfig.bpm));
  const config: GeneratorConfig = { ...rawConfig, measures, bpm };

  const rng = createRng(config.seed);
  const leadInBeats = 4; // 再生開始から1小節分の待機時間
  const totalBeats = measures * 4;
  const notes: ChartNote[] = [];
  let nextId = 1;

  // 各レーン(0:皿, 1..7:鍵盤)の直前ノーツ終了時刻(ms)
  const lastLaneEndMs = new Array<number>(8).fill(-1e9);
  // 現在アクティブなCN終了時刻(ms)を追跡（同時CNを最大2本までに制限）
  const activeCnEndMs = new Array<number>(8).fill(-1e9);

  const countActiveCn = (timeMs: number): number => {
    let count = 0;
    for (let lane = 1; lane <= 7; lane++) {
      if (activeCnEndMs[lane] > timeMs) count++;
    }
    return count;
  };

  const canPlaceLane = (lane: number, timeMs: number, guardMs: number): boolean => {
    return timeMs - lastLaneEndMs[lane] >= guardMs;
  };

  const tryPlaceKeyNote = (beat: number, lane: number, guardMs: number): boolean => {
    const timeMs = beatToMs(beat, bpm);
    if (!canPlaceLane(lane, timeMs, guardMs)) return false;

    const remainingBeats = leadInBeats + totalBeats - beat;
    const shouldBeCn =
      config.cnEnabled &&
      remainingBeats >= 1.0 &&
      countActiveCn(timeMs) < 2 &&
      rng() < config.cnRate;

    if (shouldBeCn) {
      const lenCandidates = [0.5, 1.0, 1.5, 2.0].filter((l) => l <= remainingBeats);
      const cnBeats = lenCandidates[Math.floor(rng() * lenCandidates.length)] ?? 0.5;
      const endBeat = beat + cnBeats;
      const endTimeMs = beatToMs(endBeat, bpm);

      notes.push({
        id: nextId++,
        t: beat,
        timeMs,
        l: lane,
        type: 1,
        end: endBeat,
        endTimeMs,
      });
      lastLaneEndMs[lane] = endTimeMs;
      activeCnEndMs[lane] = endTimeMs;
      return true;
    }

    notes.push({
      id: nextId++,
      t: beat,
      timeMs,
      l: lane,
      type: 0,
    });
    lastLaneEndMs[lane] = timeMs;
    return true;
  };

  const tryPlaceScratch = (beat: number): void => {
    if (config.scratchRate <= 0) return;
    const timeMs = beatToMs(beat, bpm);
    const scratchGuard = Math.max(config.sranGuardMs, 110);
    if (canPlaceLane(0, timeMs, scratchGuard) && rng() < config.scratchRate) {
      notes.push({
        id: nextId++,
        t: beat,
        timeMs,
        l: 0,
        type: 0,
      });
      lastLaneEndMs[0] = timeMs;
    }
  };

  const keys = [1, 2, 3, 4, 5, 6, 7];

  if (config.mode === 'randa' || config.mode === 'sran') {
    const stepBeats = 0.25; // 16分音符
    const stepSec = (stepBeats * 60) / bpm;
    const totalSteps = measures * 16;
    let prevLanes = new Set<number>();

    for (let s = 0; s < totalSteps; s++) {
      const beat = leadInBeats + s * stepBeats;
      const timeMs = beatToMs(beat, bpm);
      const expected = config.density * stepSec;
      const base = Math.floor(expected);
      const count = Math.min(4, base + (rng() < expected - base ? 1 : 0));

      const chosen = new Set<number>();
      // 16分乱打は直前レーンを避けやすくし、S乱は完全シャッフル＋時間ガードで制御
      const preferred =
        config.mode === 'randa'
          ? shuffleInPlace(keys.filter((k) => !prevLanes.has(k)), rng)
          : [];
      const fallback = shuffleInPlace(
        config.mode === 'randa' ? keys.filter((k) => prevLanes.has(k)) : [...keys],
        rng
      );
      const candidates = [...preferred, ...fallback];

      const guardMs =
        config.mode === 'randa'
          ? Math.max(config.sranGuardMs, stepSec * 1000 * 0.95)
          : config.sranGuardMs;

      for (const lane of candidates) {
        if (chosen.size >= count) break;
        if (canPlaceLane(lane, timeMs, guardMs)) {
          if (tryPlaceKeyNote(beat, lane, guardMs)) {
            chosen.add(lane);
          }
        }
      }

      prevLanes = chosen;
      if (s % 2 === 0) tryPlaceScratch(beat); // 8分グリッドで皿抽選
    }
  } else if (config.mode === 'stairs') {
    const div = config.stairsDivision;
    const stepBeats = 4 / div;
    const stepSec = (stepBeats * 60) / bpm;
    const totalSteps = measures * div;

    let laneOrder = [...keys];
    if (config.stairsRandomize) {
      shuffleInPlace(laneOrder, rng);
    }

    let idx = 0;
    let dir = 1;

    for (let s = 0; s < totalSteps; s++) {
      // 4小節ごとに崩し階段の配列を更新して飽きを防止
      if (config.stairsRandomize && s > 0 && s % (div * 4) === 0) {
        laneOrder = shuffleInPlace([...keys], rng);
      }

      const beat = leadInBeats + s * stepBeats;
      const expected = config.density * stepSec;
      const count = Math.max(1, Math.min(2, Math.floor(expected) + (rng() < expected % 1 ? 1 : 0)));

      const mainLane = laneOrder[idx];
      tryPlaceKeyNote(beat, mainLane, config.sranGuardMs);

      if (count >= 2) {
        const subIdx = (idx + 3) % 7;
        tryPlaceKeyNote(beat, laneOrder[subIdx], config.sranGuardMs);
      }

      if (config.stairsTurn) {
        if (idx === 6) dir = -1;
        else if (idx === 0) dir = 1;
        idx += dir;
      } else {
        idx = (idx + 1) % 7;
      }

      if (s % Math.max(1, Math.round(div / 8)) === 0) {
        tryPlaceScratch(beat);
      }
    }
  } else if (config.mode === 'gachi') {
    const stepBeats = 0.5; // 8分ベース（BPM255なら体感BPM127.5の16分）
    const stepSec = (stepBeats * 60) / bpm;
    const totalSteps = measures * 8;
    let prevLanes = new Set<number>();

    for (let s = 0; s < totalSteps; s++) {
      const beat = leadInBeats + s * stepBeats;
      const expected = config.density * stepSec;
      const base = Math.floor(expected);
      const count = Math.max(1, Math.min(5, base + (rng() < expected - base ? 1 : 0)));

      const chosen = new Set<number>();
      const guardMs = config.gachiSran
        ? config.sranGuardMs
        : Math.max(config.sranGuardMs, stepSec * 1000 * 1.05);

      const candidates = config.gachiSran
        ? shuffleInPlace([...keys], rng)
        : [
            ...shuffleInPlace(keys.filter((k) => !prevLanes.has(k)), rng),
            ...shuffleInPlace(keys.filter((k) => prevLanes.has(k)), rng),
          ];

      for (const lane of candidates) {
        if (chosen.size >= count) break;
        if (tryPlaceKeyNote(beat, lane, guardMs)) {
          chosen.add(lane);
        }
      }

      prevLanes = chosen;
      tryPlaceScratch(beat);
    }
  }

  notes.sort((a, b) => (a.timeMs !== b.timeMs ? a.timeMs - b.timeMs : a.l - b.l));

  // 小節ごとの棒グラフ集計（白: 通常鍵盤, 青: CN, 赤: スクラッチ）
  const measureStats: MeasureStat[] = Array.from({ length: measures }, (_, i) => ({
    measure: i + 1,
    normal: 0,
    cn: 0,
    scratch: 0,
    total: 0,
  }));

  for (const note of notes) {
    const mIdx = Math.floor((note.t - leadInBeats) / 4);
    if (mIdx < 0 || mIdx >= measures) continue;
    const stat = measureStats[mIdx];
    if (note.l === 0) stat.scratch++;
    else if (note.type === 1) stat.cn++;
    else stat.normal++;
    stat.total++;
  }

  const totalDurationMs = beatToMs(leadInBeats + totalBeats + 2, bpm);

  return {
    config,
    leadInBeats,
    notes,
    measureStats,
    totalDurationMs,
  };
}