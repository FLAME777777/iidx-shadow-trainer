import type { BpmSegment, ChartNote } from './types';

/**
 * 譜面の特徴を、実際に流れるノーツだけから測る。
 * 生成設定・拍・小節には依存しないので、生成譜面にも外部の譜面にも同じ物差しを使える。
 * しきい値や基準量を変えたら TRAITS_VERSION を上げる。
 */
export const TRAITS_VERSION = '1.12.0';

/** 図では上から時計回りに並ぶ。IIDX のノーツレーダーと同じ配置 */
export const RADAR_AXES = ['NOTES', 'PEAK', 'SCRATCH', 'SOFRAN', 'CHARGE', 'CHORD'] as const;
export type RadarAxis = (typeof RADAR_AXES)[number];
export type RadarValues = Record<RadarAxis, number>;

/**
 * 値 100 にあたる実測量。難易度ではなく「要素の量」の目盛り。
 * 公式値との照合で決めた（docs/radar-calibration.md）。
 */
export const RADAR_REFERENCE: RadarValues = {
  NOTES: 10.6, // 個/秒
  PEAK: 19, // 個/秒
  CHORD: 4.2, // 同時押しの余分なノーツ数/秒（皿を含む）
  CHARGE: 1.4, // 点/秒
  SCRATCH: 1.43, // 枚/秒
  SOFRAN: 0.25, // 点/秒
};

/**
 * 公式値は、この4指標だけ 100 を超えると伸びが緩くなる。値 = 100 + 係数 × ln(実測量 ÷ 基準量)。
 * CHORD だけは対数だと 150 以上が縮みすぎるので、傾きの緩い直線にする。
 * 公式の 200 は表示の上限。こちらは上限を設けない。
 */
const RADAR_OVER_100: Partial<RadarValues> = { SCRATCH: 80, CHARGE: 80, SOFRAN: 50 };
const CHORD_OVER_100 = 65;

export function radarValue(axis: RadarAxis, amount: number): number {
  const ratio = amount / RADAR_REFERENCE[axis];
  if (axis === 'CHORD' && ratio > 1) return Math.round(100 + CHORD_OVER_100 * (ratio - 1));
  const over = RADAR_OVER_100[axis];
  return Math.round(ratio > 1 && over !== undefined ? 100 + over * Math.log(ratio) : 100 * ratio);
}

/** radarValue の逆。値にあたる実測量 */
export function radarAmount(axis: RadarAxis, value: number): number {
  const base = RADAR_REFERENCE[axis];
  if (value <= 100) return (base * value) / 100;
  if (axis === 'CHORD') return base * (1 + (value - 100) / CHORD_OVER_100);
  const over = RADAR_OVER_100[axis];
  return over === undefined ? (base * value) / 100 : base * Math.exp((value - 100) / over);
}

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
  delay: 'ディレイ・ズレ',
  jack: '縦連',
  chord: '同時押し',
  gachi: 'ガチ押し',
  scratch: '皿',
  rensara: '連皿',
  cn: 'CN',
  sofran: 'ソフラン',
};

/** 選択画面での並べ方。すべてのタグがどれか1つに入る */
export const TRAIT_GROUPS: readonly { label: string; tags: readonly TraitTag[] }[] = [
  { label: '配置', tags: ['stairs', 'trill', 'axis', 'jack'] },
  { label: '押し方', tags: ['randa', 'chord', 'gachi'] },
  { label: 'リズム・速度', tags: ['delay', 'sofran'] },
  { label: '皿・CN', tags: ['scratch', 'rensara', 'cn'] },
];

/** 独立したタグにせず、元のタグの派生として名前で示すもの */
export interface TraitVariants {
  /** 階段が坂（高速の階段）か */
  slope: boolean;
  /** 縦連が微縦連（乱打の中に点在する短い縦連）か */
  microJack: boolean;
}

export function traitLabel(tag: TraitTag, { slope, microJack }: Partial<TraitVariants> = {}): string {
  if (tag === 'stairs' && slope) return `${TRAIT_LABELS.stairs}（坂）`;
  if (tag === 'jack' && microJack) return `${TRAIT_LABELS.jack}（微縦連）`;
  return TRAIT_LABELS[tag];
}

