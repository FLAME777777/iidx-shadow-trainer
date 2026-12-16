import { createRng } from './prng';
import type {
  BpmSegment,
  ChartData,
  ChartNote,
  GeneratorConfig,
  MeasureStat,
  MixableMode,
} from './types';

export const MIXABLE_MODE_LABELS: Record<MixableMode, string> = {
  randa: '16分乱打',
  stairs: '階段',
  gachi: 'ガチ押し',
  sran: 'S乱・縦連',
  zure: 'ズレ・認識難',
  soflan: 'ソフラン',
  axis: '軸・トリル',
};

export interface Lv12Preset {
  id: string;
  name: string;
  description: string;
  patch: Partial<GeneratorConfig>;
}

// ☆12の全系統をカバーする完全オリジナル練習プリセット
export const LV12_PRESETS: Lv12Preset[] = [
  {
    id: 'heavy-randa',
    name: '☆12 重乱打・二重乱打（BPM180）',
    description: 'BPM180の高密度16分乱打・交互押し特化',
    patch: {
      mode: 'randa',
      bpm: 180,
      density: 23,
      sranGuardMs: 62,
      scratchRate: 0.08,
      cnEnabled: false,
    },
  },
  {
    id: 'fast-randa',
    name: '☆12 高速物量乱打（BPM200）',
    description: 'BPM200帯の高速16分物量耐性',
    patch: {
      mode: 'randa',
      bpm: 200,
      density: 22,
      sranGuardMs: 58,
      scratchRate: 0.1,
      cnEnabled: false,
    },
  },
  {
    id: 'high-speed-stairs',
    name: '☆12 高速折り返し階段（BPM256 / 32分）',
    description: '高BPMでの高速階段・折り返し認識',
    patch: {
      mode: 'stairs',
      bpm: 256,
      density: 16,
      stairsDivision: 32,
      stairsTurn: true,
      stairsRandomize: false,
      sranGuardMs: 55,
      scratchRate: 0.06,
      cnEnabled: false,
    },
  },
  {
    id: 'gachi-255',
    name: '☆12 高速ガチ押し（BPM255）',
    description: 'BPM255・8分ベース同時押し＆皿複合',
    patch: {
      mode: 'gachi',
      bpm: 255,
      density: 17,
      gachiSran: false,
      sranGuardMs: 60,
      scratchRate: 0.22,
      cnEnabled: false,
    },
  },
  {
    id: 'sran-tateren',
    name: '☆12 S乱・縦連対策（BPM160）',
    description: '本家S乱補正相当の縦連ガード付き乱打',
    patch: {
      mode: 'sran',
      bpm: 160,
      density: 19,
      sranGuardMs: 60,
      scratchRate: 0.1,
      cnEnabled: true,
      cnRate: 0.06,
    },
  },
  {
    id: 'zure-48',
    name: '☆12 微ズレ・認識難（BPM186 / 48分混）',
    description: '16分乱打に24/48分の微ズレと局所階段を混入',
    patch: {
      mode: 'zure',
      bpm: 186,
      density: 20,
      zureDivision: 48,
      zureRate: 0.24,
      sranGuardMs: 56,
      scratchRate: 0.1,
      cnEnabled: false,
    },
  },
  {
    id: 'soflan-step',
    name: '☆12 段階加速ソフラン（BPM100→200）',
    description: '低速から1小節ごとに段階加速するソフラン練習',
    patch: {
      mode: 'soflan',
      bpm: 200,
      soflanType: 'step-up',
      soflanMinBpm: 100,
      soflanMaxBpm: 200,
      density: 16,
      sranGuardMs: 62,
      scratchRate: 0.08,
      cnEnabled: false,
    },
  },
  {
    id: 'soflan-rapid',
    name: '☆12 急勾配ソフラン（BPM126→251）',
    description: '高速域へ一気に駆け上がる加速地帯特化',
    patch: {
      mode: 'soflan',
      bpm: 251,
      soflanType: 'rapid-ramp',
      soflanMinBpm: 126,
      soflanMaxBpm: 251,
      density: 18,
      sranGuardMs: 58,
      scratchRate: 0.1,
      cnEnabled: false,
    },
  },
  {
    id: 'axis-trill',
    name: '☆12 軸・トリル・デニム（BPM192）',
    description: '8分軸押し＋片手乱打＋二重トリル混入',
    patch: {
      mode: 'axis',
      bpm: 192,
      density: 19,
      axisCount: 1,
      axisDivision: 8,
      axisTrillRate: 0.25,
      sranGuardMs: 60,
      scratchRate: 0.12,
      cnEnabled: false,
    },
  },
  {
    id: 'lv12-all-mix',
    name: '☆12 総合地力ミックス（BPM210 / 4小節切替）',
    description: '乱打・階段・ガチ押し・ズレ・軸＋皿CNの総合試験',
    patch: {
      mode: 'mix',
      bpm: 210,
      density: 21,
      mixBlockMeasures: 4,
      mixModes: ['randa', 'stairs', 'gachi', 'zure', 'axis'],
      sranGuardMs: 58,
      scratchRate: 0.16,
      cnEnabled: true,
      cnRate: 0.06,
    },
  },
];

