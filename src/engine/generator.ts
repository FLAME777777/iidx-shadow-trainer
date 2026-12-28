import { capDensity } from './densityGuard';
import { ALL_KEYS, laneDensityScale, usedKeys } from './keyLanes';
import { atLevel, contrastAt, getLevelMeta, modeDensity, topProgress } from './levels';
import type { LevelSpan } from './levels';
import { SLOPE_GAP_MS } from './chartTraits';
import { createRng } from './prng';
import { BMS_CN_UNIFORM, bmsCnBpm, bmsCnDensity, bmsCnLoadAt, bmsCnMaxHolds, isBmsCn } from './cnBms';
import { RELAY_GAP_BEATS, cnLengths, cnLoadAt, cnTapStep, breatherAt, isPlainHalf, startsCnAt } from './cnDesign';
import { applyLongNotes } from './longNotes';
import { overlayRensara } from './rensaraOverlay';
import { PHRASE_MEASURES, buildRensaraMeasure, rensaraPace, runBeats } from './rensaraPhrase';
import { applyScratchKeys } from './scratchKeys';
import type {
  BpmSegment,
  ChartData,
  ChartMode,
  ChartNote,
  DifficultyLevel,
  DrillPatternId,
  GachiDivision,
  GeneratorConfig,
  MeasureStat,
  MixableMode,
  PlacementOption,
  ReliefLevel,
} from './types';

export const MIXABLE_MODE_LABELS: Record<Exclude<ChartMode, 'mix'>, string> = {
  randa: '16分乱打',
  stairs: '階段',
  gachi: 'ガチ押し',
  chord: '同時押し',
  scratch: '皿曲',
  cn: 'CN特化',
  sran: 'S乱・縦連',
  zure: 'ズレ・認識難',
  soflan: 'ソフラン',
  axis: '軸・トリル',
  drill: 'パターン練習',
};

export const DRILL_PATTERN_LIST: {
  id: DrillPatternId;
  label: string;
  desc: string;
}[] = [
  { id: 'double-trill', label: '二重トリル', desc: '13-24 / 35-46 などの二重交互押し反復' },
  { id: 'denim', label: 'デニム・白黒交互', desc: '白鍵(1357)と黒鍵(246)の高速交互認識・処理' },
  { id: 'adjacent', label: '隣接・桂馬同時', desc: '1-2 / 3-4 / 5-6 / 6-7 隣り合う同時押しの反復' },
  { id: 'double-stairs', label: '螺旋・二重階段', desc: '折り返し螺旋と二重階段の反復' },
  { id: 'onehand-drill', label: '片手独立ドリル', desc: '1〜4鍵・4〜7鍵の片手階段＆片手トリル強化' },
  { id: 'scratch-pattern', label: '皿複合定型', desc: '表裏皿＋357同時・皿絡み交互の定番形反復' },
  { id: 'jack-pattern', label: '縦連＋ゴミ処理', desc: '2〜3連打の縦連を維持しながら別鍵盤を叩く練習' },
  { id: 'cn-stairs', label: 'CN固定階段・持ち替え', desc: '端鍵盤CNを押さえた階段＆交互CN持ち替え' },
];

export interface TrainingPreset {
  id: string;
  name: string;
  description: string;
  /** Lv.1 と Lv.16 の BPM。間は直線でつなぐ */
  bpm: LevelSpan;
  patch: Partial<GeneratorConfig>;
}

export const TRAINING_PRESETS: TrainingPreset[] = [
  {
    id: 'heavy-randa',
    name: '重乱打（BPM150〜190の16分）',
    description: '乱打の特性を保ったまま緩急と技術配置で段階強化',
    bpm: [150, 190],
    patch: { mode: 'randa', scratchRate: 0.08, cnEnabled: false },
  },
  {
    id: 'fast-randa',
    name: '高速物量乱打',
    description: '高BPM帯の16分物量耐性・高速認識',
    bpm: [170, 212],
    patch: { mode: 'randa', scratchRate: 0.1, cnEnabled: false },
  },
  {
    id: 'gachi-16th-st',
    name: 'ガチ押し（BPM120〜140の16分）',
    description: '1打2鍵前後が16分で続く腕押し',
    bpm: [118, 140],
    patch: { mode: 'gachi', gachiDivision: 16, gachiSran: true, scratchRate: 0.08, cnEnabled: false },
  },
  {
    id: 'gachi-physical',
    name: '高速ガチ押し（自動間隔・縦連あり）',
    description: 'レベル別に無理のない間隔を自動選択して腕押しフィジカルを鍛える',
    bpm: [236, 280],
    patch: { mode: 'gachi', gachiDivision: 'auto', gachiSran: true, scratchRate: 0.1, cnEnabled: false },
  },
  {
    id: 'chord-recognition',
    name: '重同時押し（認識力・視力検査）',
    description: '8分主体の同時押し。高いレベルでは16分が混ざる',
    bpm: [145, 190],
    patch: { mode: 'chord', scratchRate: 0.12, cnEnabled: false },
  },
  {
    id: 'scratch-complex',
    name: '皿複合（裏皿・2〜3枚皿）',
    description: '鍵盤と皿が絶え間なく絡む皿複合トレーニング',
    bpm: [138, 165],
    patch: { mode: 'scratch', scratchStyle: 'complex', scratchRhythm: '16', scratchRate: 0.45, cnEnabled: false },
  },
  {
    id: 'scratch-rensara-mix',
    name: '連皿（型を選べる）',
    description: '4小節のまとまりで、基本の形・反復・変化・締めを作る連皿特訓',
    bpm: [128, 172],
    patch: { mode: 'scratch', scratchStyle: 'rensara', scratchRhythm: 'musical-mix', scratchRate: 0.65, cnEnabled: false },
  },
  {
    id: 'cn-hold-tap',
    name: 'CN拘束＋鍵盤処理',
    description: '1本だけの長押しから、押さえながらの打鍵と持ち替えまで段階練習',
    bpm: [140, 175],
    patch: { mode: 'cn', cnStyle: 'hold-and-tap', scratchRate: 0.08 },
  },
  {
    id: 'cn-complex-mixed',
    name: 'CN複雑入れ替え・混合',
    description: '複数CNのズレ持ち替えと拘束処理の段階的トレーニング',
    bpm: [145, 180],
    patch: { mode: 'cn', cnStyle: 'mixed', scratchRate: 0.08 },
  },
  {
    id: 'stairs-24',
    name: '階段・折り返し',
    description: '16分から始め、Lv.10 以上は24分になる',
    bpm: [150, 182],
    patch: { mode: 'stairs', stairsDivision: 24, stairsTurn: true, stairsRandomize: false, scratchRate: 0.06, cnEnabled: false },
  },
  {
    id: 'stairs-32',
    name: '32分超高速階段・折り返し',
    description: 'Lv.10 以上は32分。低いレベルは24分までに抑える',
    bpm: [170, 200],
    patch: { mode: 'stairs', stairsDivision: 32, stairsTurn: true, stairsRandomize: false, scratchRate: 0.06, cnEnabled: false },
  },
  {
    id: 'sran-tateren',
    name: 'S乱・縦連対策',
    description: '縦連ガード付きS乱配置＋CN混入トレーニング',
    bpm: [122, 141],
    patch: { mode: 'sran', scratchRate: 0.1, cnEnabled: true, cnRate: 0.06 },
  },
  {
    id: 'zure-48',
    name: '微ズレ・認識難（48分混）',
    description: '16分乱打に24/48分の微ズレと局所階段を混入',
    bpm: [155, 200],
    patch: { mode: 'zure', zureDivision: 48, zureRate: 0.22, scratchRate: 0.1, cnEnabled: false },
  },
  {
    id: 'soflan-step',
    name: '段階加速ソフラン',
    description: '基本の速さから低速に落ち、2段で高速へ上がる。次は低速に落ちて戻る。32小節でひと回り',
    bpm: [160, 200],
    patch: { mode: 'soflan', soflanType: 'step-up', soflanMinBpm: 100, soflanMaxBpm: 200, scratchRate: 0.08, cnEnabled: false },
  },
  {
    id: 'axis-trill',
    name: '軸・トリル・デニム',
    description: '8分軸押し＋片手乱打＋二重トリル混入',
    bpm: [142, 200],
    patch: { mode: 'axis', axisCount: 1, axisDivision: 8, axisTrillRate: 0.25, scratchRate: 0.12, cnEnabled: false },
  },
  {
    id: 'drill-technique',
    name: 'パターン練習ドリル（定型難所反復）',
    description: '二重トリル・デニム・隣接・片手・CN固定階段などの反復',
    bpm: [108, 140],
    patch: { mode: 'drill', drillPattern: 'double-trill', drillMirrorAlternate: true, scratchRate: 0.1, cnEnabled: false },
  },
  {
    id: 'all-mix',
    name: '総合地力ミックス（4小節切替）',
    description: '乱打・階段・ガチ押し・同時押し・皿・CN・ズレ・軸の総合試験',
    bpm: [155, 195],
    patch: {
      mode: 'mix',
      mixBlockMeasures: 4,
      mixModes: ['randa', 'stairs', 'gachi', 'chord', 'scratch', 'cn', 'zure', 'axis'],
      scratchRate: 0.14,
      cnEnabled: true,
      cnRate: 0.05,
    },
  },
];

/** 階段の分割と BPM。1打の間隔がレベルに合うように選ぶ（ms） */
const STAIRS_GAP: Record<string, LevelSpan> = { 'stairs-24': [106, 55], 'stairs-32': [80, 50] };

function stairsPace(presetId: string, level: DifficultyLevel) {
  const gapMs = atLevel(STAIRS_GAP[presetId], level);
  const divisions = presetId === 'stairs-32' ? ([24, 32] as const) : ([16, 24] as const);
  const stairsDivision = level < 10 ? divisions[0] : divisions[1];
  return { stairsDivision, bpm: Math.round(240_000 / stairsDivision / gapMs) };
}

export function applyLevelScaling(
  prev: GeneratorConfig,
  level: DifficultyLevel,
  presetId?: string
): GeneratorConfig {
  const meta = getLevelMeta(level);
  const preset = presetId ? TRAINING_PRESETS.find((p) => p.id === presetId) : undefined;
  const merged: GeneratorConfig = preset ? { ...prev, ...preset.patch } : { ...prev };
  delete merged.rensaraOverlay;
  delete merged.scratchEase;

  const isRensara = merged.mode === 'scratch' && merged.scratchStyle === 'rensara';
  const pace = isRensara ? rensaraPace(merged, level) : undefined;
  let bpm = merged.bpm;
  let stairsDivision = merged.stairsDivision;
  if (preset && preset.id in STAIRS_GAP) ({ stairsDivision, bpm } = stairsPace(preset.id, level));
  else if (preset) bpm = pace?.bpm ?? Math.round(atLevel(preset.bpm, level));

  const isBms = isBmsCn(merged);
  if (isBms && preset) bpm = bmsCnBpm(level);

  const isSoflan = merged.mode === 'soflan';
  return {
    ...merged,
    level,
    bpm,
    density: Number((isBms ? bmsCnDensity(level) : (pace?.density ?? modeDensity(merged.mode, level))).toFixed(1)),
    chordAvgCount: meta.chordCount,
    // 縦連は、レベルが上がっても同じ鍵盤の間隔を縮めない
    sranGuardMs: merged.mode === 'sran' ? 95 : isBms ? getLevelMeta(16).sranGuardMs : meta.sranGuardMs,
    reliefLevel: meta.relief,
    cnMaxHolds: isBms ? 3 : meta.cnMaxHolds,
    stairsDivision,
    zureRate:
      preset && merged.mode === 'zure' ? Number((atLevel(ZURE_RATE, level) + ZURE_TOP_RATE * topProgress(level)).toFixed(2)) : merged.zureRate,
    cnStyle: preset && merged.mode === 'cn' && level <= 3 && !isBms ? 'hold-and-tap' : merged.cnStyle,
    soflanMinBpm: isSoflan ? Math.round(100 * meta.bpmScale) : merged.soflanMinBpm,
    soflanMaxBpm: isSoflan ? Math.round((bpm * atLevel(SOFLAN_FAST, level)) / 5) * 5 : merged.soflanMaxBpm,
  };
}