/** 譜面全体のうち、該当ノーツがこの割合以上ならタグを付ける。 */
export const TAG_SHARE: Record<Exclude<TraitTag, 'sofran'>, number> = {
  randa: 0.25,
  stairs: 0.2,
  trill: 0.2,
  axis: 0.3,
  delay: 0.15,
  jack: 0.1,
  chord: 0.25,
  gachi: 0.15,
  scratch: 0.12,
  rensara: 0.08,
  cn: 0.06,
};
/** ソフランのタグは、「速度のずれ」かレーダーの SOFRAN のどちらかが届けば付ける */
const SOFRAN_MIN_DEVIATION = 15;
const SOFRAN_MIN_RADAR = 60;

// 同時押しとガチ押しは「譜面の主体かどうか」を表すので、一部の区間だけ濃くても付けない
const WHOLE_CHART_ONLY: ReadonlySet<TraitTag> = new Set(['chord', 'gachi']);
// 全体では条件に届かなくても、その3分の1以上あり、濃い区間が合計 10 秒あればタグを付ける
const SECTION_TOTAL_FACTOR = 1 / 3;
const SECTION_MS = 2000;
const SECTION_MIN_NOTES = 6;
const SECTION_SHARE_FACTOR = 2.5;
const SECTION_SHARE_MAX = 0.85;
const SECTIONS_NEEDED = 5;

const SAME_TIME_MS = 2;
const JACK_GAP_MS = 140;
const STREAM_GAP_MS = 130;
/**
 * ガチ押しの帯は BPM110〜140 の16分（136〜107ms）。1ms 未満の丸めぶんだけ広げてある。
 * これより速い連続は、同時押しが厚くても腕押しでは処理できないので乱打の側に数える。
 */
const FAST_GAP_MS = 106;
const GACHI_GAP_MS = 137;
/** ガチ押し: 連続するこの回数の平均が、この鍵数以上。間に薄い1打が挟まっても途切れさせない */
const GACHI_RUN_STEPS = 8;
const GACHI_MEAN_KEYS = 2;
/** 厚い連打: 隣り合う2回の合計鍵数 */
const THICK_PAIR_KEYS = 6;
/** 同時押し: 腕押しできる間隔で2鍵以上が続く回数と、そのうち左右の手にまたがるものの割合 */
const CHORD_GAP_MAX_MS = 500;
const CHORD_RUN_STEPS = 8;
const CHORD_WIDE_SHARE = 0.3;
const LEFT_HAND = 0b0000_1110; // 1〜3鍵（mask はレーン番号のビット）
const RIGHT_HAND = 0b1110_0000; // 5〜7鍵
/** FAST_GAP_MS より遅い流れは、同時押しがこの平均以下のときだけ乱打とみなす */
const SLOW_STREAM_MAX_KEYS = 2.2;
/** 速い打鍵がこの回数以上続く部分は「流れ」とみなし、同時押しに数えない */
const FAST_RUN_STEPS = 4;
/** 階段: 1つ飛ばし（1357 など）までを同じ流れとみなす */
const STAIRS_MAX_MOVE = 2;
/** 坂: この間隔以内で4打以上続く階段が、全体のこの割合以上 */
export const SLOPE_GAP_MS = 60;
const SLOPE_SHARE = 0.07;
/** 微縦連: この間隔以内で同じ鍵盤が2〜3打だけ続く部分が、全体のこの割合以上 */
const MICRO_JACK_GAP_MS = 125;
const MICRO_JACK_MAX_HITS = 3;
const MICRO_JACK_SHARE = 0.04;
/** 連打が切れ目なく続き、合計がこの鍵数以上になる所は縦連地帯。2か所以上あれば縦連のタグを付ける */
const JACK_ZONE_KEYS = 18;
const JACK_ZONES_NEEDED = 2;
const TRILL_GAP_MS = 150;
const DELAY_GAP_MS = 40;
/** 24分（1/6拍）は速い流れであってズレではない。BPM250 以上では 40ms 以内に入るので、拍の長さで見分ける */
const BEAT_24TH = 1 / 6;
const BEAT_24TH_TOLERANCE = 0.008;
const RENSARA_GAP_MS = 180;
const AXIS_MIN_MS = 140;
const AXIS_MAX_MS = 420;
const MIN_SECONDS = 10;
const EPS = 1e-6;
/** 速度変化のあと、読みに影響するとみなす時間 */
const SOFRAN_EFFECT_MS = 2500;
const SOFRAN_MIN_STEP = 0.01;
const MIN_STOP_MS = 45;