// --- BPMタイムライン計算ユーティリティ ---

export function beatToTimeMs(timeline: BpmSegment[], beat: number): number {
  if (timeline.length === 0) return beat * 500;
  if (beat <= timeline[0].beat) {
    return timeline[0].timeMs + ((beat - timeline[0].beat) * 60_000) / timeline[0].bpm;
  }
  let lo = 0;
  let hi = timeline.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (timeline[mid].beat <= beat) lo = mid;
    else hi = mid - 1;
  }
  const seg = timeline[lo];
  return seg.timeMs + ((beat - seg.beat) * 60_000) / seg.bpm;
}

export function timeMsToBeatAndBpm(
  timeline: BpmSegment[],
  timeMs: number
): { beat: number; bpm: number } {
  if (timeline.length === 0) return { beat: timeMs / 500, bpm: 120 };
  if (timeMs <= timeline[0].timeMs) {
    const seg = timeline[0];
    return {
      beat: seg.beat + ((timeMs - seg.timeMs) * seg.bpm) / 60_000,
      bpm: seg.bpm,
    };
  }
  let lo = 0;
  let hi = timeline.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (timeline[mid].timeMs <= timeMs) lo = mid;
    else hi = mid - 1;
  }
  const seg = timeline[lo];
  return {
    beat: seg.beat + ((timeMs - seg.timeMs) * seg.bpm) / 60_000,
    bpm: seg.bpm,
  };
}

