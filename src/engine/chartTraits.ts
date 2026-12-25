import type { BpmSegment, ChartNote } from './types';

/**
 * 譜面の特徴を、実際に流れるノーツだけから測る。
 * 生成設定・拍・小節には依存しないので、生成譜面にも外部の譜面にも同じ物差しを使える。
 * しきい値や基準量を変えたら TRAITS_VERSION を上げる。
 */
export const TRAITS_VERSION = '1.0.0';

export const RADAR_AXES = ['NOTES', 'PEAK', 'SCRATCH', 'CHARGE', 'CHORD', 'SOFRAN'] as const;
export type RadarAxis = (typeof RADAR_AXES)[number];
export type RadarValues = Record<RadarAxis, number>;

/** 値 100 にあたる実測量。難易度ではなく「要素の量」の目盛り。 */
export const RADAR_REFERENCE: RadarValues = {
  NOTES: 12, // 個/秒
  PEAK: 16, // 個/秒
  CHORD: 8, // 同時押しの余分な鍵盤数/秒
  CHARGE: 10, // 点/秒
  SCRATCH: 2, // 点/秒
  SOFRAN: 50,
};

export const TRAIT_TAGS = [
  'randa', 'stairs', 'trill', 'axis', 'delay', 'jack',
  'chord', 'gachi', 'scratch', 'rensara', 'cn', 'sofran',
] as const;
export type TraitTag = (typeof TRAIT_TAGS)[number];

export const TRAIT_LABELS: Record<TraitTag, string> = {
  randa: '乱打',
  stairs: '階段',
  trill: 'トリル',
  axis: '軸',
  delay: 'ディレイ',
  jack: '縦連',
  chord: '同時押し',
  gachi: 'ガチ押し',
  scratch: '皿',
  rensara: '連皿',
  cn: 'CN',
  sofran: 'ソフラン',
};

/** 譜面全体のうち、該当ノーツがこの割合以上ならタグを付ける。 */
export const TAG_SHARE: Record<Exclude<TraitTag, 'sofran'>, number> = {
  randa: 0.35,
  stairs: 0.2,
  trill: 0.2,
  axis: 0.3,
  delay: 0.15,
  jack: 0.1,
  chord: 0.4,
  gachi: 0.2,
  scratch: 0.12,
  rensara: 0.08,
  cn: 0.12,
};
const SOFRAN_MIN_RAW = 15;

// 全体では条件に届かなくても、その3分の1以上あり、濃い区間が合計 10 秒あればタグを付ける
const SECTION_TOTAL_FACTOR = 1 / 3;
const SECTION_MS = 2000;
const SECTION_MIN_NOTES = 6;
const SECTION_SHARE_FACTOR = 2.5;
const SECTION_SHARE_MAX = 0.85;
const SECTIONS_NEEDED = 5;

const SAME_TIME_MS = 2;
const JACK_GAP_MS = 140;
const GACHI_GAP_MS = 154;
const STREAM_GAP_MS = 130;
const STREAM_MAX_KEYS = 2.2;
const TRILL_GAP_MS = 150;
const DELAY_GAP_MS = 40;
const RENSARA_GAP_MS = 180;
const SCRATCH_KEY_WINDOW_MS = 120;
const AXIS_MIN_MS = 140;
const AXIS_MAX_MS = 420;
const MIN_SECONDS = 10;
const EPS = 1e-6;

/** 速度の区間。speed は BPM×スクロール倍率、stopMs はこの時刻での停止時間。 */
export interface SpeedPoint {
  timeMs: number;
  speed: number;
  stopMs?: number;
}

export interface ChartTraits {
  radar: RadarValues;
  /** 特徴が強い順 */
  tags: TraitTag[];
  /** 各タグに該当するノーツの割合（sofran のみ実測量/100） */
  shares: Record<TraitTag, number>;
}

/** 同時に押す鍵盤のまとまり（皿は含まない）。mask は 1〜7 鍵のビット。 */
interface Step {
  timeMs: number;
  notes: number[];
  mask: number;
}

export function speedPointsFromBpm(timeline: readonly BpmSegment[]): SpeedPoint[] {
  return timeline.map((s) => ({ timeMs: s.timeMs, speed: s.bpm }));
}