/** 速度の区間。speed は BPM×スクロール倍率、stopMs はこの時刻での停止時間。 */
export interface SpeedPoint {
  timeMs: number;
  speed: number;
  stopMs?: number;
}

export interface ChartTraits extends TraitVariants {
  radar: RadarValues;
  /** 目盛りに直す前の実測量（単位は RADAR_REFERENCE を参照） */
  amounts: RadarValues;
  /** 特徴が強い順 */
  tags: TraitTag[];
  /** 各タグに該当するノーツの割合（sofran のみ実測量/100） */
  shares: Record<TraitTag, number>;
  /** 坂と、短い縦連（2〜3打）に該当するノーツの割合 */
  slopeShare: number;
  shortJackShare: number;
}

/** 同時に押す鍵盤のまとまり（皿は含まない）。mask は 1〜7 鍵のビット。 */
interface Step {
  timeMs: number;
  notes: number[];
  mask: number;
}

export function speedPointsFromBpm(timeline: readonly BpmSegment[]): SpeedPoint[] {
  return timeline.map((s, i) => ({ timeMs: s.timeMs, speed: s.bpm, ...(s.stop ? { stopMs: timeline[i + 1].timeMs - s.timeMs } : {}) }));
}

/**
 * ノーツ1個ごとの配置の種類。タグに加えて、派生（坂・微縦連）を分けて持つ。
 * 派生に入るノーツは元の種類に入れず、連皿の皿は「皿」に入れない。
 */
export type NoteUnit = TraitTag | 'slope' | 'microJack';
export const NOTE_UNITS: readonly NoteUnit[] = [...TRAIT_TAGS, 'slope', 'microJack'];

export function noteUnitLabel(unit: NoteUnit): string {
  if (unit === 'slope') return traitLabel('stairs', { slope: true });
  if (unit === 'microJack') return traitLabel('jack', { microJack: true });
  return TRAIT_LABELS[unit];
}

/** rate は再生倍率。ミリ秒で決まる条件なので、倍率で特徴が変わる。 */
export function analyzeChart(
  source: readonly ChartNote[],
  speeds: readonly SpeedPoint[],
  rate = 1
): ChartTraits {
  return analyzeNotes(source, speeds, rate).traits;
}

/** ノーツの id ごとの配置の種類。1個が複数に入ることも、どれにも入らないこともある */
export function noteUnits(
  source: readonly ChartNote[],
  speeds: readonly SpeedPoint[],
  rate = 1
): Map<number, NoteUnit[]> {
  return analyzeNotes(source, speeds, rate).units();
}