function appendBpmSegment(timeline: BpmSegment[], beat: number, bpm: number): void {
  const safeBpm = Math.max(40, Math.min(400, Math.round(bpm)));
  if (timeline.length === 0) {
    timeline.push({ beat, bpm: safeBpm, timeMs: 0 });
    return;
  }
  const last = timeline[timeline.length - 1];
  if (beat <= last.beat) {
    last.bpm = safeBpm;
    return;
  }
  if (last.bpm === safeBpm) return;
  const nextTimeMs = last.timeMs + ((beat - last.beat) * 60_000) / last.bpm;
  timeline.push({ beat, bpm: safeBpm, timeMs: nextTimeMs });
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

function resolveSoflanMeasureBpm(
  config: GeneratorConfig,
  localMeasureIndex: number,
  blockMeasures: number
): number {
  const minB = Math.min(config.soflanMinBpm, config.soflanMaxBpm);
  const maxB = Math.max(config.soflanMinBpm, config.soflanMaxBpm);
  const span = Math.max(1, maxB - minB);

  if (config.soflanType === 'step-up') {
    // 12小節周期で段階加速（低速→+10刻み加速→最高速維持）
    const cycle = 12;
    const pos = localMeasureIndex % cycle;
    if (pos < 8) {
      const ratio = pos / 7;
      return Math.round((minB + span * ratio) / 5) * 5;
    }
    return maxB;
  }

  if (config.soflanType === 'rapid-ramp') {
    // 8小節周期で急勾配加速（加速→高速維持→再加速）
    const cycle = 8;
    const pos = localMeasureIndex % cycle;
    if (pos < 5) {
      const ratio = pos / 4;
      return Math.round(minB + span * ratio);
    }
    return maxB;
  }

  // sudden-shift: 4小節ごとに低速と高速を急切替
  const half = Math.max(2, Math.min(4, Math.floor(blockMeasures / 2) || 2));
  return Math.floor(localMeasureIndex / half) % 2 === 0 ? minB : maxB;
}

function generateChunkMeasures(
  chart: ChartData,
  startMeasureIdx: number,
  measureCount: number
): void {
  const { config, leadInBeats, bpmTimeline, notes, measureStats, _state } = chart;
  const rng = createRng((config.seed + _state.chunkIndex * 7919) >>> 0);
  _state.chunkIndex++;

  const keys = [1, 2, 3, 4, 5, 6, 7];
  const blockSize = config.mode === 'mix' ? config.mixBlockMeasures : Math.max(4, measureCount);
  const activeMixPool: MixableMode[] =
    config.mixModes.length > 0 ? config.mixModes : ['randa', 'stairs', 'gachi'];

  // 1. まずこのチャンク内の小節ごとの系統とBPMタイムラインを確定
  const plan: { mode: MixableMode; bpm: number; measureIdx: number }[] = [];
  for (let i = 0; i < measureCount; i++) {
    const mIdx = startMeasureIdx + i;
    const mBeat = leadInBeats + mIdx * 4;

    let mode: MixableMode;
    if (config.mode === 'mix') {
      const blockIdx = Math.floor(mIdx / blockSize);
      mode = activeMixPool[blockIdx % activeMixPool.length];
    } else {
      mode = config.mode;
    }

    const bpm =
      mode === 'soflan'
        ? resolveSoflanMeasureBpm(config, mIdx, blockSize)
        : config.bpm;

    appendBpmSegment(bpmTimeline, mBeat, bpm);
    plan.push({ mode, bpm, measureIdx: mIdx });
  }

  const endBeatLimit = leadInBeats + (startMeasureIdx + measureCount) * 4;

  const countActiveCn = (timeMs: number): number => {
    let count = 0;
    for (let lane = 1; lane <= 7; lane++) {
      if (_state.activeCnEndMs[lane] > timeMs) count++;
    }
    return count;
  };

  const canPlaceLane = (lane: number, timeMs: number, guardMs: number): boolean => {
    return timeMs - _state.lastLaneEndMs[lane] >= guardMs;
  };

  const tryPlaceKeyNote = (
    beat: number,
    lane: number,
    guardMs: number,
    allowCn = true
  ): boolean => {
    const timeMs = beatToTimeMs(bpmTimeline, beat);
    if (!canPlaceLane(lane, timeMs, guardMs)) return false;

    const remainingBeats = endBeatLimit - beat;
    const shouldBeCn =
      allowCn &&
      config.cnEnabled &&
      remainingBeats >= 1.0 &&
      countActiveCn(timeMs) < 2 &&
      rng() < config.cnRate;

    if (shouldBeCn) {
      const lenCandidates = [0.5, 1.0, 1.5, 2.0].filter((l) => l <= remainingBeats);
      const cnBeats = lenCandidates[Math.floor(rng() * lenCandidates.length)] ?? 0.5;
      const endBeat = beat + cnBeats;
      const endTimeMs = beatToTimeMs(bpmTimeline, endBeat);

      notes.push({
        id: _state.nextId++,
        t: beat,
        timeMs,
        l: lane,
        type: 1,
        end: endBeat,
        endTimeMs,
      });
      _state.lastLaneEndMs[lane] = endTimeMs;
      _state.activeCnEndMs[lane] = endTimeMs;
      return true;
    }

    notes.push({
      id: _state.nextId++,
      t: beat,
      timeMs,
      l: lane,
      type: 0,
    });
    _state.lastLaneEndMs[lane] = timeMs;
    return true;
  };

  const tryPlaceScratch = (beat: number): void => {
    if (config.scratchRate <= 0) return;
    const timeMs = beatToTimeMs(bpmTimeline, beat);
    const scratchGuard = Math.max(config.sranGuardMs, 110);
    if (canPlaceLane(0, timeMs, scratchGuard) && rng() < config.scratchRate) {
      notes.push({
        id: _state.nextId++,
        t: beat,
        timeMs,
        l: 0,
        type: 0,
      });
      _state.lastLaneEndMs[0] = timeMs;
    }
  };

  // 2. 各小節を計画通りに生成
  let prevLanes = new Set<number>(_state.prevLanes);
  let stairsOrder = [...keys];
  let stairsIdx = 0;
  let stairsDir = 1;
  let currentAxisLanes: number[] = [1];

  const startNoteIdx = notes.length;

  for (let i = 0; i < plan.length; i++) {
    const { mode, bpm, measureIdx } = plan[i];
    const measureStartBeat = leadInBeats + measureIdx * 4;

    if (i === 0 || plan[i - 1].mode !== mode || measureIdx % 4 === 0) {
      stairsOrder = config.stairsRandomize ? shuffleInPlace([...keys], rng) : [...keys];
      const axisCandidates = shuffleInPlace([...keys], rng);
      currentAxisLanes = axisCandidates.slice(0, config.axisCount);
    }

    if (mode === 'randa' || mode === 'sran' || mode === 'soflan') {
      const stepBeats = 0.25;
      const stepSec = (stepBeats * 60) / bpm;

      for (let s = 0; s < 16; s++) {
        const beat = measureStartBeat + s * stepBeats;
        const timeMs = beatToTimeMs(bpmTimeline, beat);
        const expected = config.density * stepSec;
        const base = Math.floor(expected);
        const count = Math.min(4, base + (rng() < expected - base ? 1 : 0));

        const chosen = new Set<number>();
        const isSranStyle = mode === 'sran';
        const preferred = !isSranStyle
          ? shuffleInPlace(keys.filter((k) => !prevLanes.has(k)), rng)
          : [];
        const fallback = shuffleInPlace(
          !isSranStyle ? keys.filter((k) => prevLanes.has(k)) : [...keys],
          rng
        );
        const candidates = [...preferred, ...fallback];

        // ソフランの段階加速中は縦連要素もわずかに許容して冥風の手応えを再現
        const guardMs =
          mode === 'randa'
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
        if (s % 2 === 0) tryPlaceScratch(beat);
      }
    } else if (mode === 'stairs') {
      const div = config.stairsDivision;
      const stepBeats = 4 / div;
      const stepSec = (stepBeats * 60) / bpm;

      for (let s = 0; s < div; s++) {
        const beat = measureStartBeat + s * stepBeats;
        const expected = config.density * stepSec;
        const count = Math.max(
          1,
          Math.min(2, Math.floor(expected) + (rng() < expected % 1 ? 1 : 0))
        );

        const mainLane = stairsOrder[stairsIdx];
        tryPlaceKeyNote(beat, mainLane, config.sranGuardMs);

        if (count >= 2) {
          const subIdx = (stairsIdx + 3) % 7;
          tryPlaceKeyNote(beat, stairsOrder[subIdx], config.sranGuardMs);
        }

        if (config.stairsTurn) {
          if (stairsIdx === 6) stairsDir = -1;
          else if (stairsIdx === 0) stairsDir = 1;
          stairsIdx += stairsDir;
        } else {
          stairsIdx = (stairsIdx + 1) % 7;
        }

        if (s % Math.max(1, Math.round(div / 8)) === 0) {
          tryPlaceScratch(beat);
        }
      }
    } else if (mode === 'gachi') {
      const stepBeats = 0.5;
      const stepSec = (stepBeats * 60) / bpm;

      for (let s = 0; s < 8; s++) {
        const beat = measureStartBeat + s * stepBeats;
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
    } else if (mode === 'zure') {
      // 16分乱打をベースに、指定確率で24/32/48分の微ズレや局所高速階段を差し込む
      const stepBeats = 0.25;
      const stepSec = (stepBeats * 60) / bpm;
      const microBeat = 4 / config.zureDivision;

      for (let s = 0; s < 16; s++) {
        const beat = measureStartBeat + s * stepBeats;
        const expected = config.density * stepSec;
        const base = Math.floor(expected);
        const count = Math.min(3, Math.max(1, base + (rng() < expected - base ? 1 : 0)));

        // 局所微ズレ階段（2〜3ノーツを微ズレ間隔で並べる）
        if (rng() < config.zureRate) {
          const burstLen = rng() < 0.45 ? 3 : 2;
          const startLane = 1 + Math.floor(rng() * (8 - burstLen));
          const dir = rng() < 0.5 ? 1 : -1;
          for (let b = 0; b < burstLen; b++) {
            const targetBeat = beat + b * microBeat;
            if (targetBeat < measureStartBeat + 4) {
              const lane = dir === 1 ? startLane + b : startLane + (burstLen - 1 - b);
              tryPlaceKeyNote(targetBeat, lane, config.sranGuardMs, false);
            }
          }
          if (s % 2 === 0) tryPlaceScratch(beat);
          continue;
        }

        const chosen = new Set<number>();
        const candidates = [
          ...shuffleInPlace(keys.filter((k) => !prevLanes.has(k)), rng),
          ...shuffleInPlace(keys.filter((k) => prevLanes.has(k)), rng),
        ];
        for (const lane of candidates) {
          if (chosen.size >= count) break;
          // 一定確率で半拍だけ微ズレさせる
          const jitter = chosen.size > 0 && rng() < config.zureRate * 0.6 ? microBeat : 0;
          const targetBeat = beat + jitter;
          if (targetBeat < measureStartBeat + 4) {
            if (tryPlaceKeyNote(targetBeat, lane, config.sranGuardMs)) {
              chosen.add(lane);
            }
          }
        }
        prevLanes = chosen;
        if (s % 2 === 0) tryPlaceScratch(beat);
      }
    } else if (mode === 'axis') {
      // 軸押し＋他レーン乱打 ＆ 一定確率でトリル/デニム区間
      const stepBeats = 0.25;
      const stepSec = (stepBeats * 60) / bpm;
      const useTrillBar = rng() < config.axisTrillRate;

      if (useTrillBar) {
        // 二重トリル / デニム風交互配置
        const isDenim = rng() < 0.45;
        const groupA = isDenim ? [1, 3, 5, 7] : shuffleInPlace([...keys], rng).slice(0, 2);
        const groupB = isDenim
          ? [2, 4, 6]
          : shuffleInPlace(keys.filter((k) => !groupA.includes(k)), rng).slice(0, 2);

        for (let s = 0; s < 16; s++) {
          const beat = measureStartBeat + s * stepBeats;
          const group = s % 2 === 0 ? groupA : groupB;
          const maxN = Math.max(1, Math.min(group.length, Math.round(config.density * stepSec)));
          for (let g = 0; g < maxN; g++) {
            tryPlaceKeyNote(beat, group[g], config.sranGuardMs, false);
          }
          if (s % 4 === 0) tryPlaceScratch(beat);
        }
      } else {
        const axisStepMod = config.axisDivision === 8 ? 2 : 1;
        const freeKeys = keys.filter((k) => !currentAxisLanes.includes(k));
        for (let s = 0; s < 16; s++) {
          const beat = measureStartBeat + s * stepBeats;
          const chosen = new Set<number>();

          if (s % axisStepMod === 0) {
            for (const ax of currentAxisLanes) {
              if (tryPlaceKeyNote(beat, ax, config.sranGuardMs, false)) {
                chosen.add(ax);
              }
            }
          }

          const expected = config.density * stepSec;
          const targetTotal = Math.min(4, Math.floor(expected) + (rng() < expected % 1 ? 1 : 0));
          const candidates = shuffleInPlace([...freeKeys], rng);
          for (const lane of candidates) {
            if (chosen.size >= targetTotal) break;
            if (tryPlaceKeyNote(beat, lane, config.sranGuardMs)) {
              chosen.add(lane);
            }
          }
          prevLanes = chosen;
          if (s % 2 === 0) tryPlaceScratch(beat);
        }
      }
    }
  }

  _state.prevLanes = Array.from(prevLanes);

  // 追加されたノーツ部分のみソート
  const newSlice = notes.slice(startNoteIdx);
  newSlice.sort((a, b) => (a.timeMs !== b.timeMs ? a.timeMs - b.timeMs : a.l - b.l));
  for (let i = 0; i < newSlice.length; i++) {
    notes[startNoteIdx + i] = newSlice[i];
  }

  // 追加分の小節棒グラフ集計
  const newStats: MeasureStat[] = plan.map((p) => ({
    measure: p.measureIdx + 1,
    normal: 0,
    cn: 0,
    scratch: 0,
    total: 0,
    mode: p.mode,
    bpm: p.bpm,
  }));

  for (const note of newSlice) {
    const localIdx = Math.floor((note.t - leadInBeats) / 4) - startMeasureIdx;
    if (localIdx < 0 || localIdx >= newStats.length) continue;
    const stat = newStats[localIdx];
    if (note.l === 0) stat.scratch++;
    else if (note.type === 1) stat.cn++;
    else stat.normal++;
    stat.total++;
  }

  measureStats.push(...newStats);
  chart.totalMeasures = startMeasureIdx + measureCount;
  chart.totalDurationMs = beatToTimeMs(bpmTimeline, leadInBeats + chart.totalMeasures * 4 + 2);
}

export function generateChart(rawConfig: GeneratorConfig): ChartData {
  const measures = rawConfig.infinite
    ? 32
    : Math.max(4, Math.min(1024, Math.round(rawConfig.measures)));
  const bpm = Math.max(60, Math.min(360, Math.round(rawConfig.bpm)));
  const soflanMinBpm = Math.max(40, Math.min(360, Math.round(rawConfig.soflanMinBpm)));
  const soflanMaxBpm = Math.max(40, Math.min(360, Math.round(rawConfig.soflanMaxBpm)));

  const config: GeneratorConfig = {
    ...rawConfig,
    measures: rawConfig.infinite ? rawConfig.measures : measures,
    bpm,
    soflanMinBpm,
    soflanMaxBpm,
  };

  const leadInBeats = 4;
  const usesSoflan =
    config.mode === 'soflan' ||
    (config.mode === 'mix' && config.mixModes.includes('soflan'));
  const referenceBpm = usesSoflan ? Math.max(soflanMinBpm, soflanMaxBpm) : bpm;
  const initialBpm =
    config.mode === 'soflan'
      ? resolveSoflanMeasureBpm(config, 0, measures)
      : bpm;

  const chart: ChartData = {
    config,
    leadInBeats,
    referenceBpm,
    bpmTimeline: [{ beat: 0, bpm: initialBpm, timeMs: 0 }],
    notes: [],
    measureStats: [],
    totalMeasures: 0,
    totalDurationMs: 0,
    _state: {
      nextId: 1,
      chunkIndex: 0,
      lastLaneEndMs: new Array<number>(8).fill(-1e9),
      activeCnEndMs: new Array<number>(8).fill(-1e9),
      prevLanes: [],
    },
  };

  generateChunkMeasures(chart, 0, measures);
  return chart;
}

// 無限モード用：再生を止めずに後ろへ指定小節数を継ぎ足す
export function appendInfiniteMeasures(chart: ChartData, extraMeasures = 16): void {
  generateChunkMeasures(chart, chart.totalMeasures, extraMeasures);
}