/** rate は再生倍率。ミリ秒で決まる条件なので、倍率で特徴が変わる。 */
export function analyzeChart(
  source: readonly ChartNote[],
  speeds: readonly SpeedPoint[],
  rate = 1
): ChartTraits {
  const notes = source
    .map((n) => ({
      t: n.timeMs / rate,
      end: n.type === 1 ? (n.endTimeMs ?? n.timeMs) / rate : null,
      l: n.l,
    }))
    .sort((a, b) => a.t - b.t || a.l - b.l);
  const total = notes.length;
  const radar: RadarValues = { NOTES: 0, PEAK: 0, CHORD: 0, CHARGE: 0, SCRATCH: 0, SOFRAN: 0 };
  const shares = Object.fromEntries(TRAIT_TAGS.map((t) => [t, 0])) as Record<TraitTag, number>;
  if (total === 0) return { radar, tags: [], shares };

  const times = notes.map((n) => n.t);
  const startMs = times[0];
  const lastMs = notes.reduce((m, n) => Math.max(m, n.end ?? n.t), 0);
  const seconds = Math.max(MIN_SECONDS, (lastMs - startMs) / 1000);

  const steps: Step[] = [];
  const scratchIdx: number[] = [];
  const byLane: number[][] = Array.from({ length: 8 }, () => []);
  notes.forEach((n, i) => {
    byLane[n.l].push(i);
    if (n.l === 0) {
      scratchIdx.push(i);
      return;
    }
    const last = steps[steps.length - 1];
    if (last && n.t - last.timeMs <= SAME_TIME_MS) {
      last.notes.push(i);
      last.mask |= 1 << n.l;
    } else {
      steps.push({ timeMs: n.t, notes: [i], mask: 1 << n.l });
    }
  });
  const stepTimes = steps.map((s) => s.timeMs);

  // --- レーダー ---
  const scratchPoints = scratchIdx.reduce((sum, idx, k) => {
    const t = times[idx];
    const near = lowerBound(stepTimes, t - SCRATCH_KEY_WINDOW_MS);
    const hasKey = near < steps.length && stepTimes[near] <= t + SCRATCH_KEY_WINDOW_MS;
    const rapid = k > 0 && t - times[scratchIdx[k - 1]] <= RENSARA_GAP_MS + EPS;
    return sum + 1 + (rapid ? 0.5 : 0) + (hasKey ? 0.5 : 0);
  }, 0);
  const chargePoints = notes.reduce((sum, n) => {
    if (n.end === null) return sum;
    const during =
      lowerBound(times, n.end - SAME_TIME_MS) - lowerBound(times, n.t + SAME_TIME_MS + EPS);
    return sum + 1 + (n.end - n.t) / 1000 + 0.5 * Math.max(0, during);
  }, 0);
  const raw: RadarValues = {
    NOTES: total / seconds,
    PEAK: (peakPerSecond(times, 1000) + peakPerSecond(times, 4000)) / 2,
    CHORD: steps.reduce((sum, s) => sum + s.notes.length - 1, 0) / seconds,
    CHARGE: chargePoints / seconds,
    SCRATCH: scratchPoints / seconds,
    SOFRAN: measureSofran(times, speeds, rate, seconds),
  };
  for (const axis of RADAR_AXES) radar[axis] = Math.round((100 * raw[axis]) / RADAR_REFERENCE[axis]);

  // --- 傾向 ---
  const marks = Object.fromEntries(
    TRAIT_TAGS.map((t) => [t, new Uint8Array(total)])
  ) as Record<TraitTag, Uint8Array>;
  const markSteps = (tag: TraitTag, from: number, to: number) => {
    for (let i = from; i <= to; i++) for (const n of steps[i].notes) marks[tag][n] = 1;
  };
  /** 条件が連続して成り立つ区間のうち、min 個以上のものへ印を付ける。 */
  const markRuns = (tag: TraitTag, min: number, ok: (i: number, runStart: number) => boolean) => {
    let from = 0;
    for (let i = 1; i <= steps.length; i++) {
      if (i < steps.length && ok(i, from)) continue;
      if (i - from >= min) markSteps(tag, from, i - 1);
      // 区切りの1打は次の区間の先頭にもなる（折り返し階段など）
      const reuse = i < steps.length && i - from >= 2 && ok(i, i - 1);
      from = reuse ? i - 1 : i;
    }
  };
  const gap = (i: number) => steps[i].timeMs - steps[i - 1].timeMs;
  const shareKey = (i: number) => (steps[i].mask & steps[i - 1].mask) !== 0;

  markRuns('gachi', 4, (i) => {
    const a = steps[i - 1].notes.length;
    const b = steps[i].notes.length;
    return gap(i) <= GACHI_GAP_MS + EPS && a >= 2 && b >= 2 && a + b >= 6 && shareKey(i);
  });
  for (const direction of [1, -1]) {
    markRuns('stairs', 4, (i) => {
      const a = steps[i - 1].notes;
      const b = steps[i].notes;
      return (
        gap(i) <= STREAM_GAP_MS + EPS &&
        a.length === 1 &&
        b.length === 1 &&
        notes[b[0]].l - notes[a[0]].l === direction
      );
    });
  }
  markRuns(
    'trill',
    6,
    (i, from) =>
      gap(i) <= TRILL_GAP_MS + EPS &&
      !shareKey(i) &&
      (i - from < 2 || steps[i].mask === steps[i - 2].mask)
  );
  steps.forEach((s, i) => {
    if (s.notes.length >= 3) markSteps('chord', i, i);
    if (i === 0 || gap(i) > DELAY_GAP_MS || shareKey(i)) return;
    for (const n of [...steps[i - 1].notes, ...s.notes]) {
      if (!marks.stairs[n] && !marks.trill[n]) marks.delay[n] = 1;
    }
  });
  for (let lane = 1; lane <= 7; lane++) {
    markLaneRuns(byLane[lane], times, JACK_GAP_MS, (n) => {
      if (!marks.gachi[n]) marks.jack[n] = 1;
    });
    markAxis(byLane[lane], times, steps, stepTimes, (n) => {
      if (!marks.stairs[n] && !marks.trill[n] && !marks.gachi[n]) marks.axis[n] = 1;
    });
  }
  // 拍頭に3鍵が混じる程度では乱打を途切れさせない。前後4打の平均で見る
  const averageKeys = steps.map((_, i) => {
    const around = steps.slice(Math.max(0, i - 4), i + 5);
    return around.reduce((sum, s) => sum + s.notes.length, 0) / around.length;
  });
  markRuns('randa', 8, (i) => {
    const g = gap(i);
    return (
      g > DELAY_GAP_MS &&
      g <= STREAM_GAP_MS + EPS &&
      averageKeys[i - 1] <= STREAM_MAX_KEYS &&
      averageKeys[i] <= STREAM_MAX_KEYS
    );
  });
  for (let n = 0; n < total; n++) {
    if (marks.jack[n] || marks.gachi[n] || marks.stairs[n] || marks.trill[n] || marks.delay[n]) {
      marks.randa[n] = 0;
    }
    if (notes[n].l === 0) marks.scratch[n] = 1;
    if (notes[n].end !== null) marks.cn[n] = 1;
  }
  markLaneRuns(scratchIdx, times, RENSARA_GAP_MS, (n) => {
    marks.rensara[n] = 1;
  });

  // --- タグの決定 ---
  const strength = new Map<TraitTag, number>();
  for (const tag of TRAIT_TAGS) {
    if (tag === 'sofran') continue;
    shares[tag] = marks[tag].reduce((a, b) => a + b, 0) / total;
    if (
      shares[tag] >= TAG_SHARE[tag] ||
      (shares[tag] >= TAG_SHARE[tag] * SECTION_TOTAL_FACTOR &&
        countDenseSections(marks[tag], times, startMs, TAG_SHARE[tag]) >= SECTIONS_NEEDED)
    ) {
      strength.set(tag, shares[tag] / TAG_SHARE[tag]);
    }
  }
  shares.sofran = raw.SOFRAN / 100;
  if (raw.SOFRAN >= SOFRAN_MIN_RAW) strength.set('sofran', raw.SOFRAN / SOFRAN_MIN_RAW);

  const tags = [...strength.keys()].sort(
    (a, b) =>
      strength.get(b)! - strength.get(a)! || TRAIT_TAGS.indexOf(a) - TRAIT_TAGS.indexOf(b)
  );
  return { radar, tags, shares };
}