function analyzeNotes(
  source: readonly ChartNote[],
  speeds: readonly SpeedPoint[],
  rate: number
): { traits: ChartTraits; units: () => Map<number, NoteUnit[]> } {
  const notes = source
    .map((n) => ({
      id: n.id,
      t: n.timeMs / rate,
      end: n.type === 1 ? (n.endTimeMs ?? n.timeMs) / rate : null,
      l: n.l,
    }))
    .sort((a, b) => a.t - b.t || a.l - b.l);
  const total = notes.length;
  const radar: RadarValues = { NOTES: 0, PEAK: 0, CHORD: 0, CHARGE: 0, SCRATCH: 0, SOFRAN: 0 };
  const shares = Object.fromEntries(TRAIT_TAGS.map((t) => [t, 0])) as Record<TraitTag, number>;
  if (total === 0) {
    const none = { slope: false, slopeShare: 0, microJack: false, shortJackShare: 0 };
    return { traits: { radar, amounts: { ...radar }, tags: [], shares, ...none }, units: () => new Map() };
  }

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
  const amounts: RadarValues = {
    NOTES: total / seconds,
    PEAK: (peakPerSecond(times, 1000) + peakPerSecond(times, 4000)) / 2,
    CHORD: countExtraSimultaneous(times) / seconds,
    CHARGE: chargePoints(notes) / seconds,
    SCRATCH: scratchIdx.length / seconds,
    SOFRAN: sofranPoints(times, speeds, rate) / seconds,
  };
  for (const axis of RADAR_AXES) radar[axis] = radarValue(axis, amounts[axis]);

  // --- 傾向 ---
  const marks = Object.fromEntries(
    TRAIT_TAGS.map((t) => [t, new Uint8Array(total)])
  ) as Record<TraitTag, Uint8Array>;
  const markSteps = (tag: TraitTag, from: number, to: number) => {
    for (let i = from; i <= to; i++) for (const n of steps[i].notes) marks[tag][n] = 1;
  };
  /** 条件が連続して成り立つ区間のうち、min 個以上のものへ印を付ける。 */
  const markRuns = (tag: TraitTag, min: number, ok: (i: number, runStart: number) => boolean) => {
    eachRun(min, ok, (from, to) => markSteps(tag, from, to));
  };
  const eachRun = (
    min: number,
    ok: (i: number, runStart: number) => boolean,
    found: (from: number, to: number) => void
  ) => {
    let from = 0;
    for (let i = 1; i <= steps.length; i++) {
      if (i < steps.length && ok(i, from)) continue;
      if (i - from >= min) found(from, i - 1);
      // 区切りの1打は次の区間の先頭にもなる（折り返し階段など）
      const reuse = i < steps.length && i - from >= 2 && ok(i, i - 1);
      from = reuse ? i - 1 : i;
    }
  };
  const gap = (i: number) => steps[i].timeMs - steps[i - 1].timeMs;
  // 直前の打鍵から、ズレとみなす短い間隔で来た打鍵
  const isOffset = new Uint8Array(steps.length);
  const tempo = speeds.filter((p) => p.speed > 0);
  for (let i = 1, k = 0; i < steps.length; i++) {
    if (gap(i) > DELAY_GAP_MS) continue;
    while (k + 1 < tempo.length && tempo[k + 1].timeMs / rate <= steps[i - 1].timeMs + 0.01) k++;
    const beats = tempo.length > 0 ? (gap(i) * rate * tempo[k].speed) / 60_000 : 0;
    if (Math.abs(beats - BEAT_24TH) > BEAT_24TH_TOLERANCE) isOffset[i] = 1;
  }
  const shareKey = (i: number) => (steps[i].mask & steps[i - 1].mask) !== 0;

  const pairKeys = (i: number) => {
    const a = steps[i - 1].notes.length;
    const b = steps[i].notes.length;
    return a >= 2 && b >= 2 ? a + b : 0;
  };
  for (let from = 0, i = 1; i <= steps.length; i++) {
    if (i < steps.length && gap(i) > FAST_GAP_MS + EPS && gap(i) <= GACHI_GAP_MS + EPS) continue;
    for (let a = from; a + GACHI_RUN_STEPS <= i; a++) {
      const keys = steps.slice(a, a + GACHI_RUN_STEPS).reduce((n, s) => n + s.notes.length, 0);
      if (keys >= GACHI_MEAN_KEYS * GACHI_RUN_STEPS) markSteps('gachi', a, a + GACHI_RUN_STEPS - 1);
    }
    from = i;
  }
  // 帯より速い厚い連打は乱打の側。同じ形の繰り返しだけは縦連として扱う
  const fastThick = new Uint8Array(total);
  for (let i = 1; i < steps.length; i++) {
    if (gap(i) > FAST_GAP_MS + EPS || isOffset[i]) continue;
    if (pairKeys(i) < THICK_PAIR_KEYS || steps[i].mask === steps[i - 1].mask) continue;
    for (const n of [...steps[i - 1].notes, ...steps[i].notes]) fastThick[n] = 1;
  }
  /** 1鍵ずつ同じ向きに進む動きか。何鍵先まで認めるかを maxMove で決める */
  const isClimb = (i: number, direction: number, maxMove: number) => {
    const a = steps[i - 1].notes;
    const b = steps[i].notes;
    const move = (notes[b[0]].l - notes[a[0]].l) * direction;
    return a.length === 1 && b.length === 1 && move >= 1 && move <= maxMove;
  };
  const slopeSteps = new Uint8Array(steps.length);
  for (const direction of [1, -1]) {
    markRuns('stairs', 4, (i) => gap(i) <= STREAM_GAP_MS + EPS && isClimb(i, direction, 1));
    eachRun(
      4,
      (i) => gap(i) <= SLOPE_GAP_MS + EPS && isClimb(i, direction, STAIRS_MAX_MOVE),
      (from, to) => slopeSteps.fill(1, from, to + 1)
    );
  }
  const slopeShare = slopeSteps.reduce((a, b) => a + b, 0) / total;
  const slope = slopeShare >= SLOPE_SHARE;
  // 1つ飛ばしを含む階段は乱打などでもあるので、ほかの傾向から除くのは隣どうしの階段だけ
  const strictStairs = marks.stairs.slice();
  for (const direction of [1, -1]) {
    markRuns(
      'stairs',
      4,
      (i) => !isOffset[i] && gap(i) <= STREAM_GAP_MS + EPS && isClimb(i, direction, STAIRS_MAX_MOVE)
    );
  }
  markRuns(
    'trill',
    6,
    (i, from) =>
      gap(i) <= TRILL_GAP_MS + EPS &&
      !shareKey(i) &&
      (i - from < 2 || steps[i].mask === steps[i - 2].mask)
  );
  // 同時押し: 腕押しできる間隔で続く、横に広い同時押し。ガチ押しに数えた部分は除く
  const isChord = (i: number) =>
    steps[i].notes.length >= 2 &&
    !marks.gachi[steps[i].notes[0]] &&
    (i === 0 || gap(i) > FAST_GAP_MS + EPS) &&
    (i + 1 >= steps.length || gap(i + 1) > FAST_GAP_MS + EPS);
  for (let from = 0; from < steps.length; ) {
    let to = from;
    while (to < steps.length && isChord(to) && (to === from || gap(to) <= CHORD_GAP_MAX_MS)) to++;
    if (to - from >= CHORD_RUN_STEPS) {
      const run = steps.slice(from, to);
      const count = (list: Step[]) => list.reduce((sum, s) => sum + s.notes.length, 0);
      const wide = run.filter((s) => (s.mask & LEFT_HAND) !== 0 && (s.mask & RIGHT_HAND) !== 0);
      if (count(wide) >= count(run) * CHORD_WIDE_SHARE) markSteps('chord', from, to - 1);
    }
    from = Math.max(to, from + 1);
  }
  steps.forEach((s, i) => {
    if (!isOffset[i] || shareKey(i)) return;
    for (const n of [...steps[i - 1].notes, ...s.notes]) {
      if (!strictStairs[n] && !marks.trill[n]) marks.delay[n] = 1;
    }
  });
  for (let lane = 1; lane <= 7; lane++) {
    markLaneRuns(byLane[lane], times, JACK_GAP_MS, (n) => {
      if (!marks.gachi[n] && !fastThick[n]) marks.jack[n] = 1;
    });
    markAxis(byLane[lane], times, steps, stepTimes, (n) => {
      if (!strictStairs[n] && !marks.trill[n] && !marks.gachi[n]) marks.axis[n] = 1;
    });
  }
  // 拍頭に3鍵が混じる程度では乱打を途切れさせない。前後4打の平均で見る
  const averageKeys = steps.map((_, i) => {
    const around = steps.slice(Math.max(0, i - 4), i + 5);
    return around.reduce((sum, s) => sum + s.notes.length, 0) / around.length;
  });
  markRuns(
    'randa',
    8,
    (i) =>
      !isOffset[i] &&
      gap(i) <= STREAM_GAP_MS + EPS &&
      Math.max(averageKeys[i - 1], averageKeys[i]) <= SLOW_STREAM_MAX_KEYS
  );
  markRuns('randa', FAST_RUN_STEPS, (i) => !isOffset[i] && gap(i) <= FAST_GAP_MS + EPS);
  for (let n = 0; n < total; n++) {
    if (marks.jack[n] || marks.gachi[n] || strictStairs[n] || marks.trill[n] || marks.delay[n]) {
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
      (!WHOLE_CHART_ONLY.has(tag) &&
        shares[tag] >= TAG_SHARE[tag] * SECTION_TOTAL_FACTOR &&
        countDenseSections(marks[tag], times, startMs, TAG_SHARE[tag]) >= SECTIONS_NEEDED)
    ) {
      strength.set(tag, shares[tag] / TAG_SHARE[tag]);
    }
  }
  const deviation = measureSpeedDeviation(times, speeds, rate, seconds);
  shares.sofran = deviation / 100;
  const sofran = Math.max(deviation / SOFRAN_MIN_DEVIATION, radar.SOFRAN / SOFRAN_MIN_RADAR);
  if (sofran >= 1) strength.set('sofran', sofran);

  if (slope) {
    strength.set('stairs', Math.max(strength.get('stairs') ?? 0, slopeShare / SLOPE_SHARE));
  }

  // 微縦連は「乱打の中に短い縦連が点在する」譜面。しっかりした縦連があれば縦連のまま
  const inShortJack = new Uint8Array(total);
  const { shortKeys, zones } = shortJacks(
    byLane.slice(1),
    times,
    // 厚い同時押しの連続では、同じ鍵が偶然重なる。縦連と同じく数えない
    (n) => marks.gachi[n] === 0 && fastThick[n] === 0,
    (n) => {
      inShortJack[n] = 1;
    }
  );
  const shortJackShare = shortKeys / total;
  // 全体の割合では届かなくても、しっかりした縦連地帯が繰り返し出れば縦連とみなす
  if (zones >= JACK_ZONES_NEEDED && !strength.has('jack')) strength.set('jack', 1);
  const randa = strength.get('randa');
  const microJack =
    shortJackShare >= MICRO_JACK_SHARE &&
    randa !== undefined &&
    !strength.has('jack');
  // 乱打に混ざる要素なので、並び順は乱打より後ろにする
  if (microJack) strength.set('jack', Math.min(randa, shortJackShare / TAG_SHARE.jack));

  // ディレイが全体で条件に届く譜面は、乱打などの割合が高くてもディレイを先頭にする
  const leading = shares.delay >= TAG_SHARE.delay ? 'delay' : null;
  const tags = [...strength.keys()].sort(
    (a, b) =>
      Number(b === leading) - Number(a === leading) ||
      strength.get(b)! - strength.get(a)! || TRAIT_TAGS.indexOf(a) - TRAIT_TAGS.indexOf(b)
  );

  const units = () => {
    const inSlope = new Uint8Array(total);
    steps.forEach((step, i) => {
      if (slopeSteps[i]) for (const n of step.notes) inSlope[n] = 1;
    });
    const afterChange = sofranWeights(times, speeds, rate);
    const out = new Map<number, NoteUnit[]>();
    notes.forEach((note, n) => {
      const list = TRAIT_TAGS.filter((tag) => {
        if (tag === 'stairs') return marks.stairs[n] && !inSlope[n];
        if (tag === 'jack') return marks.jack[n] && !inShortJack[n];
        if (tag === 'scratch') return marks.scratch[n] && !marks.rensara[n];
        if (tag === 'sofran') return afterChange[n] > 0;
        return marks[tag][n];
      }) as NoteUnit[];
      if (inSlope[n]) list.push('slope');
      if (inShortJack[n]) list.push('microJack');
      out.set(note.id, list);
    });
    return out;
  };
  return { traits: { radar, amounts, tags, shares, slope, slopeShare, microJack, shortJackShare }, units };
}