/**
 * レベルだけを変える。プリセットの既定値から利用者が変えた項目（MIX の選択、CN タイプなど）は残す。
 * BPM・密度などレベルに連動する値は、これまでどおりレベル側で決め直す。
 */
export function rescaleLevelKeepingEdits(
  prev: GeneratorConfig,
  level: DifficultyLevel,
  presetId?: string
): GeneratorConfig {
  const next = applyLevelScaling(prev, level, presetId);
  const preset = presetId ? TRAINING_PRESETS.find((p) => p.id === presetId) : undefined;
  if (!preset) return next;
  const untouched = applyLevelScaling(prev, prev.level, presetId);
  const edited = (Object.keys(preset.patch) as (keyof GeneratorConfig)[]).filter(
    (k) => JSON.stringify(prev[k]) !== JSON.stringify(untouched[k])
  );
  return { ...next, ...Object.fromEntries(edited.map((k) => [k, prev[k]])) };
}

// REV-15: 縦連モード（standard / strict / wild）に応じた同一レーン最小間隔(ms)を算出
export function resolveEffectiveJackGuardMs(
  sranGuardMs: number,
  jackMode: GeneratorConfig['jackMode']
): number {
  if (jackMode === 'strict') return Math.max(sranGuardMs, 75);
  if (jackMode === 'wild') return Math.min(sranGuardMs, 20);
  return sranGuardMs;
}

// ガチ押し用：レベルごとの安全下限(gachiMinMs)を守りつつ目標間隔に最も近い分割を選択（4分まで安全フォールバック）
export function resolveGachiDivision(
  bpm: number,
  setting: GachiDivision,
  level: DifficultyLevel
): 4 | 8 | 12 | 16 {
  if (setting !== 'auto') return setting;
  const meta = getLevelMeta(level);
  const candidates: (4 | 8 | 12 | 16)[] = [4, 8, 12, 16];
  const valid = candidates.filter((div) => ((4 / div) * 60_000) / bpm >= meta.gachiMinMs);
  const pool = valid.length > 0 ? valid : [4 as const];

  let best: 4 | 8 | 12 | 16 = pool[0];
  let bestDiff = Infinity;
  for (const div of pool) {
    const ms = ((4 / div) * 60_000) / bpm;
    const diff = Math.abs(ms - meta.gachiTargetMs);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = div;
    }
  }
  return best;
}

export function getGachiIntervalInfo(
  bpm: number,
  setting: GachiDivision,
  level: DifficultyLevel
): {
  div: 4 | 8 | 12 | 16;
  intervalMs: number;
  equiv16thBpm: number;
  equiv8thBpm: number;
  belowMinWarning: boolean;
  minAllowedMs: number;
} {
  const meta = getLevelMeta(level);
  const div = resolveGachiDivision(bpm, setting, level);
  const stepBeats = 4 / div;
  const intervalMs = (stepBeats * 60_000) / bpm;
  const equiv16thBpm = Math.round(15_000 / intervalMs);
  const equiv8thBpm = Math.round(30_000 / intervalMs);
  return {
    div,
    intervalMs,
    equiv16thBpm,
    equiv8thBpm,
    belowMinWarning: intervalMs < meta.gachiMinMs - 0.1,
    minAllowedMs: meta.gachiMinMs,
  };
}

// 実測の平均密度＆1秒スライディング窓での最大瞬間密度を算出
export function computeActualDensityStats(
  notes: ChartNote[],
  bpmTimeline: BpmSegment[],
  leadInBeats: number,
  totalMeasures: number,
  playbackRate = 1.0
): { avgDensity: number; peakDensity: number } {
  if (notes.length === 0 || totalMeasures <= 0) {
    return { avgDensity: 0, peakDensity: 0 };
  }
  const startMs = beatToTimeMs(bpmTimeline, leadInBeats);
  const endMs = beatToTimeMs(bpmTimeline, leadInBeats + totalMeasures * 4);
  const playableSec = Math.max(0.5, (endMs - startMs) / 1000 / Math.max(0.25, playbackRate));
  const avgDensity = notes.length / playableSec;

  const windowChartMs = 1000 * Math.max(0.25, playbackRate);
  let left = 0;
  let peak = 0;
  for (let right = 0; right < notes.length; right++) {
    while (notes[right].timeMs - notes[left].timeMs > windowChartMs) {
      left++;
    }
    const count = right - left + 1;
    if (count > peak) peak = count;
  }

  return {
    avgDensity: Number(avgDensity.toFixed(1)),
    peakDensity: peak,
  };
}

// --- 10種の配置オプション変換エンジン ---

export interface PlacementProcessor {
  process: (notes: ChartNote[]) => ChartNote[];
}

export function createPlacementProcessor(
  placement: PlacementOption,
  placementSeed: number,
  sranGuardMs: number,
  leadInBeats: number,
  /** 使う鍵盤と皿絡みの指定。入れ替えたあとも守る */
  config?: GeneratorConfig
): PlacementProcessor {
  const keys = config ? usedKeys(config) : ALL_KEYS;
  const rng = createRng(placementSeed);
  const laneMap = (to: (index: number) => number): number[] => {
    const map = [0, 1, 2, 3, 4, 5, 6, 7];
    keys.forEach((k, i) => {
      map[k] = keys[to(i)];
    });
    return map;
  };
  const mirrorMap = laneMap((i) => keys.length - 1 - i);

  let staticMap: number[] | null = null;
  if (placement === 'regular') {
    staticMap = laneMap((i) => i);
  } else if (placement === 'mirror') {
    staticMap = mirrorMap;
  } else if (placement === 'random') {
    const order = shuffleInPlace(
      keys.map((_, i) => i),
      rng
    );
    staticMap = laneMap((i) => order[i]);
  } else if (placement === 'r-random') {
    const n = keys.length;
    const shift = 1 + Math.floor(rng() * (n - 1));
    const reversed = rng() < 0.5;
    staticMap = laneMap((i) => {
      const shifted = (i + shift) % n;
      return reversed ? n - 1 - shifted : shifted;
    });
  }

  const lastLaneEndMs = new Array<number>(8).fill(-1e9);
  const activeCnEndMs = new Array<number>(8).fill(-1e9);
  let lastScratchMs = -1e9;

  const process = (inputNotes: ChartNote[]): ChartNote[] => {
    if (staticMap) {
      return inputNotes.map((n) => ({ ...n, l: staticMap![n.l] ?? n.l }));
    }

    if (placement === 'no-scratch') {
      return inputNotes.filter((n) => n.l !== 0).map((n) => ({ ...n }));
    }

    const groups: ChartNote[][] = [];
    for (const note of inputNotes) {
      const lastGroup = groups[groups.length - 1];
      if (lastGroup && Math.abs(lastGroup[0].timeMs - note.timeMs) < 0.5) {
        lastGroup.push(note);
      } else {
        groups.push([note]);
      }
    }

    const out: ChartNote[] = [];

    if (placement === 'alt-mirror') {
      for (const group of groups) {
        const timeMs = group[0].timeMs;
        const mIdx = Math.floor((group[0].t - leadInBeats) / 4);
        const mirrored = Math.floor(mIdx / 2) % 2 === 1;
        const usedInGroup = new Set<number>();

        for (const note of group) {
          if (note.l === 0) {
            out.push({ ...note });
            continue;
          }
          let targetLane = mirrored ? mirrorMap[note.l] : note.l;
          if (activeCnEndMs[targetLane] > timeMs || usedInGroup.has(targetLane)) {
            const fallback = keys.find(
              (k) => activeCnEndMs[k] <= timeMs && !usedInGroup.has(k)
            );
            if (fallback === undefined) continue;
            targetLane = fallback;
          }
          usedInGroup.add(targetLane);
          const endMs = note.endTimeMs ?? note.timeMs;
          if (note.type === 1) activeCnEndMs[targetLane] = endMs;
          out.push({ ...note, l: targetLane });
        }
      }
      return out;
    }

    if (placement === 'all-scratch') {
      for (const group of groups) {
        const timeMs = group[0].timeMs;
        const hasScratch = group.some((n) => n.l === 0);
        if (hasScratch) {
          // BSS・MSS を回している間は、ほかの皿を重ねない
          lastScratchMs = Math.max(...group.filter((n) => n.l === 0).map((n) => n.endTimeMs ?? timeMs));
          for (const n of group) out.push({ ...n });
          continue;
        }

        const candidateIdx = group.findIndex((n) => n.type === 0 && n.l >= 1);
        if (candidateIdx >= 0 && timeMs - lastScratchMs >= 28) {
          lastScratchMs = timeMs;
          for (let i = 0; i < group.length; i++) {
            out.push(i === candidateIdx ? { ...group[i], l: 0 } : { ...group[i] });
          }
        } else {
          for (const n of group) out.push({ ...n });
        }
      }
      out.sort((a, b) => (a.timeMs !== b.timeMs ? a.timeMs - b.timeMs : a.l - b.l));
      return out;
    }

    const guardMs =
      placement === 's-random-pure'
        ? 1
        : placement === 'h-random'
          ? Math.max(sranGuardMs * 1.9, 120)
          : sranGuardMs;

    for (const group of groups) {
      const timeMs = group[0].timeMs;
      const scratches = group.filter((n) => n.l === 0);
      const keyNotes = group.filter((n) => n.l >= 1);

      for (const sc of scratches) out.push({ ...sc });
      if (keyNotes.length === 0) continue;

      const freeLanes = keys.filter((k) => activeCnEndMs[k] <= timeMs);
      const safe = freeLanes.filter((k) => timeMs - lastLaneEndMs[k] >= guardMs);
      const unsafe = freeLanes.filter((k) => timeMs - lastLaneEndMs[k] < guardMs);

      shuffleInPlace(safe, rng);
      if (placement === 'h-random') {
        unsafe.sort((a, b) => lastLaneEndMs[a] - lastLaneEndMs[b]);
      } else {
        shuffleInPlace(unsafe, rng);
      }

      const pool = [...safe, ...unsafe];
      for (let i = 0; i < keyNotes.length; i++) {
        if (i >= pool.length) break;
        const note = keyNotes[i];
        const targetLane = pool[i];
        const endMs = note.endTimeMs ?? note.timeMs;
        lastLaneEndMs[targetLane] = endMs;
        if (note.type === 1) activeCnEndMs[targetLane] = endMs;
        out.push({ ...note, l: targetLane });
      }
    }

    out.sort((a, b) => (a.timeMs !== b.timeMs ? a.timeMs - b.timeMs : a.l - b.l));
    return out;
  };

  // 入れ替えで皿絡みの左右が崩れるので、皿と同時の鍵盤だけ選び直す
  const side = config?.scratchKeys === 'left' || config?.scratchKeys === 'right';
  if (!config || !side || ['regular', 'all-scratch', 'no-scratch'].includes(placement)) {
    return { process };
  }
  const laneEndMs = new Array<number>(8).fill(-1e9);
  return {
    process: (notes) => {
      const next = applyScratchKeys(process(notes), config, { guardMs: sranGuardMs, laneEndMs });
      for (const n of next) laneEndMs[n.l] = Math.max(laneEndMs[n.l], n.endTimeMs ?? n.timeMs);
      return next;
    },
  };
}