/** 昇順配列で value 以上になる最初の位置。 */
function lowerBound(sorted: readonly number[], value: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function peakPerSecond(times: readonly number[], windowMs: number): number {
  let left = 0;
  let peak = 0;
  for (let right = 0; right < times.length; right++) {
    while (times[right] - times[left] >= windowMs - EPS) left++;
    peak = Math.max(peak, right - left + 1);
  }
  return peak / (windowMs / 1000);
}

/** 主な速度からのずれ（2倍・半分で100、ノーツ平均）＋ 1分あたりの速度変化量。停止は変化1回分。 */
function measureSofran(
  times: readonly number[],
  speeds: readonly SpeedPoint[],
  rate: number,
  seconds: number
): number {
  const points = speeds.filter((p) => p.speed > 0);
  if (points.length === 0) return 0;
  let k = 0;
  const logs = times.map((t) => {
    while (k + 1 < points.length && points[k + 1].timeMs / rate <= t + 0.01) k++;
    return Math.log2(points[k].speed);
  });
  const base = [...logs].sort((a, b) => a - b)[Math.floor((logs.length - 1) / 2)];
  const deviation = logs.reduce((sum, v) => sum + Math.min(2, Math.abs(v - base)), 0) / logs.length;

  // ノーツが近くに無い変化は、プレイに影響しないので数えない
  const nearNotes = (t: number) => {
    const i = lowerBound(times, t - 1000);
    return i < times.length && times[i] <= t + 1000;
  };
  let change = 0;
  let previous = points[0].speed;
  for (const p of speeds) {
    const t = p.timeMs / rate;
    if ((p.stopMs ?? 0) / rate >= 45 && nearNotes(t)) change += 1;
    if (p.speed <= 0) continue;
    const step = Math.abs(Math.log2(p.speed / previous));
    previous = p.speed;
    if (step > 0.03 && nearNotes(t)) change += Math.min(1, step);
  }
  return deviation * 100 + (change / seconds) * 60;
}

/** 同じレーンで maxGap 以内の間隔が3打以上続く部分。 */
function markLaneRuns(
  lane: readonly number[],
  times: readonly number[],
  maxGap: number,
  mark: (note: number) => void
): void {
  let from = 0;
  for (let i = 1; i <= lane.length; i++) {
    if (i < lane.length && times[lane[i]] - times[lane[i - 1]] <= maxGap + EPS) continue;
    if (i - from >= 3) for (let k = from; k < i; k++) mark(lane[k]);
    from = i;
  }
}

/** 同じ鍵盤が等間隔で8打以上続き、間に別の鍵盤が入り、その付近で最も目立つ区間。 */
function markAxis(
  laneNotes: readonly number[],
  times: readonly number[],
  steps: readonly Step[],
  stepTimes: readonly number[],
  mark: (note: number) => void
): void {
  let i = 0;
  while (i + 1 < laneNotes.length) {
    const interval = times[laneNotes[i + 1]] - times[laneNotes[i]];
    let j = i + 1;
    while (
      j + 1 < laneNotes.length &&
      Math.abs(times[laneNotes[j + 1]] - times[laneNotes[j]] - interval) <= interval * 0.12
    ) {
      j++;
    }
    if (j - i >= 7 && interval > AXIS_MIN_MS && interval <= AXIS_MAX_MS) {
      const first = lowerBound(stepTimes, times[laneNotes[i]] - SAME_TIME_MS);
      const last = lowerBound(stepTimes, times[laneNotes[j]] + SAME_TIME_MS + EPS) - 1;
      let between = 0;
      for (let k = i + 1; k <= j; k++) {
        const s = lowerBound(stepTimes, times[laneNotes[k - 1]] + 30);
        if (s < steps.length && stepTimes[s] < times[laneNotes[k]] - 30) between++;
      }
      let inside = 0;
      for (let k = first; k <= last; k++) inside += steps[k].notes.length;
      if (between / (j - i) >= 0.75 && (j - i + 1) / inside >= 0.3) {
        for (let k = first; k <= last; k++) steps[k].notes.forEach(mark);
      }
    }
    i = j;
  }
}

function countDenseSections(
  mark: Uint8Array,
  times: readonly number[],
  startMs: number,
  threshold: number
): number {
  const needed = Math.min(SECTION_SHARE_MAX, threshold * SECTION_SHARE_FACTOR);
  let sections = 0;
  let from = 0;
  while (from < times.length) {
    const section = Math.floor((times[from] - startMs) / SECTION_MS);
    let to = from;
    let marked = 0;
    while (to < times.length && Math.floor((times[to] - startMs) / SECTION_MS) === section) {
      marked += mark[to++];
    }
    if (to - from >= SECTION_MIN_NOTES && marked / (to - from) >= needed) sections++;
    from = to;
  }
  return sections;
}