/** 2〜3打だけの連打に入る鍵数と、連打が切れ目なく続く「縦連地帯」の数。 */
function shortJacks(
  lanes: readonly (readonly number[])[],
  times: readonly number[],
  counts: (note: number) => boolean,
  markShort: (note: number) => void
): { shortKeys: number; zones: number } {
  const runs: { from: number; to: number; hits: number; counted: number }[] = [];
  for (const lane of lanes) {
    for (let i = 0, j = 0; i < lane.length; i = ++j) {
      while (j + 1 < lane.length && times[lane[j + 1]] - times[lane[j]] <= MICRO_JACK_GAP_MS + EPS) j++;
      if (j > i) {
        const counted = lane.slice(i, j + 1).filter(counts);
        if (j - i + 1 <= MICRO_JACK_MAX_HITS) counted.forEach(markShort);
        runs.push({ from: times[lane[i]], to: times[lane[j]], hits: j - i + 1, counted: counted.length });
      }
    }
  }
  runs.sort((a, b) => a.from - b.from);
  let shortKeys = 0;
  let zones = 0;
  let end = -Infinity;
  let keys = 0;
  for (const run of runs) {
    if (run.hits <= MICRO_JACK_MAX_HITS) shortKeys += run.counted;
    if (run.from - end > MICRO_JACK_GAP_MS + EPS) keys = 0;
    // 地帯の途中で初めて基準に届いたときだけ数える
    if (keys < JACK_ZONE_KEYS && keys + run.hits >= JACK_ZONE_KEYS) zones++;
    keys += run.hits;
    end = Math.max(end, run.to);
  }
  return { shortKeys, zones };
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

/** 同時（皿を含む）に来るノーツの、2個目以降の数 */
function countExtraSimultaneous(times: readonly number[]): number {
  let extra = 0;
  let head = times[0];
  for (let i = 1; i < times.length; i++) {
    if (times[i] - head <= SAME_TIME_MS) extra++;
    else head = times[i];
  }
  return extra;
}

/**
 * CN 1本につき1点と、別の CN を押さえている間に叩くノーツ1個につき1点。
 * 何本押さえていても1点。両端との同時は「押さえている間」に含む。
 */
function chargePoints(notes: readonly { t: number; end: number | null }[]): number {
  let points = 0;
  // 始まった CN のうち、終わりが遅い2本。自分自身を除いて調べるために2本持つ
  let latest = -1;
  let second = -1;
  let next = 0;
  const endOf = (i: number) => (i < 0 ? -Infinity : (notes[i].end ?? -Infinity));
  notes.forEach((n, i) => {
    for (; next < notes.length && notes[next].t <= n.t + SAME_TIME_MS; next++) {
      if (notes[next].end === null) continue;
      if (endOf(next) > endOf(latest)) {
        second = latest;
        latest = next;
      } else if (endOf(next) > endOf(second)) {
        second = next;
      }
    }
    if (n.end !== null) points++;
    if (endOf(latest === i ? second : latest) >= n.t - SAME_TIME_MS) points++;
  });
  return points;
}

/**
 * 速度変化・停止の直後に叩くノーツを数える。重みは変化の瞬間が最大で、2.5秒かけて 0 になる。
 * 変化幅は小さくても効くので、4乗根で弱く効かせる。
 */
const sofranPoints = (times: readonly number[], speeds: readonly SpeedPoint[], rate: number): number =>
  sofranWeights(times, speeds, rate).reduce((a, b) => a + b, 0);

function sofranWeights(times: readonly number[], speeds: readonly SpeedPoint[], rate: number): number[] {
  const events: { t: number; weight: number }[] = [];
  let previous = 0;
  for (const p of speeds) {
    const t = p.timeMs / rate;
    let weight = (p.stopMs ?? 0) / rate >= MIN_STOP_MS ? 1 : 0;
    if (p.speed > 0) {
      const step = previous > 0 ? Math.abs(Math.log2(p.speed / previous)) : 0;
      previous = p.speed;
      if (step > SOFRAN_MIN_STEP) weight = Math.max(weight, step ** 0.25);
    }
    // 最初のノーツより前の変化は、プレイに影響しない
    if (weight > 0 && t > times[0]) events.push({ t, weight });
  }
  let first = 0;
  return times.map((t) => {
    while (first < events.length && events[first].t + SOFRAN_EFFECT_MS <= t) first++;
    let strongest = 0;
    for (let i = first; i < events.length && events[i].t <= t + 1; i++) {
      const fade = 1 - Math.max(0, t - events[i].t) / SOFRAN_EFFECT_MS;
      strongest = Math.max(strongest, events[i].weight * fade);
    }
    return strongest;
  });
}

/** 主な速度からのずれ（2倍・半分で100、ノーツ平均）＋ 1分あたりの速度変化量。停止は変化1回分。 */
function measureSpeedDeviation(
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
    if ((p.stopMs ?? 0) / rate >= MIN_STOP_MS && nearNotes(t)) change += 1;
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