export function rebuildMeasureStats(
  baseStats: MeasureStat[],
  notes: ChartNote[],
  leadInBeats: number
): MeasureStat[] {
  const next: MeasureStat[] = baseStats.map((s) => ({
    ...s,
    normal: 0,
    cn: 0,
    scratch: 0,
    total: 0,
  }));

  for (const note of notes) {
    const mIdx = Math.floor((note.t - leadInBeats) / 4);
    if (mIdx < 0 || mIdx >= next.length) continue;
    const stat = next[mIdx];
    if (note.l === 0) stat.scratch++;
    else if (note.type === 1) stat.cn++;
    else stat.normal++;
    stat.total++;
  }
  return next;
}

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
  if (seg.stop) return { beat: seg.beat, bpm: seg.bpm };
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

function weightedOrderKeys(
  lanes: number[],
  handBalance: number,
  rng: () => number
): number[] {
  if (Math.abs(handBalance) < 0.05) {
    return shuffleInPlace([...lanes], rng);
  }
  return [...lanes]
    .map((lane) => {
      const pos = (lane - 4) / 3;
      const weight = Math.max(0.15, 1 + pos * handBalance * 1.45);
      const score = -Math.log(Math.max(1e-6, rng())) / weight;
      return { lane, score };
    })
    .sort((a, b) => a.score - b.score)
    .map((x) => x.lane);
}

/** 濃い所を長く続ける譜面か。乱打・ディレイと、その2つだけの混合 */
export const isEndurance = (config: Pick<GeneratorConfig, 'mode' | 'mixModes' | 'rensaraOverlay'>): boolean =>
  config.mode === 'randa' ||
  config.mode === 'zure' ||
  (config.mode === 'mix' &&
    !config.rensaraOverlay &&
    config.mixModes.includes('randa') &&
    config.mixModes.includes('zure') &&
    config.mixModes.every((m) => m === 'randa' || m === 'zure'));

/** 量をそろえるときの揺らぎ（ノーツ数） */
const EVEN_KEYS_JITTER = 3;

/**
 * Lv.12 までの16小節の起伏。平均は1で、4小節の谷と3小節の山を持つ。
 * 実譜面は ☆9 でも、4秒の山が平均の1.4倍、8秒の谷が平均の0.75倍ほどある。
 */
const BASE_WAVE = [0.95, 1.05, 1.0, 1.1, 0.68, 0.68, 0.72, 0.85, 1.0, 1.05, 1.1, 1.0, 1.4, 1.5, 1.45, 0.55];
const BASE_WAVE_DEPTH: LevelSpan = [0.9, 1.1];
/** この高さより低い小節は谷とみなし、1打に1鍵は置く系統でも打鍵を減らす */
const VALLEY_WAVE = 0.9;
/**
 * Lv.13 から近づけていく、濃淡の強い起伏。平均は1で、3小節の山（約2割の時間）と平均の65%ほどの谷を持つ。
 * 実譜面の ☆12 S〜S+ は、山が平均の1.4〜2倍。
 */
const CONTRAST_WAVE = [1.0, 1.05, 0.9, 1.0, 0.6, 0.6, 0.6, 0.65, 0.85, 0.9, 0.95, 1.05, 1.6, 1.8, 1.8, 0.65];
/**
 * 乱打とディレイの起伏。立ち上がり4小節・持久区間20小節・谷8小節で、BPM 190 なら約40秒でひと回りする。
 * 実譜面の ☆12 S+ は、22〜26打/秒が20〜35秒続く区間を1曲に2〜3回持ち、谷でも8打/秒を切らない。
 */
const ENDURANCE_WAVE = [
  0.8, 0.9, 1.0, 1.05,
  1.15, 1.2, 1.1, 1.25, 1.15, 1.25, 1.35, 1.1, 1.15, 1.2, 1.25, 1.15, 1.2, 1.1, 1.25, 1.2, 1.25, 1.35, 1.4, 1.3,
  0.6, 0.6, 0.65, 0.6, 0.65, 0.7, 0.75, 0.8,
];
/** CN の始点・終点のすぐ後とみなす時間 */
const CN_EDGE_MS = 110;
/** CN のある区間とない区間に分ける所での、小節ごとの起伏の深さ */
const CN_SPLIT_WAVE = 0.45;
/** CN のない区間の量。CN に邪魔されず全部置けるので、そのままだと山が実譜面を超える */
const CN_PLAIN_SCALE = 0.86;
/** 山とみなす起伏の高さ */
const PEAK_WAVE = 1.35;
/** Lv.11 までの乱打の、山の高さと谷の深さの割合。山は打鍵の偶然の偏りが加わるので、ほかの系統より低くする */
const RANDA_DEPTH = { peak: 0.6, valley: 1.2 };
/** Lv.12 までのズレの譜面の、密度の割合と起伏の深さ。平均を下げて、山は残す */
const ZURE_EASE: LevelSpan = [0.92, 0.86];
const ZURE_WAVE_DEPTH = 1.1;
/** Lv.12 までの階段の、階段を流す拍数（1小節のうち）。残りは8分にする。24分は8分にしたときの減り方が大きいので、長く流す */
const STAIRS_BEATS = { 16: { regular: 3, valley: 1 }, 24: { regular: 3.25, valley: 1.75 } };
/** 山の小節で、8分ごとにもう1鍵重ねる割合 */
const STAIRS_PEAK_BACKING: LevelSpan = [0.3, 0.9];

/** ズレを固める小節での、打鍵ごとにズレを置く確率 */
const ZURE_LOCAL_RATE = 0.3;
/** その小節で、ズレに関わるノーツが占める割合 ÷ 確率 */
const ZURE_SHARE_PER_RATE = 1.5;
/** 設定の密度に対する、実際の密度。ズレの分だけ多い */
const ZURE_DENSITY_SCALE = 1.27;
/** ズレの混ぜ具合。全体のノーツに占める割合のつもりで決める */
const ZURE_RATE: LevelSpan = [0.05, 0.18];
/** Lv.13 からの差し引き。ズレの割合は、ディレイの譜面とみなせる15%を少し上回るだけにする。実譜面の最大は9% */
const ZURE_TOP_RATE = -0.02;
/** ズレの譜面で、2つ前の打鍵と同じ鍵へ戻しにいく確率。できた譜面では、戻る割合が10〜15%になる */
const ZURE_TURN_CHANCE = 0.16;
/** 乱打に混ぜる、直前と同じ鍵盤も選べる打鍵の割合。実譜面の乱打の縦連率は、中央値でほぼ0% */
const MICRO_JACK_CHANCE = 0.03;
/** 拍の頭に和音を寄せる量（16分4つぶん、合計0）と、1打の鍵数の散らばり */
const CHORD_ACCENT = [1.2, -0.5, 0.1, -0.8];
const CHORD_SPREAD = 2.2;
/** その強さ。実譜面では ☆10 でも、打鍵の3割ほどが2鍵以上になる。Lv.13 からの乱打は1まで強める */
const CHORD_AMOUNT: LevelSpan = [0.3, 0.6];
/** 軸と軸の間を、少なくとも1鍵で埋める確率 */
const AXIS_BETWEEN_CHANCE: LevelSpan = [0.7, 0.9];
/** 軸・トリルの起伏を強める指数（Lv.12 まで）。1打に1鍵は置くので、そのままだと山も谷も浅くなる */
const AXIS_WAVE_POWER = 1.4;
/** トリルの小節で、後半を8分に落として手を休める確率（Lv.12 まで、山を除く） */
const TRILL_REST_CHANCE = 0.4;
/**
 * ガチ押しを続ける小節（16小節のうち）。実譜面のガチ押しも、曲の一部に固まって出る。
 * 残りの小節は手を休める所で、設定の密度が全体の平均になるように薄くする。
 */
const GACHI_ZONE = [2, 3, 10, 11, 12, 13, 14];
const GACHI_ZONE_HIGH = [1, 2, 3, 9, 10, 11, 12, 13, 14];
const GACHI_ZONE_HIGH_FROM = 9;
/** ガチ押しの小節の、1打の平均鍵数 */
const GACHI_ZONE_KEYS: LevelSpan = [1.9, 2.1];
/** Lv.13 からさらに足す鍵数。Lv.16 で全部足す */
const GACHI_ZONE_TOP_KEYS = 0.15;
/** 混合の坂で、1小節のうち坂を流す拍の数。残りは8分で手を戻す。Lv.12 からは切らない */
const slopeBeats = (level: DifficultyLevel): number => (level <= 9 ? 2 : level <= 11 ? 3 : 4);
/** 階段で、拍の頭にもう1鍵を添える確率 */
const STAIRS_BACKING: LevelSpan = [0.3, 0.6];
/** 乱打で、2つ前の打鍵の鍵盤も避ける確率。和音が増える高いレベルでは少し上げる。実譜面にもある折り返しは残す */
const RANDA_REST_CHANCE = 0.5;

/** 最も速い所の、基本の速さに対する倍率。速くなる実譜面の中央値は1.4倍。元が速い高レベルは抑える */
const SOFLAN_FAST: LevelSpan = [1.4, 1.25];

function resolveSoflanMeasureBpm(
  config: GeneratorConfig,
  localMeasureIndex: number,
  blockMeasures: number
): number {
  const minB = Math.min(config.soflanMinBpm, config.soflanMaxBpm);
  const maxB = Math.max(config.soflanMinBpm, config.soflanMaxBpm);
  const span = Math.max(1, maxB - minB);

  if (config.soflanType === 'step-up') {
    // 混合では、番が回ってくるたびに低速・高速・基本のどれか1つ。1回の番の中で上げきると、変化が毎分25回を超える
    if (config.mode === 'mix') return [minB, maxB, config.bpm][Math.floor(localMeasureIndex / 8) % 3];
    const pos = localMeasureIndex % 32;
    // 後ろの16小節は、低速に落ちて戻るだけ。毎回高速まで上げると、変化の回数が実譜面より多くなる
    if (pos >= 16) return pos >= 21 && pos < 25 ? minB : config.bpm;
    if (pos < 4 || pos >= 12) return config.bpm;
    return pos < 7 ? minB : pos < 9 ? Math.round((minB + span * 0.5) / 5) * 5 : maxB;
  }

  if (config.soflanType === 'rapid-ramp') {
    const cycle = 8;
    const pos = localMeasureIndex % cycle;
    if (pos < 5) {
      const ratio = pos / 4;
      return Math.round(minB + span * ratio);
    }
    return maxB;
  }

  const half = Math.max(2, Math.min(4, Math.floor(blockMeasures / 2) || 2));
  return Math.floor(localMeasureIndex / half) % 2 === 0 ? minB : maxB;
}

/** 縦連を固める小節（16小節のうち）。山とは重ねない。厚い同時押しの中では、縦連ではなくガチ押しになるため */
const SRAN_ZONE = [1, 2, 3, 8, 9, 10];
/** その小節の、1打の平均鍵数の上限 */
const SRAN_ZONE_KEYS = 1.4;
/** その小節で、縦連を始める割合 */
const SRAN_START_CHANCE: LevelSpan = [0.29, 0.42];
/** n 回続いた鍵盤をもう1回続ける割合（n = 2 から）。3連になりやすく、4連は少なめにする */
const SRAN_KEEP_CHANCE = [0.5, 0.25];
/** 長い縦連を選んだときの割合。最大8回 */
const SRAN_LONG_KEEP_CHANCE = [0.75, 0.75, 0.75, 0.7, 0.6, 0.5];

/** 連皿の譜面で、鍵盤の側に付ける起伏の強さ */
const RENSARA_KEY_WAVE = 0.8;
/** 皿複合の、皿を置く確率の倍率。実譜面の皿は ☆9 で毎秒1.8枚、☆12 S+ で4.5枚ほど */
const SCRATCH_AMOUNT: LevelSpan = [0.55, 1.35];

/** 連皿が続く間の、1打の上限 */
const RENSARA_MAX_KEYS: Record<ReliefLevel, number> = { standard: 1, hard: 2, none: 3 };

function generateChunkMeasures(
  chart: ChartData,
  startMeasureIdx: number,
  measureCount: number
): void {
  const { config, leadInBeats, bpmTimeline, notes, measureStats, _state } = chart;
  const rng = createRng((config.seed + _state.chunkIndex * 7919) >>> 0);
  _state.chunkIndex++;

  const keys = usedKeys(config);
  const keyCount = keys.length;
  const limited = keyCount < ALL_KEYS.length;
  const density = config.density * laneDensityScale(config);
  const effectiveJackGuardMs = resolveEffectiveJackGuardMs(config.sranGuardMs, config.jackMode);
  const strictFloorMs = config.jackMode === 'strict' ? effectiveJackGuardMs : 0;
  const levelMeta = getLevelMeta(config.level);
  const blockSize = config.mode === 'mix' ? config.mixBlockMeasures : Math.max(4, measureCount);
  const activeMixPool: MixableMode[] =
    config.mixModes.length > 0 ? config.mixModes : ['randa', 'stairs', 'chord'];

  const reliefStrength =
    config.reliefLevel === 'standard' ? 1.0 : config.reliefLevel === 'hard' ? 0.45 : 0.0;
  const blendRelief = (targetFactor: number): number =>
    1.0 - (1.0 - targetFactor) * reliefStrength;

  const plan: { mode: Exclude<ChartMode, 'mix'>; bpm: number; measureIdx: number }[] = [];
  for (let i = 0; i < measureCount; i++) {
    const mIdx = startMeasureIdx + i;
    const mBeat = leadInBeats + mIdx * 4;

    let mode: Exclude<ChartMode, 'mix'>;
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

  const getActiveCnLanes = (timeMs: number): number[] => {
    const res: number[] = [];
    for (let lane = 1; lane <= 7; lane++) {
      if (_state.activeCnEndMs[lane] > timeMs) res.push(lane);
    }
    return res;
  };

  const applyCnRelief = (rawCount: number, timeMs: number): number => {
    if (reliefStrength === 0) return rawCount;
    const active = countActiveCn(timeMs);
    if (active === 0) return rawCount;
    if (active === 1) {
      const mult = blendRelief(0.7);
      const cap = config.reliefLevel === 'standard' ? 2 : 3;
      return Math.min(cap, Math.max(0, Math.round(rawCount * mult)));
    }
    if (active === 2) {
      const mult = blendRelief(0.48);
      return Math.max(0, Math.round(rawCount * mult));
    }
    const mult = blendRelief(0.35);
    return Math.min(2, Math.max(0, Math.round(rawCount * mult)));
  };

  const canPlaceLane = (lane: number, timeMs: number, guardMs: number): boolean => {
    const appliedGuard = lane === 0 ? guardMs : Math.max(guardMs, strictFloorMs);
    return timeMs - _state.lastLaneEndMs[lane] >= appliedGuard;
  };

  const tryPlaceExplicitCn = (
    beat: number,
    lane: number,
    lengthBeats: number,
    guardMs: number
  ): boolean => {
    const timeMs = beatToTimeMs(bpmTimeline, beat);
    if (!canPlaceLane(lane, timeMs, guardMs)) return false;

    const endBeat = Math.min(endBeatLimit, beat + lengthBeats);
    if (endBeat - beat < 0.25) return false;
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
      const lenCandidates = (
        config.cnLength === 'long' ? [2, 3, 4] : config.cnLength === 'short' ? [0.5, 0.75] : [0.5, 1.0, 1.5, 2.0]
      ).filter((l) => l <= remainingBeats);
      const cnBeats = lenCandidates[Math.floor(rng() * lenCandidates.length)] ?? 0.5;
      return tryPlaceExplicitCn(beat, lane, cnBeats, guardMs);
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

  const tryPlaceScratch = (beat: number, forceProb?: number, customGuardMs?: number): boolean => {
    const prob = forceProb ?? config.scratchRate;
    if (prob <= 0) return false;
    const timeMs = beatToTimeMs(bpmTimeline, beat);
    const scratchGuard = customGuardMs ?? Math.max(config.sranGuardMs, 105);
    if (canPlaceLane(0, timeMs, scratchGuard) && rng() < prob) {
      notes.push({
        id: _state.nextId++,
        t: beat,
        timeMs,
        l: 0,
        type: 0,
      });
      _state.lastLaneEndMs[0] = timeMs;
      return true;
    }
    return false;
  };

  // 鍵盤ごとの量をそろえるときは、ここまでに少ない鍵盤ほど先に選ぶ（少しだけ揺らして単調さを避ける）
  const laneLoad = new Array<number>(8).fill(0);
  for (const n of notes) laneLoad[n.l]++;
  let counted = notes.length;
  const orderKeys = (lanes: number[]): number[] => {
    if (!config.evenKeys) return weightedOrderKeys(lanes, config.handBalance, rng);
    for (; counted < notes.length; counted++) laneLoad[notes[counted].l]++;
    return lanes
      .map((lane) => ({ lane, score: laneLoad[lane] + rng() * EVEN_KEYS_JITTER }))
      .sort((a, b) => a.score - b.score)
      .map((x) => x.lane);
  };

  const randaMaxSimul = levelMeta.randaMaxSimul;

  let prevLanes = new Set<number>(_state.prevLanes);
  let prevEmptyLanes = new Set<number>();
  let stairsOrder = [...keys];
  let stairsIdx = 0;
  let stairsDir = 1;
  let currentAxisLanes: number[] = [keys[0]];

  /**
   * 連皿の1小節。皿が続く間は、鍵盤を皿と同じ刻みにそろえて減らし、8分の位置に多めに置く。
   * 皿のない所は、ふだんどおり16分の刻みで置く。
   */
  const placeRensaraMeasure = (measureIdx: number, bpm: number, keyDensity: number): void => {
    const measureStartBeat = leadInBeats + measureIdx * 4;
    const isMix = config.mode === 'mix' && activeMixPool.length > 1;
    // 混合では、連皿の番が来た小節だけを数える
    const inBlock = isMix ? measureIdx % blockSize : measureIdx;
    const turn = isMix ? Math.floor(measureIdx / (blockSize * activeMixPool.length)) : 0;
    const phrase = turn * Math.ceil(blockSize / PHRASE_MEASURES) + Math.floor(inBlock / PHRASE_MEASURES);
    const runs = buildRensaraMeasure(config, bpm, phrase, inBlock % PHRASE_MEASURES, isMix);

    const steps: { offset: number; lengthBeats: number; share?: number }[] = [];
    for (const run of runs) {
      for (const offset of runBeats(run)) {
        // 間隔は並びを作るときに守っているので、ここでは二重に置かないことだけを確かめる
        if (!tryPlaceScratch(measureStartBeat + offset, 1.0, 28)) continue;
        steps.push({ offset, lengthBeats: 1 / run.perBeat, share: run.keyShare });
      }
    }
    for (let s = 0; s < 16; s++) {
      const offset = s * 0.25;
      if (runs.every((r) => offset <= r.from - 0.2 || offset >= r.to + 0.2)) {
        steps.push({ offset, lengthBeats: 0.25 });
      }
    }
    steps.sort((a, b) => a.offset - b.offset);

    const { reliefLevel } = config;
    for (const { offset, lengthBeats, share } of steps) {
      const beat = measureStartBeat + offset;
      const stepSec = (lengthBeats * 60) / bpm;
      const onEighth = Math.abs(offset * 2 - Math.round(offset * 2)) < 1e-6;
      const weight = share === undefined ? 1 : share * (onEighth ? 1.3 : 0.7);
      const expected = keyDensity * weight * stepSec;
      const base = Math.floor(expected);
      const cap = share === undefined ? 3 : RENSARA_MAX_KEYS[reliefLevel];
      const rawCount = Math.min(cap, randaMaxSimul, base + (rng() < expected - base ? 1 : 0));
      const count = applyCnRelief(rawCount, beatToTimeMs(bpmTimeline, beat));
      const chosen = new Set<number>();
      const candidates = [
        ...orderKeys(keys.filter((k) => !prevLanes.has(k))),
        ...orderKeys(keys.filter((k) => prevLanes.has(k))),
      ];
      for (const lane of candidates) {
        if (chosen.size >= count) break;
        if (tryPlaceKeyNote(beat, lane, Math.min(config.sranGuardMs, stepSec * 1000 * 0.9))) {
          chosen.add(lane);
        }
      }
      prevLanes = chosen;
    }
  };

  const contrast = contrastAt(config.level);
  const chordAmount = atLevel(CHORD_AMOUNT, config.level);
  /** 16分の s 番目に置く鍵数の増減。拍の頭を厚くして、裏を薄くする */
  const chordShape = (s: number, amount: number) =>
    amount * (CHORD_ACCENT[s % 4] + (rng() - 0.5) * CHORD_SPREAD);
  /** 縦連の系統で、鍵盤ごとに今続いている回数 */
  const jackRun = new Array<number>(8).fill(0);
  const keepChance = (run: number): number =>
    run <= 1
      ? atLevel(SRAN_START_CHANCE, config.level)
      : (config.jackRun === 'long' ? SRAN_LONG_KEEP_CHANCE : SRAN_KEEP_CHANCE)[run - 2] ?? 0;
  const endurance = isEndurance(config);
  const wave = endurance ? ENDURANCE_WAVE : CONTRAST_WAVE;
  /** 混合では、ズレの小節も乱打の小節と同じ密度にそろえる */
  const zureScale = endurance && config.mode === 'mix' ? 1 : ZURE_DENSITY_SCALE;
  /** 乱打で、縦連を避けて置けなかった数。続く打鍵で返す */
  let randaOwed = 0;
  /** ズレの譜面で、目標より多く置いた数 */
  let zureSurplus = 0;
  /** 隣り合う鍵盤を size 個。直前に使った鍵盤を含むものは選ばない */
  const pickZureBurst = (size: number, isFree: (lane: number, order: number) => boolean): number[] | null => {
    const length = Math.min(size, keyCount);
    const options: number[][] = [];
    for (let from = 0; from + length <= keyCount; from++) {
      const lanes = keys.slice(from, from + length);
      for (const order of [lanes, [...lanes].reverse()]) if (order.every(isFree)) options.push(order);
    }
    if (options.length > 0) return options[Math.floor(rng() * options.length)];
    return length > 2 ? pickZureBurst(2, isFree) : null;
  };

  const startNoteIdx = notes.length;
  const laneEndBefore = [..._state.lastLaneEndMs];

  for (let i = 0; i < plan.length; i++) {
    const { mode, bpm, measureIdx } = plan[i];
    const measureStartBeat = leadInBeats + measureIdx * 4;
    const gentle = 1 + (BASE_WAVE[measureIdx % BASE_WAVE.length] - 1) * atLevel(BASE_WAVE_DEPTH, config.level);
    const barWave =
      gentle + (wave[measureIdx % wave.length] - gentle) * contrast;
    const isPeak = barWave > PEAK_WAVE;
    const isValley = contrast === 0 && barWave < VALLEY_WAVE;

    if (i === 0 || plan[i - 1].mode !== mode || measureIdx % 4 === 0) {
      stairsOrder = config.stairsRandomize ? shuffleInPlace([...keys], rng) : [...keys];
      const axisCandidates = orderKeys(keys);
      currentAxisLanes = axisCandidates.slice(0, Math.min(config.axisCount, Math.max(1, keyCount - 1)));
    }

    if (mode === 'randa' || mode === 'sran' || mode === 'soflan') {
      // 乱打系は「同時押し上限」を守り、低BPM×高密度では24分/32分高速乱打へ自動昇格して全押し崩壊を防ぐ
      const rawSoflanFactor =
        mode === 'soflan' && bpm < chart.referenceBpm * 0.85
          ? 0.52 + 0.48 * (bpm / chart.referenceBpm)
          : 1.0;
      const soflanRelief = blendRelief(rawSoflanFactor);
      const waveDepth =
        config.mode === 'randa' && config.level < 12 ? (barWave > 1 ? RANDA_DEPTH.peak : RANDA_DEPTH.valley) : 1;
      const effectiveDensity = density * (1 + (barWave - 1) * waveDepth) * soflanRelief;

      const slotsPerSec16 = (bpm / 60) * 4;
      const notesPer16th = effectiveDensity / slotsPerSec16;

      let div = 16;
      // 縦連の山は、刻みを細かくすると縦連でなくなるので、16分のまま1打の鍵数で濃くする
      if (mode === 'randa') {
        if (notesPer16th > randaMaxSimul * 0.92) {
          div = 32; // 超高密度 or 低BPM高Lv -> 32分乱打へ昇格
        } else if (notesPer16th > randaMaxSimul * 0.66) {
          div = 24; // 24分高速乱打へ昇格
        }
      }

      const stepBeats = 4 / div;
      const stepSec = (stepBeats * 60) / bpm;
      const stepMs = stepSec * 1000;
      // 混合では縦連の番が半分以下しか回ってこないので、その小節はすべて縦連にする
      const inJackZone = config.mode === 'mix' || SRAN_ZONE.includes(measureIdx % 16);

      // 高いレベルでは「微縦連」や「直前隣接シフト」を混ぜて乱打の技術難度を上げる
      const microJackChance =
        config.jackMode === 'strict'
          ? mode === 'sran'
            ? 0.2
            : 0
          : config.jackMode === 'wild'
            ? 0.55
            : mode === 'sran'
              ? 0.42
              : config.level >= 9
                ? MICRO_JACK_CHANCE
                : 0;

      for (let s = 0; s < div; s++) {
        const beat = measureStartBeat + s * stepBeats;
        const timeMs = beatToTimeMs(bpmTimeline, beat);
        const shape =
          mode === 'sran'
            ? 0
            : chordShape(Math.floor(s / (div / 16)), mode === 'randa' ? Math.max(contrast, chordAmount) : chordAmount);
        const target = effectiveDensity * stepSec;
        const expected = Math.max(
          0,
          (mode === 'sran' && inJackZone ? Math.min(SRAN_ZONE_KEYS, target) : target) + randaOwed + shape
        );
        const base = Math.floor(expected);
        // 1打の同時押しは randaMaxSimul 以下。6〜7個の全押しにしない
        const rawCount = Math.min(randaMaxSimul, base + (rng() < expected - base ? 1 : 0));
        const count = applyCnRelief(rawCount, timeMs);

        const chosen = new Set<number>();
        const allowJackThisStep = mode !== 'sran' && rng() < microJackChance;

        let candidates: number[];
        if (mode === 'sran' && config.jackMode !== 'strict' && inJackZone) {
          // 直前と同じ鍵盤を続けて、縦連を作る
          candidates = [
            ...orderKeys(
              keys.filter((k) => prevLanes.has(k) && rng() < keepChance(jackRun[k]))
            ),
            ...orderKeys(keys.filter((k) => !prevLanes.has(k))),
          ];
        } else if (allowJackThisStep) {
          candidates = orderKeys(keys);
        } else {
          // 非縦連優先＋高Lvでは直前レーンの隣接（±1）を優先して運指を忙しくする
          const free = keys.filter((k) => !prevLanes.has(k));
          const rests = mode === 'randa' && rng() < RANDA_REST_CHANCE + 0.15 * contrast;
          const isRecent = (k: number) => rests && timeMs - _state.lastLaneEndMs[k] < stepMs * 2.5;
          const nonPrev = free.filter((k) => !isRecent(k));
          const adjacentToPrev = nonPrev.filter(
            (k) => prevLanes.has(k - 1) || prevLanes.has(k + 1)
          );
          const farFromPrev = nonPrev.filter(
            (k) => !prevLanes.has(k - 1) && !prevLanes.has(k + 1)
          );
          const preferAdj = config.level >= 8 && rng() < 0.55;
          const orderedNonPrev = [
            ...(preferAdj
              ? [...orderKeys(adjacentToPrev), ...orderKeys(farFromPrev)]
              : orderKeys(nonPrev)),
            // 休ませたい鍵盤も、置く場所が足りなければ使う。量は減らさない
            ...(rests ? orderKeys(free.filter(isRecent)) : []),
          ];
          // 直前の鍵盤しか残らないときは、縦連になるくらいなら置かない
          candidates = orderedNonPrev;
        }

        // 縦連は、山で刻みが細かくなっても16分より詰めない
        const jackStepMs = mode === 'sran' ? 15_000 / bpm : stepMs;
        const guardMs =
          mode === 'randa' && !allowJackThisStep
            ? Math.max(Math.min(config.sranGuardMs, stepMs * 0.95), stepMs * 0.88)
            : Math.min(config.sranGuardMs, jackStepMs * 0.85);

        for (const lane of candidates) {
          if (chosen.size >= count) break;
          if (canPlaceLane(lane, timeMs, guardMs)) {
            if (tryPlaceKeyNote(beat, lane, guardMs)) {
              chosen.add(lane);
            }
          }
        }
        randaOwed = limited ? 0 : Math.min(1.5, count - chosen.size);
        for (const k of keys) jackRun[k] = chosen.has(k) ? jackRun[k] + 1 : 0;
        prevLanes = chosen;
        if (s % Math.max(1, Math.round(div / 8)) === 0) tryPlaceScratch(beat);
      }
    } else if (mode === 'gachi') {
      // ガチ押し（腕押しフィジカル）：1打2鍵前後で、縦連を標準で混ぜる
      const div = resolveGachiDivision(bpm, config.gachiDivision, config.level);
      const stepBeats = 4 / div;
      const stepSec = (stepBeats * 60) / bpm;
      const stepMs = stepSec * 1000;

      const maxGachiSimul = Math.min(7, levelMeta.gachiMaxSimul);
      // 混合では、番が来た小節だけがガチ押しなので、休みを作らない
      const zone = config.level >= GACHI_ZONE_HIGH_FROM ? GACHI_ZONE_HIGH : GACHI_ZONE;
      const inZone = config.mode === 'mix' || zone.includes(measureIdx % 16);
      const zoneShare = zone.length / 16;
      const zoneFactor =
        ((atLevel(GACHI_ZONE_KEYS, config.level) + GACHI_ZONE_TOP_KEYS * topProgress(config.level)) * 1000) / (levelMeta.gachiTargetMs * modeDensity('gachi', config.level));
      const gachiWave =
        config.mode === 'mix'
          ? 0.88 + (barWave - 0.84) * 0.72
          : inZone
            ? zoneFactor * (1 + (barWave - 1.1) * 0.35 * contrast)
            : Math.max(0.3, (1 - zoneShare * zoneFactor) / (1 - zoneShare));

      for (let s = 0; s < div; s++) {
        const beat = measureStartBeat + s * stepBeats;
        const timeMs = beatToTimeMs(bpmTimeline, beat);

        const expected = density * gachiWave * stepSec;
        const accent = s % 2 === 0 ? 0.3 : -0.2;
        const spread = (rng() - 0.5) * 1.5 + accent;
        const loose = expected + chordShape(s, chordAmount);
        const rawCount = inZone
          ? Math.max(1, Math.min(maxGachiSimul, keyCount, Math.round(expected + spread)))
          : Math.max(0, Math.min(maxGachiSimul, keyCount, Math.floor(loose) + (rng() < loose - Math.floor(loose) ? 1 : 0)));

        const count = applyCnRelief(rawCount, timeMs);
        const chosen = new Set<number>();

        if (count === 7) {
          const fastGuard = Math.min(config.sranGuardMs, stepMs * 0.75);
          for (const lane of keys) {
            if (tryPlaceKeyNote(beat, lane, fastGuard, false)) {
              chosen.add(lane);
            }
          }
          prevEmptyLanes = new Set<number>();
        } else if (count === 5 || count === 6) {
          const gapCount = keyCount - count;
          const nonPrevGaps = keys.filter((k) => !prevEmptyLanes.has(k));
          const gapPool = [
            ...shuffleInPlace([...nonPrevGaps], rng),
            ...shuffleInPlace(
              keys.filter((k) => prevEmptyLanes.has(k)),
              rng
            ),
          ];
          const chosenGaps = new Set<number>(gapPool.slice(0, gapCount));
          const targetKeys = keys.filter((k) => !chosenGaps.has(k));
          const fastGuard = Math.min(config.sranGuardMs, stepMs * 0.75);

          for (const lane of targetKeys) {
            if (tryPlaceKeyNote(beat, lane, fastGuard)) {
              chosen.add(lane);
            }
          }
          prevEmptyLanes = chosenGaps;
        } else {
          const guardMs = config.gachiSran
            ? Math.min(config.sranGuardMs, stepMs * 0.78)
            : Math.max(config.sranGuardMs, stepMs * 1.05);

          const candidates = config.gachiSran
            ? orderKeys(keys)
            : [
                ...orderKeys(
                  keys.filter((k) => !prevLanes.has(k))),
                ...orderKeys(
                  keys.filter((k) => prevLanes.has(k))),
              ];

          for (const lane of candidates) {
            if (chosen.size >= count) break;
            if (tryPlaceKeyNote(beat, lane, guardMs)) {
              chosen.add(lane);
            }
          }
          if (chosen.size < count) {
            for (const lane of candidates) {
              if (chosen.size >= count) break;
              if (chosen.has(lane)) continue;
              if (tryPlaceKeyNote(beat, lane, stepMs * 0.75)) {
                chosen.add(lane);
              }
            }
          }
          prevEmptyLanes = new Set(keys.filter((k) => !chosen.has(k)));
        }

        prevLanes = chosen;
        if (s % 2 === 0) tryPlaceScratch(beat);
      }
    } else if (mode === 'chord') {
      // 同時押し（認識力・視力検査特化）：中速8分主体・非縦連優先・最大6個（全押し禁止）。山の小節だけ裏の16分も混ぜる
      const offbeatChance = isPeak ? atLevel([0.35, 0.9], config.level) : 0;
      // 押す間隔は変えられないので、濃淡は1打の鍵数で付ける
      const chordWave = 1 + (barWave - 1) * 0.35 * Math.max(contrast, 0.6);
      const stepBeats = 0.5;
      const stepSec = (stepBeats * 60) / bpm;

      for (let s = 0; s < 8; s++) {
        const beat = measureStartBeat + s * stepBeats;
        const timeMs = beatToTimeMs(bpmTimeline, beat);
        if (s % 2 === 1 && rng() > 0.82 * (isValley ? barWave * 0.8 : 1)) continue;

        const jitter = (rng() - 0.5) * 1.4;
        const rawCount = Math.min(
          keyCount,
          Math.max(2, Math.min(6, Math.round(config.chordAvgCount * chordWave + jitter)))
        );
        const count = applyCnRelief(rawCount, timeMs);

        const chosen = new Set<number>();
        const guardMs = Math.max(config.sranGuardMs, stepSec * 1000 * 0.85);
        const candidates = [
          ...orderKeys(
            keys.filter((k) => !prevLanes.has(k))),
          ...orderKeys(
            keys.filter((k) => prevLanes.has(k))),
        ];

        for (const lane of candidates) {
          if (chosen.size >= count) break;
          if (tryPlaceKeyNote(beat, lane, guardMs)) {
            chosen.add(lane);
          }
        }
        prevLanes = chosen;
        tryPlaceScratch(beat);
        if (rng() < offbeatChance) {
          const between = beat + stepBeats / 2;
          const extra = applyCnRelief(rng() < 0.5 ? 2 : 1, beatToTimeMs(bpmTimeline, between));
          let placed = 0;
          for (const lane of orderKeys(keys.filter((k) => !chosen.has(k)))) {
            if (placed >= extra) break;
            if (tryPlaceKeyNote(between, lane, config.sranGuardMs, false)) placed++;
          }
        }
      }
    } else if (isBmsCn(config)) {
      // CN どうしを休みなく編み込む。1打ごとに CN にするかを決め、押さえている本数だけを上限で抑える
      const load = bmsCnLoadAt(config.level, config.cnStyle, measureIdx, config.cnLength);
      const maxHolds = bmsCnMaxHolds(config.level, config.cnMaxHolds);
      const stepMs = 15_000 / bpm;
      const guardMs = Math.min(config.sranGuardMs, stepMs * 0.9);
      let stepIsCn = false;
      for (let s = 0; s < 16; s++) {
        const beat = measureStartBeat + s * 0.25;
        const timeMs = beatToTimeMs(bpmTimeline, beat);
        const held = getActiveCnLanes(timeMs + 1);
        if (s % load.runSteps === 0) stepIsCn = rng() < load.share;
        const isUniform = rng() < BMS_CN_UNIFORM;
        // CN の番を厚く、ふつうのノーツの番を薄くする。押さえている間はさらに抑える
        const weight = !isUniform || stepIsCn ? load.cnWeight : held.length > 0 ? load.holdTaps : load.freeTaps;
        const accent = s % 2 === 0 ? 2 - load.offbeat : load.offbeat;
        const expected = ((density * load.wave * stepMs) / 1000) * accent * weight;
        const count = Math.floor(expected) + (rng() < expected % 1 ? 1 : 0);
        const open = keys.filter((k) => !held.includes(k) && canPlaceLane(k, timeMs, guardMs));
        const chosen = new Set<number>();
        for (const lane of [
          ...orderKeys(open.filter((k) => !prevLanes.has(k))),
          ...orderKeys(open.filter((k) => prevLanes.has(k))),
        ]) {
          if (chosen.size >= count) break;
          if (held.length < maxHolds && (isUniform ? stepIsCn : rng() < load.share)) {
            const steps = Math.max(1, Math.min(16, Math.round((-Math.log(1 - rng()) * load.lengthMs) / stepMs)));
            // 2刻み以上なら、次の始点より少しだけ早く離せるようにする
            if (!tryPlaceExplicitCn(beat, lane, steps * 0.25 - (steps > 1 ? RELAY_GAP_BEATS : 0), guardMs)) continue;
            held.push(lane);
          } else if (!tryPlaceKeyNote(beat, lane, guardMs, false)) continue;
          chosen.add(lane);
        }
        if (s % 4 === 0) tryPlaceScratch(beat);
        prevLanes = chosen;
      }
    } else if (mode === 'cn') {
      // 混合では、CN の番が来た小節だけを数える。ほかの系統の小節が休みになるので、CN はどの小節でも始める
      const isMixed = config.mode === 'mix' && activeMixPool.length > 1;
      const cnMeasure = isMixed
        ? Math.floor(measureIdx / (blockSize * activeMixPool.length)) * blockSize + (measureIdx % blockSize)
        : measureIdx;
      const load = cnLoadAt(config.level, config.cnStyle, cnMeasure, config.cnLength);
      const cnDensity = isMixed
        ? (density * modeDensity('cn', config.level)) / modeDensity('mix', config.level)
        : density;
      const lengths = cnLengths(config.level, config.cnLength);
      const tapEvery = cnTapStep(config.level);
      const stepMs = 15_000 / bpm;
      const cnGuardMs = Math.max(config.sranGuardMs, stepMs * 1.1);
      const tapGuardMs = Math.min(config.sranGuardMs, stepMs * 0.9);
      let lastStartMs = -Infinity;
      const startsCn = isMixed || startsCnAt(config.level, cnMeasure);
      const breather = isMixed ? 1 : breatherAt(config.level, cnMeasure);
// CN のない区間を持つ16小節では、起伏は区間の切り替えで付くので、小節ごとの起伏を浅くする
      const isSplitCycle = !isMixed && isPlainHalf(config.level, cnMeasure | 8);
      const cnWave = isSplitCycle ? 1 + (barWave - 1) * CN_SPLIT_WAVE : barWave;
      const freeWave = isSplitCycle && isPlainHalf(config.level, cnMeasure) ? CN_PLAIN_SCALE * cnWave : cnWave;

      for (let s = 0; s < 16; s++) {
        const beat = measureStartBeat + s * 0.25;
        const timeMs = beatToTimeMs(bpmTimeline, beat);
        const heldBefore = getActiveCnLanes(timeMs + 1);
        const releasedMs = Math.max(..._state.activeCnEndMs.slice(1).filter((t) => t <= timeMs + 1));
        // 早めに終えた CN の直後は、持ち替えの始点
        const relayMs = (RELAY_GAP_BEATS * 60_000) / bpm;
        const isRelay = Math.abs(timeMs - releasedMs - relayMs) < 2;

        const starts: number[] = [];
        if (startsCn && heldBefore.length < config.cnMaxHolds) {
          const restMs = (load.restBeats * 60_000) / bpm - 1;
          const chance =
            heldBefore.length > 0
              ? s % 2 === 0 ? load.overlap : 0
              : isRelay
                ? 1
                : s % 4 === 0 && timeMs - releasedMs >= restMs ? load.start : 0;
          if (rng() < chance) {
            let length =
              lengths[Math.floor(rng() * lengths.length)] - (rng() < load.relay ? RELAY_GAP_BEATS : 0);
            if (heldBefore.length > 0 && rng() >= load.splitEnd) {
              // 片方だけ先に離す形を避け、押さえている CN と同時に終える
              const heldEndMs = Math.max(...heldBefore.map((k) => _state.activeCnEndMs[k]));
              length = ((heldEndMs - timeMs) * bpm) / 60_000;
            }
            const room = config.cnMaxHolds - heldBefore.length;
            const wanted = room >= 2 && rng() < load.double ? 2 : 1;
            for (const lane of orderKeys(keys.filter((k) => canPlaceLane(k, timeMs, cnGuardMs)))) {
              if (starts.length >= wanted) break;
              if (tryPlaceExplicitCn(beat, lane, length, cnGuardMs)) starts.push(lane);
            }
          }
        }

        const held = [...heldBefore, ...starts];
        if (starts.length > 0) lastStartMs = timeMs;
        // 始点・終点のまわりを空けて、読む余裕を作る
        const tapChance = Math.min(
          timeMs - lastStartMs < CN_EDGE_MS ? load.startTap : 1,
          timeMs + 1 - releasedMs < CN_EDGE_MS ? load.endTap : 1,
          startsCn && s % 4 === 3 ? load.startTap * 2 : 1
        );
        // 1本だけ先に離した所。低いレベルでは、ほかのノーツを重ねない
        const isSplitEnd = heldBefore.length > 0 && timeMs + 1 - releasedMs < CN_EDGE_MS;
        const scratchRate = config.scratchRate * (held.length === 0 && !isMixed ? load.freeScratch : 1);
        if (s % 4 === 0 && (held.length === 0 || rng() < load.holdScratch)) tryPlaceScratch(beat, scratchRate);
        const rests = held.length === 0 && !isPeak && s % 2 === 1 && rng() < load.freeRest;
        if (s % tapEvery !== 0 || rests || (isSplitEnd && rng() >= load.splitEnd) || rng() >= tapChance) {
          prevLanes = new Set(starts);
          continue;
        }

        const stepSec = (stepMs * tapEvery) / 1000;
        const freeKeys = keys.filter((k) => !held.includes(k) && canPlaceLane(k, timeMs, tapGuardMs));
        let candidates = freeKeys;
        let count: number;
        if (held.length > 0) {
          const chord = rng() < load.holdChord ? 2 : 1;
          count = rng() < (cnDensity * cnWave * load.holdTaps * stepSec) / (1 + load.holdChord) ? chord : 0;
          if (rng() >= load.tight) {
            // 押さえている鍵の隣を空け、押さえている鍵の片側だけを叩く
            const side = freeKeys.filter((k) => held.every((h) => Math.abs(h - k) > 1));
            const right = side.filter((k) => k > Math.max(...held));
            const left = side.filter((k) => k < Math.min(...held));
            candidates = left.length >= right.length ? left : right;
          }
        } else {
          const expected = Math.max(
            0,
            cnDensity * freeWave * breather * load.freeTaps * stepSec + (tapEvery === 1 ? chordShape(s, chordAmount) : 0)
          );
          count = Math.min(randaMaxSimul, Math.floor(expected) + (rng() < expected % 1 ? 1 : 0));
        }

        const chosen = new Set<number>();
        for (const lane of [
          ...orderKeys(candidates.filter((k) => !prevLanes.has(k))),
          ...(limited ? orderKeys(candidates.filter((k) => prevLanes.has(k))) : []),
        ]) {
          if (chosen.size >= count) break;
          if (tryPlaceKeyNote(beat, lane, tapGuardMs, false)) chosen.add(lane);
        }
        prevLanes = new Set([...chosen, ...starts]);
      }
    } else if (mode === 'drill') {
      const isMirroredBar = config.drillMirrorAlternate && Math.floor(measureIdx / 2) % 2 === 1;
      const mapDrillLane = (lane: number): number => {
        if (lane === 0) return 0;
        return keys[((isMirroredBar ? 8 - lane : lane) - 1) % keyCount];
      };

      const lv = config.level;
      const pat = config.drillPattern;

      if (pat === 'double-trill') {
        const pairs: [number[], number[]][] = [
          [[1, 3], [2, 4]],
          [[3, 5], [4, 6]],
          [[5, 7], [4, 6]],
          [[1, 5], [2, 6]],
        ];
        const [a, b] = pairs[Math.floor(measureIdx / 2) % pairs.length];
        const div = lv <= 1 ? 8 : 16;
        const stepB = 4 / div;
        for (let s = 0; s < div; s++) {
          const beat = measureStartBeat + s * stepB;
          const group = s % 2 === 0 ? a : b;
          for (const lane of group) {
            tryPlaceKeyNote(beat, mapDrillLane(lane), 20, false);
          }
        }
      } else if (pat === 'denim') {
        // 全部の白黒を16分で続ける形は実譜面にないので、前半だけ16分にする
        const whiteGroup = [1, 3, 5];
        const blueGroup = [2, 4];
        const fast = lv >= 6;
        const offsets = [
          ...(fast ? [0, 1, 2, 3, 4, 5, 6, 7].map((i) => i / 4) : [0, 0.5, 1, 1.5]),
          2, 2.5, 3, 3.5,
        ];
        offsets.forEach((offset, i) => {
          const beat = measureStartBeat + offset;
          for (const lane of i % 2 === 0 ? whiteGroup : blueGroup) {
            tryPlaceKeyNote(beat, mapDrillLane(lane), 20, false);
          }
          if (offset % 1 === 0) tryPlaceScratch(beat);
        });
      } else if (pat === 'adjacent') {
        const seq: number[][] = [
          [1, 2],
          [3, 4],
          [5, 6],
          [6, 7],
          [4, 5],
          [2, 3],
          [1, 2, 5],
          [3, 4, 7],
        ];
        const div = lv <= 2 ? 8 : 16;
        const stepB = 4 / div;
        for (let s = 0; s < div; s++) {
          const beat = measureStartBeat + s * stepB;
          const chord = seq[(s + measureIdx) % seq.length];
          for (const lane of chord) {
            tryPlaceKeyNote(beat, mapDrillLane(lane), 20, false);
          }
        }
      } else if (pat === 'double-stairs') {
        const seq = [1, 2, 3, 4, 5, 6, 7, 6, 5, 4, 3, 2];
        const div = 16;
        const stepB = 4 / div;
        for (let s = 0; s < div; s++) {
          const beat = measureStartBeat + s * stepB;
          const l1 = seq[(s + measureIdx * 2) % seq.length];
          const l2 = ((l1 + 2) % 7) + 1;
          tryPlaceKeyNote(beat, mapDrillLane(l1), 20, false);
          if (lv >= 4) tryPlaceKeyNote(beat, mapDrillLane(l2), 20, false);
        }
      } else if (pat === 'onehand-drill') {
        const subPattern = measureIdx % 2 === 0 ? [1, 2, 3, 4, 3, 2] : [1, 3, 2, 4, 1, 2, 3, 4];
        const div = lv <= 1 ? 8 : 16;
        const stepB = 4 / div;
        for (let s = 0; s < div; s++) {
          const beat = measureStartBeat + s * stepB;
          const lane = subPattern[s % subPattern.length];
          tryPlaceKeyNote(beat, mapDrillLane(lane), 20, false);
          if (lv >= 5 && s % 4 === 0) {
            tryPlaceKeyNote(beat, mapDrillLane(7), 20, false);
          }
          if (lv >= 12 && s % 4 === 2) {
            tryPlaceKeyNote(beat, mapDrillLane(6), 20, false);
          }
        }
      } else if (pat === 'scratch-pattern') {
        const div = lv <= 2 ? 8 : 16;
        const stepB = 4 / div;
        const chords = [[3, 5, 7], [2, 4, 6], [1, 5, 7], [2, 6]];
        for (let s = 0; s < div; s++) {
          const beat = measureStartBeat + s * stepB;
          const onScratch = lv <= 2 ? s % 2 === 0 : s % 2 === 0 || s % 8 === 7;
          if (onScratch) tryPlaceScratch(beat, 1.0, 32);
          if (s % 2 === 0) {
            const chord = chords[(s / 2 + measureIdx) % chords.length];
            const maxC = lv <= 2 ? 2 : chord.length;
            for (let c = 0; c < maxC; c++) {
              tryPlaceKeyNote(beat, mapDrillLane(chord[c]), 25, false);
            }
          } else if (lv >= 5) {
            tryPlaceKeyNote(beat, mapDrillLane(4 + (s % 4)), 25, false);
          }
        }
      } else if (pat === 'jack-pattern') {
        const jackLane = 1 + ((measureIdx * 2) % 7);
        const div = lv <= 2 ? 8 : 16;
        const stepB = 4 / div;
        for (let s = 0; s < div; s++) {
          const beat = measureStartBeat + s * stepB;
          const inJack = s % 4 < (lv >= 7 ? 3 : 2);
          if (inJack) {
            tryPlaceKeyNote(beat, mapDrillLane(jackLane), 20, false);
          }
          if (s % 2 === 0 || lv >= 10) {
            const trashLane = ((jackLane + 2 + (s % 4)) % 7) + 1;
            tryPlaceKeyNote(beat, mapDrillLane(trashLane), 20, false);
          }
        }
      } else if (pat === 'cn-stairs') {
        const hold1 = mapDrillLane(1);
        const hold2 = mapDrillLane(7);
        tryPlaceExplicitCn(measureStartBeat, hold1, 1.75, 25);
        tryPlaceExplicitCn(measureStartBeat + 2.0, hold2, 1.75, 25);

        const div = lv <= 2 ? 8 : 16;
        const stepB = 4 / div;
        const stairsA = [2, 3, 4, 5, 6, 7, 6, 5];
        const stairsB = [6, 5, 4, 3, 2, 1, 2, 3];
        for (let s = 0; s < div; s++) {
          const beat = measureStartBeat + s * stepB;
          const inFirstHalf = s < div / 2;
          const seq = inFirstHalf ? stairsA : stairsB;
          const target = mapDrillLane(seq[s % seq.length]);
          if (_state.activeCnEndMs[target] <= beatToTimeMs(bpmTimeline, beat)) {
            tryPlaceKeyNote(beat, target, 20, false);
          }
        }
      }
    } else if (mode === 'scratch' && config.scratchStyle === 'rensara') {
      // 主な起伏は連皿のまとまりが受け持つので、鍵盤の側は控えめにする
      placeRensaraMeasure(measureIdx, bpm, density * (1 + (barWave - 1) * RENSARA_KEY_WAVE));
    } else if (mode === 'scratch') {
      const scratchBeatSet: number[] = [];
      const subDiv =
        config.scratchRhythm === '12'
          ? 12
          : config.scratchRhythm === '24'
            ? 24
            : config.scratchRhythm === 'musical-mix' && measureIdx % 2 === 1
              ? 12
              : 16;
      const stepB = 4 / subDiv;
      let burstRemain = 0;
      const scratchAmount = atLevel(SCRATCH_AMOUNT, config.level) * (config.scratchEase ?? 1);

      for (let s = 0; s < subDiv; s++) {
        const beat = measureStartBeat + s * stepB;
        if (burstRemain > 0) {
          if (tryPlaceScratch(beat, 1.0, 30)) scratchBeatSet.push(beat);
          burstRemain--;
        } else if (s % 2 === 0) {
          const prob = (s % 4 === 2 ? 0.62 : 0.4) * scratchAmount;
          if (tryPlaceScratch(beat, isPeak ? prob * 1.4 : prob, 38)) {
            scratchBeatSet.push(beat);
            if (rng() < (isPeak ? 0.6 : 0.33) * scratchAmount) burstRemain = rng() < 0.65 ? 1 : 2;
          }
        }
      }

      const keyStepBeats = 0.25;
      const keyStepSec = (keyStepBeats * 60) / bpm;

      for (let s = 0; s < 16; s++) {
        const beat = measureStartBeat + s * keyStepBeats;
        const timeMs = beatToTimeMs(bpmTimeline, beat);

        let nearbyScratches = 0;
        for (const sb of scratchBeatSet) {
          if (Math.abs(sb - beat) <= 0.26) nearbyScratches++;
        }

        const scratchRelief = blendRelief(nearbyScratches >= 1 ? 0.68 : 0.94);

        const expected = Math.max(0, density * barWave * scratchRelief * keyStepSec + chordShape(s, chordAmount));
        const base = Math.floor(expected);
        const maxKeys =
          config.reliefLevel === 'none'
            ? Math.min(4, randaMaxSimul)
            : Math.min(3, randaMaxSimul);

        const rawCount = Math.min(maxKeys, base + (rng() < expected - base ? 1 : 0));
        const count = applyCnRelief(rawCount, timeMs);

        const chosen = new Set<number>();
        const candidates = [
          ...orderKeys(
            keys.filter((k) => !prevLanes.has(k))),
          ...orderKeys(
            keys.filter((k) => prevLanes.has(k))),
        ];

        for (const lane of candidates) {
          if (chosen.size >= count) break;
          if (
            tryPlaceKeyNote(beat, lane, Math.min(config.sranGuardMs, keyStepSec * 1000 * 0.9))
          ) {
            chosen.add(lane);
          }
        }
        prevLanes = chosen;
      }
    } else if (mode === 'stairs') {
      let div: number =
        config.stairsDivision === 'mix'
          ? measureIdx % 2 === 0
            ? 16
            : 24
          : config.stairsDivision;
      const sparse = isValley;
      if (contrast > 0 && div === 24) {
        // 階段は1打に1鍵は置くので、濃淡は打鍵の速さで付ける
        const perMeasure = (density * barWave * 240) / bpm;
        div = [32, 24].find((d) => d <= perMeasure * 1.08) ?? 16;
      }
      const stepBeats = 4 / div;
      const stepSec = (stepBeats * 60) / bpm;
      const isSlopeBar = config.mode === 'mix' && stepSec * 1000 <= SLOPE_GAP_MS + 1;
      const eased = config.mode === 'stairs' && contrast === 0 && stepSec * 1000 > SLOPE_GAP_MS + 1;
      const flowBeats = !eased || isPeak ? 4 : STAIRS_BEATS[div < 24 ? 16 : 24][isValley ? 'valley' : 'regular'];

      for (let s = 0; s < div; s++) {
        // 谷の小節は、後半を8分にして手を休ませる
        if (sparse && !eased && s >= div / 2 && s % (div / 8) !== 0) continue;
        if (s >= (div / 4) * flowBeats && s % (div / 8) !== 0) continue;
        if (isSlopeBar && s >= (div / 4) * slopeBeats(config.level) && s % (div / 8) !== 0) continue;
        const beat = measureStartBeat + s * stepBeats;
        const timeMs = beatToTimeMs(bpmTimeline, beat);
        const expected = density * barWave * stepSec;
        // 階段特性を保つため最大でも二重階段（高Lv）まで
        const maxStairSimul = config.level >= 12 ? 2 : 1;
        const rawCount = Math.max(
          1,
          Math.min(maxStairSimul, Math.floor(expected) + (rng() < expected % 1 ? 1 : 0))
        );
        // Lv.12 からは密度だけで二重階段になるので、重ねない
        const thickens = eased && isPeak && maxStairSimul === 1
          ? s % (div / 8) === 0 && rng() < atLevel(STAIRS_PEAK_BACKING, config.level)
          : div < 32 && s % (div / 4) === 0 && rng() < atLevel(STAIRS_BACKING, config.level) * barWave;
        const backed = thickens ? 1 : 0;
        const count = Math.min(2, applyCnRelief(rawCount, timeMs) + backed);

        const offsets = [0, 3, 5];
        const lanes = new Set(
          offsets.slice(0, count).map((o) => stairsOrder[(stairsIdx + o) % keyCount])
        );
        for (const lane of lanes) {
          tryPlaceKeyNote(
            beat,
            lane,
            Math.min(config.sranGuardMs, stepSec * 1000 * 0.85)
          );
        }

        const atEnd = stairsIdx === (stairsDir > 0 ? keyCount - 1 : 0);
        if (config.stairsTurn && contrast > 0 && div === 32 && atEnd) {
          // 速い坂で折り返すと同じ鍵が80msほどで続くので、反対の端から流し直す
          stairsIdx = stairsDir > 0 ? 0 : keyCount - 1;
        } else if (config.stairsTurn && keyCount > 1) {
          if (stairsIdx === keyCount - 1) stairsDir = -1;
          else if (stairsIdx === 0) stairsDir = 1;
          stairsIdx += stairsDir;
        } else {
          stairsIdx = (stairsIdx + 1) % keyCount;
        }

        if (s % Math.max(1, Math.round(div / 8)) === 0) {
          tryPlaceScratch(beat);
        }
      }
    } else if (mode === 'zure') {
      const stepBeats = 0.25;
      const stepSec = (stepBeats * 60) / bpm;
      const stepMs = stepSec * 1000;
      const microBeat = 4 / config.zureDivision;

      // ズレは全体に散らさず、2小節単位で固める
      // 密度を下げた分だけズレも減らし、ノーツに占める割合を保つ
      // Lv.13 で一段に濃くならないよう、濃淡の広げ具合に合わせて戻す
      const ease = atLevel(ZURE_EASE, config.level);
      const zureEase = config.mode === 'zure' ? ease + (1 - ease) * contrast : 1;
      const zureTarget = (config.zureRate * zureEase) / ZURE_SHARE_PER_RATE;
      const localRate = Math.max(ZURE_LOCAL_RATE, zureTarget);
      const duty = Math.min(1, zureTarget / localRate);
      const group = Math.floor(measureIdx / 2);
      const isZureBar = Math.floor((group + 1) * duty + 0.5) > Math.floor(group * duty + 0.5);
      const zureRate = isZureBar ? localRate : 0;
      const zureWave =
        zureEase < 1 ? zureEase * (1 + (barWave - 1) * ZURE_WAVE_DEPTH) : barWave;

      const restMs = (lane: number, beat: number) =>
        beatToTimeMs(bpmTimeline, beat) - _state.lastLaneEndMs[lane];
      const isRested = (lane: number, beat: number) => restMs(lane, beat) > stepMs * 2.5;
      // 縦連にはしない。鍵盤を絞って置く場所がないときも、間を1打は空ける
      const guardMs = Math.max(config.sranGuardMs, stepMs * 1.5);

      for (let s = 0; s < 16; s++) {
        const beat = measureStartBeat + s * stepBeats;
        const timeMs = beatToTimeMs(bpmTimeline, beat);
        const expected = Math.max(0, density * zureScale * zureWave * stepSec + chordShape(s, chordAmount));
        // ズレのかたまりで増えた分は、続く打鍵で少しずつ返す
        const owed = Math.max(0, expected - zureSurplus * 0.3);
        const base = Math.floor(owed);
        const rawCount = Math.min(
          Math.min(4, randaMaxSimul),
          base + (rng() < owed - base ? 1 : 0)
        );
        const count = applyCnRelief(rawCount, timeMs);
        const placedBefore = notes.length;
        const settle = () => {
          zureSurplus = Math.max(-4, Math.min(6, zureSurplus + notes.length - placedBefore - expected));
        };

        if (rng() < zureRate) {
          const burst = pickZureBurst(rng() < 0.45 ? 3 : 2, (lane, b) => isRested(lane, beat + b * microBeat));
          if (burst) {
            burst.forEach((lane, b) => tryPlaceKeyNote(beat + b * microBeat, lane, guardMs, false));
            prevLanes = new Set(burst);
            settle();
            if (s % 2 === 0) tryPlaceScratch(beat);
            continue;
          }
        }

        const chosen = new Set<number>();
        const ordered = orderKeys(keys);
        const rested = ordered.filter((k) => isRested(k, beat));
        const recent = ordered
          .filter((k) => !isRested(k, beat))
          .sort((x, y) => _state.lastLaneEndMs[x] - _state.lastLaneEndMs[y]);
        const candidates = rng() < ZURE_TURN_CHANCE ? [...recent, ...rested] : [...rested, ...(limited ? recent : [])];
        for (const lane of candidates) {
          if (chosen.size >= count) break;
          const jitter = chosen.size > 0 && rng() < zureRate * 0.6 ? microBeat : 0;
          if (tryPlaceKeyNote(beat + jitter, lane, guardMs)) chosen.add(lane);
        }
        prevLanes = chosen;
        settle();
        if (s % 2 === 0) tryPlaceScratch(beat);
      }
    } else if (mode === 'axis') {
      const stepBeats = 0.25;
      const stepSec = (stepBeats * 60) / bpm;
      const useTrillBar = rng() < config.axisTrillRate;
      const axisWave = contrast === 0 ? barWave ** AXIS_WAVE_POWER : barWave;

      if (useTrillBar) {
        const whites = keys.filter((k) => k % 2 === 1);
        const blues = keys.filter((k) => k % 2 === 0);
        const isDenim = rng() < 0.45 && whites.length > 0 && blues.length > 0;
        const groupSize = Math.max(1, Math.min(2, Math.floor(keyCount / 2)));
        const groupA = isDenim ? whites : shuffleInPlace([...keys], rng).slice(0, groupSize);
        const groupB = isDenim
          ? blues
          : shuffleInPlace(keys.filter((k) => !groupA.includes(k)), rng).slice(0, 2);

        // 1打の鍵数は小節ごとに決める。打鍵ごとに変えると、トリルとして続かなくなる
        const perStep = density * axisWave * stepSec;
        const amount = Math.floor(perStep) + (rng() < perStep % 1 ? 1 : 0);
        const restsLate = contrast === 0 && !isPeak && !isValley && rng() < TRILL_REST_CHANCE;
        for (let s = 0; s < 16; s++) {
          const beat = measureStartBeat + s * stepBeats;
          const timeMs = beatToTimeMs(bpmTimeline, beat);
          const group = s % 2 === 0 ? groupA : groupB;
          if (isValley && s % 8 >= 3 && s % 2 === 1) continue;
          if (restsLate && s >= 8 && s % 2 === 1) continue;
          const accent = s % 4 === 0 && (isPeak || rng() < chordAmount * barWave) ? 1 : 0;
          const rawMax = Math.max(1, Math.min(group.length, amount + accent));
          const maxN = applyCnRelief(rawMax, timeMs);
          for (let g = 0; g < Math.min(maxN, group.length); g++) {
            tryPlaceKeyNote(beat, group[g], config.sranGuardMs, false);
          }
          if (s % 4 === 0) tryPlaceScratch(beat);
        }
      } else {
        const axisStepMod = config.axisDivision === 8 ? 2 : 1;
        const freeKeys = keys.filter((k) => !currentAxisLanes.includes(k));
        // 軸の鍵が加わるぶん、ほかの鍵を控える
        const axisEase = contrast === 0 ? 0.88 : 1;
        for (let s = 0; s < 16; s++) {
          const beat = measureStartBeat + s * stepBeats;
          const timeMs = beatToTimeMs(bpmTimeline, beat);
          const chosen = new Set<number>();

          if (s % axisStepMod === 0) {
            for (const ax of currentAxisLanes) {
              if (tryPlaceKeyNote(beat, ax, config.sranGuardMs, false)) {
                chosen.add(ax);
              }
            }
          }

          const expected = Math.max(0, density * axisWave * axisEase * stepSec + chordShape(s, isValley ? chordAmount * 0.4 : chordAmount));
          // 軸と軸の間に打鍵がないと、軸として押す形にならない
          const between = s % axisStepMod !== 0 && barWave >= VALLEY_WAVE && rng() < atLevel(AXIS_BETWEEN_CHANCE, config.level) ? 1 : 0;
          const rawTotal = Math.min(
            randaMaxSimul,
            Math.max(between, Math.floor(expected) + (rng() < expected % 1 ? 1 : 0))
          );
          const targetTotal = applyCnRelief(rawTotal, timeMs);
          const rested = freeKeys.filter((k) => !prevLanes.has(k));
          const candidates = orderKeys(rested.length > 0 ? rested : freeKeys);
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

  let newSlice = notes.slice(startNoteIdx);
  if (config.rensaraOverlay) {
    newSlice = overlayRensara(newSlice, config, {
      leadInBeats,
      startMeasure: startMeasureIdx,
      measureCount,
      timeAt: (beat) => beatToTimeMs(bpmTimeline, beat),
      bpmAt: (measure) => plan[measure - startMeasureIdx].bpm,
      nextId: () => _state.nextId++,
    });
  }
  newSlice = applyLongNotes(newSlice, config, {
    leadInBeats,
    startMeasure: startMeasureIdx,
    modes: plan.map((p) => p.mode),
    timeAt: (beat) => beatToTimeMs(bpmTimeline, beat),
    scratchEndMs: laneEndBefore[0],
    nextId: () => _state.nextId++,
  });
  newSlice = capDensity(newSlice, config);
  if (config.scratchKeys) {
    newSlice = applyScratchKeys(newSlice, config, {
      guardMs: effectiveJackGuardMs,
      laneEndMs: laneEndBefore,
      nextId: () => _state.nextId++,
    });
  }
  _state.lastLaneEndMs = [...laneEndBefore];
  for (const n of newSlice) {
    _state.lastLaneEndMs[n.l] = Math.max(_state.lastLaneEndMs[n.l], n.endTimeMs ?? n.timeMs);
  }
  newSlice.sort((a, b) => (a.timeMs !== b.timeMs ? a.timeMs - b.timeMs : a.l - b.l));
  notes.length = startNoteIdx + newSlice.length;
  for (let i = 0; i < newSlice.length; i++) {
    notes[startNoteIdx + i] = newSlice[i];
  }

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
  // 段階加速は基本の速さに戻るので、表示も基本の速さに合わせる。最高速に合わせると、基本の所が遅く見える
  const hasBaseSpeed = config.soflanType === 'step-up';
  const referenceBpm = usesSoflan && !hasBaseSpeed ? Math.max(soflanMinBpm, soflanMaxBpm) : bpm;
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

export function appendInfiniteMeasures(
  chart: ChartData,
  extraMeasures = 16,
  processor?: PlacementProcessor
): void {
  const prevNoteLen = chart.notes.length;
  const prevStatLen = chart.measureStats.length;
  generateChunkMeasures(chart, chart.totalMeasures, extraMeasures);

  if (processor) {
    const addedRaw = chart.notes.slice(prevNoteLen);
    const transformed = processor.process(addedRaw);
    chart.notes.splice(prevNoteLen, addedRaw.length, ...transformed);

    const addedStats = chart.measureStats.slice(prevStatLen);
    for (const st of addedStats) {
      st.normal = 0;
      st.cn = 0;
      st.scratch = 0;
      st.total = 0;
    }
    for (const n of transformed) {
      const idx = Math.floor((n.t - chart.leadInBeats) / 4) - prevStatLen;
      if (idx < 0 || idx >= addedStats.length) continue;
      const st = addedStats[idx];
      if (n.l === 0) st.scratch++;
      else if (n.type === 1) st.cn++;
      else st.normal++;
      st.total++;
    }
  }
}
