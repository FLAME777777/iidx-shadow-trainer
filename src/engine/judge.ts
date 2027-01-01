import type {
  ChartNote,
  GaugeSample,
  GaugeType,
  InputEdgeKind,
  JudgeCounts,
  JudgeFeedback,
  JudgeKind,
  JudgeLiveSnapshot,
  JudgeRecord,
  JudgeTiming,
  LaneHit,
} from './types';
import { GAUGE_LADDER, fallbackOf, pickGauge, startOf } from './gaugeShift';
import type { GaugeFloor, KeptShift, LadderGauge, MovingShift } from './gaugeShift';

/** 判定幅（ms、前後それぞれ） */
export interface JudgeWindow {
  PGREAT: number;
  GREAT: number;
  GOOD: number;
  BAD: number;
}

export interface JudgeWindows {
  tap: JudgeWindow;
  /** CN 終点（離し） */
  tail: JudgeWindow;
}

/**
 * easy・hard は LR2 の EASY・HARD。皿と鍵盤で幅は変えない。出典は docs/judge-timing.md。
 * 値を変えると同じ設定の過去の記録と混ざるが、分析は記録に残した数値で分けるので影響しない。
 */
export const JUDGE_TIMINGS: Record<JudgeTiming, JudgeWindows> = {
  easy: {
    tap: { PGREAT: 21, GREAT: 60, GOOD: 120, BAD: 200 },
    tail: { PGREAT: 120, GREAT: 120, GOOD: 120, BAD: 200 },
  },
  normal: {
    tap: { PGREAT: 16.67, GREAT: 33.33, GOOD: 100, BAD: 150 },
    tail: { PGREAT: 25, GREAT: 50, GOOD: 120, BAD: 150 },
  },
  hard: {
    tap: { PGREAT: 15, GREAT: 30, GOOD: 60, BAD: 200 },
    tail: { PGREAT: 60, GREAT: 60, GOOD: 60, BAD: 200 },
  },
};

export const JUDGE_TIMING_LABELS: Record<JudgeTiming, string> = {
  easy: 'EASY（BMS）',
  normal: 'NORMAL（IIDX）',
  hard: 'HARD',
};

export const isJudgeTiming = (value: unknown): value is JudgeTiming =>
  value === 'easy' || value === 'normal' || value === 'hard';

/** 外部ファイルから読んだ判定幅が、狭い順に並ぶ現実的な数値か */
export function isJudgeWindows(value: unknown): value is JudgeWindows {
  return (['tap', 'tail'] as const).every((part) => {
    const w = (value as Partial<JudgeWindows> | null | undefined)?.[part];
    const widths = [0, w?.PGREAT, w?.GREAT, w?.GOOD, w?.BAD, 1000];
    return widths.every((v, i) => Number.isFinite(v) && (i === 0 || v! >= widths[i - 1]!));
  });
}

export function classifyDelta(deltaMs: number, window: JudgeWindow): JudgeKind | null {
  const abs = Math.abs(deltaMs);
  if (abs <= window.PGREAT) return 'PGREAT';
  if (abs <= window.GREAT) return 'GREAT';
  if (abs <= window.GOOD) return 'GOOD';
  if (abs <= window.BAD) return 'BAD';
  return null;
}

export function computeDjLevel(
  scoreRate: number
): 'AAA' | 'AA' | 'A' | 'B' | 'C' | 'D' | 'E' | 'F' {
  if (scoreRate >= 8 / 9) return 'AAA';
  if (scoreRate >= 7 / 9) return 'AA';
  if (scoreRate >= 6 / 9) return 'A';
  if (scoreRate >= 5 / 9) return 'B';
  if (scoreRate >= 4 / 9) return 'C';
  if (scoreRate >= 3 / 9) return 'D';
  if (scoreRate >= 2 / 9) return 'E';
  return 'F';
}

const GAUGE_SAMPLE_STEP_MS = 500;

/**
 * 空打ちを空POORとする範囲。同じレーンのノーツの、この時間だけ前から後まで。離れた空打ちは何も起きない。
 * 値は beatoraja の7鍵の設定と同じで、判定幅の設定によらない。
 */
export const EMPTY_POOR_MS = { before: 500, after: 150 } as const;

type NoteState = 'pending' | 'holding' | 'hit' | 'missed' | 'skipped';

/** HCN の、16分ごとの増減の進み具合 */
interface HellNote {
  idx: number;
  tickMs: number;
  tickCount: number;
  nextTick: number;
  /** 一度でも離したか、始点を逃した。以後コンボとスコアは付かない */
  broken: boolean;
  /** broken になったあとに、押し直しているか */
  held: boolean;
}

const HELL_TICK_BEATS = 0.25;

/**
 * 0にならないゲージの減り方。easy と assist-easy は beatoraja（SEVENKEYS）の値で、本家の値が取れたら置き換える（AID-011）。
 * 増え方と始まりの値は、どれも normal と同じ。
 */
const GROOVE_DAMAGE: Readonly<Partial<Record<GaugeType, { bad: number; miss: number; emptyPoor: number }>>> = {
  'assist-easy': { bad: 1.5, miss: 3, emptyPoor: 0.5 },
  easy: { bad: 1.5, miss: 4.5, emptyPoor: 1 },
  normal: { bad: 4, miss: 6, emptyPoor: 2 },
};

/** 段位のゲージ（%）。beatoraja の LR2 段位ゲージの値（表の指定は gauge_lr2）。本家の値が取れたら見直す（DAN-002） */
const CLASS_GAUGE = { gain: 0.1, good: 0.05, bad: 2, miss: 3, emptyPoor: 2, softBelow: 32, soft: 0.6, deadBelow: 2 } as const;

export class JudgeEngine {
  private readonly emptyPoorAnywhere: boolean;

  private windows: JudgeWindows = JUDGE_TIMINGS.normal;

  /** emptyPoorAnywhere は、どこで空打ちしても空POORになっていた 1.1.0 以前の記録を再生するためのもの */
  public constructor({ emptyPoorAnywhere = false } = {}) {
    this.emptyPoorAnywhere = emptyPoorAnywhere;
  }

  private notes: ChartNote[] = [];
  private states: NoteState[] = [];
  private holdingByLane = new Map<number, number>(); // lane -> note index
  private consumedNoteIds = new Set<number>();
  private holdingNoteIds = new Set<number>();
  private failedCnIds = new Set<number>();
  private completedCnIds = new Set<number>();

  /** 選んだゲージ。自動の切り替えがなければ、gaugeType と同じ */
  private selectedGauge: GaugeType = 'normal';
  private gaugeFloor: GaugeFloor = 'assist-easy';
  private shift: MovingShift | null = null;
  /** ゲージがなくなったら、ノーツを反応させない */
  private freezes = false;
  /** 自動の切り替えがあるときだけ使う、同時に進めているゲージ */
  private runningGauges: { type: GaugeType; value: number; deadAtMs: number | null; history: GaugeSample[] }[] = [];
  private gaugeType: GaugeType = 'normal';
  private gauge = 22;
  private gaugeDead = false;
  private gaugeDeadAtMs: number | null = null;
  private lastGaugeSampleMs = 0;
  private gaugeHistory: GaugeSample[] = [];

  private counts: JudgeCounts = {
    PGREAT: 0,
    GREAT: 0,
    GOOD: 0,
    BAD: 0,
    POOR: 0,
    emptyPoor: 0,
  };
  private fastCount = 0;
  private slowCount = 0;
  private combo = 0;
  private maxCombo = 0;
  private exScore = 0;
  private totalJudgements = 0;
  private judgedCount = 0;
  private lastFeedback: JudgeFeedback | null = null;
  private laneHits: (LaneHit | null)[] = new Array<LaneHit | null>(8).fill(null);
  private fullComboAtPerfMs: number | null = null;
  private records: JudgeRecord[] = [];
  private scanStartIdx = 0;
  private hells: HellNote[] = [];
  private hellStart = 0;
  /** 見逃し処理をどの譜面時刻まで確定させたか。後戻りしない。 */
  private watermarkMs = Number.NEGATIVE_INFINITY;

  /** 段位で、前の曲から続いているコンボ。1度でも切れたら0 */
  private linkedCombo = 0;
  private longest = 0;

  /** 段位の2曲目からは、ゲージとコンボを前の曲から引き継ぐ（DAN-003）。reset のすぐ後に呼ぶ */
  public carry(gauge: number, combo: number): void {
    this.gauge = gauge;
    this.gaugeHistory = [{ timeMs: 0, gauge }];
    this.linkedCombo = combo;
    this.longest = combo;
  }
  /** 次の曲へ引き継ぐコンボと、ここまででいちばん長いコンボ */
  public get linked(): { combo: number; longest: number } {
    return { combo: this.combo + this.linkedCombo, longest: this.longest };
  }

  /** 判定幅はここで決まり、次の reset まで変わらない */
  public reset(
    notes: ChartNote[],
    gaugeType: GaugeType,
    windows: JudgeWindows = JUDGE_TIMINGS.normal,
    shift: KeptShift | null = null,
    floor: GaugeFloor = 'assist-easy'
  ): void {
    this.gaugeFloor = floor;
    this.windows = windows;
    this.freezes = shift === 'freeze';
    this.shift = shift === 'freeze' ? null : shift;
    this.notes = notes;
    this.states = new Array<NoteState>(notes.length).fill('pending');
    this.holdingByLane.clear();
    this.consumedNoteIds.clear();
    this.holdingNoteIds.clear();
    this.failedCnIds.clear();
    this.completedCnIds.clear();

    this.selectedGauge = gaugeType;
    this.resetMetricsOnly(0);
    this.totalJudgements = this.countTotalJudgements(notes, 0);
    this.scanStartIdx = 0;
    this.watermarkMs = Number.NEGATIVE_INFINITY;
    this.resetHells();
  }

  public resetFromTime(startTimeMs: number): void {
    this.holdingByLane.clear();
    this.consumedNoteIds.clear();
    this.holdingNoteIds.clear();
    this.failedCnIds.clear();
    this.completedCnIds.clear();

    let firstPendingIdx = this.notes.length;
    for (let i = 0; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (n.timeMs < startTimeMs - this.windows.tap.BAD) {
        this.states[i] = 'skipped';
        this.consumedNoteIds.add(n.id);
      } else {
        this.states[i] = 'pending';
        if (firstPendingIdx === this.notes.length) {
          firstPendingIdx = i;
        }
      }
    }

    this.scanStartIdx = firstPendingIdx;
    this.resetHells();
    this.watermarkMs = Number.NEGATIVE_INFINITY;
    this.resetMetricsOnly(startTimeMs);
    this.totalJudgements = this.countTotalJudgements(this.notes, firstPendingIdx);
  }

  public updateNotes(notes: ChartNote[]): void {
    this.notes = notes;
    while (this.states.length < notes.length) {
      const idx = this.states.length;
      this.states.push('pending');
      this.totalJudgements += notes[idx].type === 1 ? 2 : 1;
      this.addHell(idx);
    }
  }

  private resetHells(): void {
    this.hells = [];
    this.hellStart = 0;
    for (let i = 0; i < this.notes.length; i++) if (this.states[i] === 'pending') this.addHell(i);
  }

  private addHell(idx: number): void {
    const n = this.notes[idx];
    if (!n.hell || n.end === undefined || n.endTimeMs === undefined) return;
    const steps = (n.end - n.t) / HELL_TICK_BEATS;
    this.hells.push({
      idx,
      tickMs: (n.endTimeMs - n.timeMs) / steps,
      tickCount: Math.ceil(steps - 1e-6) - 1,
      nextTick: 1,
      broken: false,
      held: false,
    });
  }

  private hellOf(idx: number): HellNote | undefined {
    for (let i = this.hellStart; i < this.hells.length && this.hells[i].idx <= idx; i++) {
      if (this.hells[i].idx === idx) return this.hells[i];
    }
    return undefined;
  }

  /** 途中で離されて、まだ続いている HCN */
  private brokenHellAt(lane: number, timeMs: number): HellNote | undefined {
    for (let i = this.hellStart; i < this.hells.length; i++) {
      const n = this.notes[this.hells[i].idx];
      if (n.timeMs > timeMs + this.windows.tap.BAD) return undefined;
      if (n.l === lane && this.hells[i].broken && timeMs < n.endTimeMs!) return this.hells[i];
    }
    return undefined;
  }

  private setHellHeld(hell: HellNote, held: boolean): void {
    const { id } = this.notes[hell.idx];
    hell.held = held;
    if (held) {
      this.holdingNoteIds.add(id);
      this.failedCnIds.delete(id);
    } else {
      this.holdingNoteIds.delete(id);
      this.failedCnIds.add(id);
    }
  }

  private breakHell(idx: number, held: boolean): void {
    const hell = this.hellOf(idx);
    if (!hell) return;
    hell.broken = true;
    this.setHellHeld(hell, held);
  }

  public setGaugeType(gaugeType: GaugeType): void {
    if (this.selectedGauge === gaugeType) return;
    this.selectedGauge = gaugeType;
    if (this.shift) return this.shiftGauge();
    this.gaugeType = gaugeType;
    if (this.judgedCount === 0) {
      this.gauge = startOf(gaugeType);
      this.gaugeDead = false;
      this.gaugeDeadAtMs = null;
      this.gaugeHistory = [{ timeMs: 0, gauge: this.gauge }];
    }
  }

  public handleInput(
    lane: number,
    kind: InputEdgeKind,
    chartTimeMs: number,
    perfNowMs: number
  ): JudgeRecord | null {
    if (lane < 0 || lane > 7) return null;

    // 打鍵より前に期限が切れていた見逃しを先に確定させる。
    // これを描画フレーム任せにすると、同じ打鍵でもコンボとゲージの結果が変わる。
    this.update(chartTimeMs, perfNowMs);
    if (this.isFrozen) return null;

    if (kind === 'release') {
      return this.handleRelease(lane, chartTimeMs, perfNowMs);
    }

    const heldIdx = this.holdingByLane.get(lane);
    if (lane === 0 && heldIdx !== undefined) return this.turnScratch(heldIdx, chartTimeMs, perfNowMs);

    let targetIdx = -1;
    for (let i = this.scanStartIdx; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (n.timeMs > chartTimeMs + this.windows.tap.BAD) break;
      if (this.states[i] !== 'pending') continue;
      if (n.l !== lane) continue;
      if (Math.abs(chartTimeMs - n.timeMs) <= this.windows.tap.BAD) {
        targetIdx = i;
        break;
      }
    }

    const broken = this.brokenHellAt(lane, chartTimeMs);
    if (
      broken &&
      (targetIdx === -1 || Math.abs(chartTimeMs - this.notes[targetIdx].timeMs) > this.windows.tap.GOOD)
    ) {
      // HCN は途中から押し直せる。ゲージだけが戻り、コンボはつながらない
      this.setHellHeld(broken, true);
      return null;
    }

    if (targetIdx === -1) {
      if (!this.emptyPoorAnywhere && !this.isNearNote(lane, chartTimeMs)) return null;
      return this.applyEmptyPoor(lane, chartTimeMs, perfNowMs);
    }

    return this.hitNote(targetIdx, chartTimeMs, perfNowMs);
  }

  /**
   * 回している皿が逆向きになった。BSS はそこで終わり、MSS は同じ操作で次の区間が始まる。
   * HBSS を早く返しすぎたときは、回し続けているものとして扱う。
   */
  private turnScratch(idx: number, chartTimeMs: number, perfNowMs: number): JudgeRecord | null {
    const note = this.notes[idx];
    const tail = this.handleRelease(0, chartTimeMs, perfNowMs);
    if (this.isFrozen) return tail;
    const hell = this.brokenHellAt(0, chartTimeMs);
    if (hell) this.setHellHeld(hell, true);
    if (note.mss === undefined) return tail;
    for (let i = idx + 1; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (n.timeMs > chartTimeMs + this.windows.tap.BAD) break;
      if (n.l !== 0 || this.states[i] !== 'pending') continue;
      return n.mss === note.mss + 1 && Math.abs(chartTimeMs - n.timeMs) <= this.windows.tap.BAD
        ? this.hitNote(i, chartTimeMs, perfNowMs)
        : tail;
    }
    return tail;
  }

  private hitNote(targetIdx: number, chartTimeMs: number, perfNowMs: number): JudgeRecord {
    const note = this.notes[targetIdx];
    const { l: lane } = note;
    const deltaMs = chartTimeMs - note.timeMs;
    const judge = classifyDelta(deltaMs, this.windows.tap) ?? 'BAD';

    if (note.type === 1 && note.endTimeMs !== undefined) {
      if (judge === 'BAD') {
        // CN 始点 BAD → 消えずに暗い色へ変化して残る
        this.states[targetIdx] = 'missed';
        this.consumedNoteIds.add(note.id);
        this.failedCnIds.add(note.id);
        this.breakHell(targetIdx, true);
        this.judgedCount += 1;
        return this.applyJudge(note.id, lane, 'cn-head', 'BAD', deltaMs, note.timeMs, perfNowMs, false);
      }
      this.states[targetIdx] = 'holding';
      this.holdingByLane.set(lane, targetIdx);
      this.holdingNoteIds.add(note.id);
      return this.applyJudge(note.id, lane, 'cn-head', judge, deltaMs, note.timeMs, perfNowMs, false);
    }

    // 通常ノーツ（内部状態は処理済みにし、描画側では判定ライン到達まで残す）
    this.states[targetIdx] = judge === 'BAD' ? 'missed' : 'hit';
    this.consumedNoteIds.add(note.id);
    return this.applyJudge(note.id, lane, 'tap', judge, deltaMs, note.timeMs, perfNowMs, false);
  }

  private isNearNote(lane: number, timeMs: number): boolean {
    const from = timeMs - EMPTY_POOR_MS.after;
    let lo = 0;
    let hi = this.notes.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.notes[mid].timeMs < from) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < this.notes.length; i++) {
      if (this.notes[i].timeMs > timeMs + EMPTY_POOR_MS.before) return false;
      if (this.notes[i].l === lane) return true;
    }
    return false;
  }

  private handleRelease(
    lane: number,
    chartTimeMs: number,
    perfNowMs: number
  ): JudgeRecord | null {
    const idx = this.holdingByLane.get(lane);
    if (idx === undefined) {
      const hell = this.brokenHellAt(lane, chartTimeMs);
      if (hell?.held) this.setHellHeld(hell, false);
      return null;
    }

    const note = this.notes[idx];
    const endTimeMs = note.endTimeMs ?? note.timeMs;
    const deltaMs = chartTimeMs - endTimeMs;

    this.holdingByLane.delete(lane);
    this.holdingNoteIds.delete(note.id);
    this.consumedNoteIds.add(note.id);

    if (deltaMs < -this.windows.tail.BAD) {
      // CN 途中離し → 消えずに暗い色へ変化して終点まで流れ続ける
      this.states[idx] = 'missed';
      this.failedCnIds.add(note.id);
      this.breakHell(idx, false);
      return this.applyJudge(note.id, lane, 'cn-tail', 'POOR', deltaMs, endTimeMs, perfNowMs, false);
    }

    const judge = classifyDelta(deltaMs, this.windows.tail) ?? 'BAD';
    if (judge === 'BAD') {
      this.states[idx] = 'missed';
      this.failedCnIds.add(note.id);
    } else {
      this.states[idx] = 'hit';
      this.completedCnIds.add(note.id);
    }
    return this.applyJudge(note.id, lane, 'cn-tail', judge, deltaMs, endTimeMs, perfNowMs, false);
  }

  public update(currentChartTimeMs: number, perfNowMs: number): void {
    while (this.scanStartIdx < this.notes.length) {
      const st = this.states[this.scanStartIdx];
      if (st === 'hit' || st === 'missed' || st === 'skipped') {
        this.scanStartIdx++;
      } else {
        break;
      }
    }

    // 期限切れを集め、ノーツ順ではなく「期限の早い順」に適用する。
    // こうすると、1回でまとめて進めても細かく刻んで進めても結果が一致する。
    const due: { idx: number; deadlineMs: number; hell?: HellNote }[] = [];
    this.collectHellTicks(currentChartTimeMs, due);
    for (let i = this.scanStartIdx; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (currentChartTimeMs - n.timeMs <= this.windows.tap.BAD) break;
      const st = this.states[i];
      if (st === 'pending') {
        due.push({ idx: i, deadlineMs: n.timeMs + this.windows.tap.BAD });
      } else if (st === 'holding') {
        const endMs = n.endTimeMs ?? n.timeMs;
        if (currentChartTimeMs - endMs > this.windows.tail.BAD) {
          due.push({ idx: i, deadlineMs: endMs + this.windows.tail.BAD });
        }
      }
    }
    due.sort(
      (a, b) => a.deadlineMs - b.deadlineMs || a.idx - b.idx || Number(!a.hell) - Number(!b.hell)
    );

    for (const { idx, deadlineMs, hell } of due) {
      this.sampleGaugeUntil(deadlineMs);
      if (hell) this.applyHellTick(hell, deadlineMs, perfNowMs);
      else this.applyExpiry(idx, perfNowMs);
    }
    this.sampleGaugeUntil(currentChartTimeMs);
    if (currentChartTimeMs > this.watermarkMs) this.watermarkMs = currentChartTimeMs;
  }

  private collectHellTicks(
    untilMs: number,
    due: { idx: number; deadlineMs: number; hell?: HellNote }[]
  ): void {
    while (this.hellStart < this.hells.length) {
      const hell = this.hells[this.hellStart];
      const n = this.notes[hell.idx];
      const state = this.states[hell.idx];
      const settled = state !== 'pending' && state !== 'holding';
      if (!settled || hell.nextTick <= hell.tickCount || untilMs <= n.endTimeMs!) break;
      if (hell.held) this.setHellHeld(hell, false);
      this.hellStart++;
    }
    for (let i = this.hellStart; i < this.hells.length; i++) {
      const hell = this.hells[i];
      const n = this.notes[hell.idx];
      if (n.timeMs >= untilMs) break;
      for (; hell.nextTick <= hell.tickCount; hell.nextTick++) {
        const deadlineMs = n.timeMs + hell.nextTick * hell.tickMs;
        if (deadlineMs >= untilMs) break;
        due.push({ idx: hell.idx, deadlineMs, hell });
      }
    }
  }

  /** 押していればゲージが増え、離していれば空POORと同じだけ減る */
  private applyHellTick(hell: HellNote, atMs: number, perfNowMs: number): void {
    if (this.isFrozen) return;
    const state = this.states[hell.idx];
    if (state === 'holding' || (hell.broken && hell.held)) this.updateGauge('GREAT', false, atMs);
    else if (hell.broken) this.applyEmptyPoor(this.notes[hell.idx].l, atMs, perfNowMs);
  }

  private applyExpiry(idx: number, perfNowMs: number): void {
    const n = this.notes[idx];
    const wasHolding = this.states[idx] === 'holding';
    this.states[idx] = 'missed';
    this.consumedNoteIds.add(n.id);
    if (wasHolding) {
      this.holdingByLane.delete(n.l);
      this.holdingNoteIds.delete(n.id);
      this.failedCnIds.add(n.id);
      const endMs = n.endTimeMs ?? n.timeMs;
      this.applyJudge(n.id, n.l, 'cn-tail', 'POOR', Number.NaN, endMs, perfNowMs, true);
      return;
    }
    if (n.type === 1) {
      this.failedCnIds.add(n.id);
      this.breakHell(idx, false);
      this.judgedCount += 1;
    }
    const phase = n.type === 1 ? 'cn-head' : 'tap';
    this.applyJudge(n.id, n.l, phase, 'POOR', Number.NaN, n.timeMs, perfNowMs, true);
  }

  /** ゲージ推移はフレーム時刻ではなく 500ms の固定格子で記録する。 */
  private sampleGaugeUntil(untilMs: number): void {
    while (this.lastGaugeSampleMs + GAUGE_SAMPLE_STEP_MS <= untilMs) {
      this.lastGaugeSampleMs += GAUGE_SAMPLE_STEP_MS;
      for (const { value, history } of this.shift ? this.runningGauges : [{ value: this.gauge, history: this.gaugeHistory }]) {
        history.push({ timeMs: Math.round(this.lastGaugeSampleMs), gauge: Number(value.toFixed(1)) });
      }
    }
  }

  public getWatermarkMs(): number {
    return this.watermarkMs;
  }

  /** 譜面の先頭ノーツから判定対象になっているか（途中開始なら false）。 */
  public coversAllNotes(): boolean {
    return this.states[0] !== 'skipped';
  }

  private get isFrozen(): boolean {
    return this.freezes && this.gaugeDead;
  }

  public get isGaugeDead(): boolean {
    return this.gaugeDead;
  }

  public allJudged(): boolean {
    return this.coversAllNotes() && this.totalJudgements > 0 && this.judgedCount >= this.totalJudgements;
  }

  public getRecords(): readonly JudgeRecord[] {
    return this.records;
  }

  public getGaugeHistory(): readonly GaugeSample[] {
    return this.gaugeHistory;
  }

  public getSnapshot(): JudgeLiveSnapshot {
    const maxPossibleEx = Math.max(2, this.totalJudgements * 2);
    const currentMaxEx = Math.max(2, this.judgedCount * 2);
    const scoreRate = this.judgedCount > 0 ? this.exScore / currentMaxEx : 0;

    return {
      gaugeType: this.gaugeType,
      gauge: Number(this.gauge.toFixed(1)),
      gaugeDead: this.gaugeDead,
      frozen: this.isFrozen,
      selectedGauge: this.selectedGauge,
      fallback: fallbackOf(this.runningGauges),
      gaugeDeadAtMs: this.gaugeDeadAtMs,
      exScore: this.exScore,
      maxPossibleEx,
      judgedCount: this.judgedCount,
      totalJudgements: this.totalJudgements,
      scoreRate,
      djLevel: this.judgedCount > 0 ? computeDjLevel(scoreRate) : 'F',
      combo: this.combo,
      maxCombo: this.maxCombo,
      counts: { ...this.counts },
      fastCount: this.fastCount,
      slowCount: this.slowCount,
      lastFeedback: this.lastFeedback,
      consumedNoteIds: this.consumedNoteIds,
      holdingNoteIds: this.holdingNoteIds,
      failedCnIds: this.failedCnIds,
      completedCnIds: this.completedCnIds,
      laneHits: this.laneHits,
      fullComboAtPerfMs: this.fullComboAtPerfMs,
    };
  }

  private resetMetricsOnly(originMs: number): void {
    this.gaugeType = this.selectedGauge;
    this.gauge = startOf(this.gaugeType);
    this.gaugeDead = false;
    this.gaugeDeadAtMs = null;
    this.lastGaugeSampleMs = originMs;
    this.gaugeHistory = [{ timeMs: Math.max(0, Math.round(originMs)), gauge: this.gauge }];
    this.runningGauges = GAUGE_LADDER.map((type) => {
      const value = startOf(type);
      return { type, value, deadAtMs: null, history: [{ timeMs: Math.max(0, Math.round(originMs)), gauge: value }] };
    });
    this.shiftGauge();

    this.counts = { PGREAT: 0, GREAT: 0, GOOD: 0, BAD: 0, POOR: 0, emptyPoor: 0 };
    this.fastCount = 0;
    this.slowCount = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.linkedCombo = 0;
    this.longest = 0;
    this.exScore = 0;
    this.judgedCount = 0;
    this.lastFeedback = null;
    this.laneHits = new Array<LaneHit | null>(8).fill(null);
    this.fullComboAtPerfMs = null;
    this.records = [];
  }

  private countTotalJudgements(notes: ChartNote[], startIdx: number): number {
    let total = 0;
    for (let i = startIdx; i < notes.length; i++) {
      total += notes[i].type === 1 ? 2 : 1;
    }
    return total;
  }

  private applyEmptyPoor(
    lane: number,
    chartTimeMs: number,
    perfNowMs: number
  ): JudgeRecord {
    this.counts.emptyPoor++;
    this.counts.POOR++;
    this.updateGauge('POOR', true, chartTimeMs);

    const rec: JudgeRecord = {
      noteId: -1,
      lane,
      phase: 'empty',
      judge: 'POOR',
      deltaMs: Number.NaN,
      targetTimeMs: chartTimeMs,
      isFast: false,
      isSlow: false,
      isEmptyPoor: true,
      missed: false,
    };
    this.records.push(rec);
    this.lastFeedback = {
      judge: 'POOR',
      combo: this.combo,
      deltaMs: Number.NaN,
      isFast: false,
      isSlow: false,
      isEmptyPoor: true,
      shownAtPerfMs: perfNowMs,
    };
    return rec;
  }

  private applyJudge(
    noteId: number,
    lane: number,
    phase: 'tap' | 'cn-head' | 'cn-tail',
    judge: JudgeKind,
    deltaMs: number,
    targetTimeMs: number,
    perfNowMs: number,
    missed: boolean
  ): JudgeRecord {
    this.judgedCount++;
    this.counts[judge]++;

    if (judge === 'PGREAT') {
      this.exScore += 2;
      this.combo++;
    } else if (judge === 'GREAT') {
      this.exScore += 1;
      this.combo++;
    } else if (judge === 'GOOD') {
      this.combo++;
    } else {
      this.combo = 0;
      this.linkedCombo = 0;
    }
    this.longest = Math.max(this.longest, this.combo + this.linkedCombo);
    if (judge === 'PGREAT' || judge === 'GREAT') this.laneHits[lane] = { judge, atPerfMs: perfNowMs };
    if (this.combo > this.maxCombo) {
      this.maxCombo = this.combo;
    }
    // 途中から始めたプレイは、最後までつないでもフルコンボとしない
    if (this.combo === this.totalJudgements && this.coversAllNotes()) {
      this.fullComboAtPerfMs = perfNowMs;
    }

    const hasNumericDelta = Number.isFinite(deltaMs);
    const isFast = judge !== 'PGREAT' && !missed && hasNumericDelta && deltaMs < 0;
    const isSlow = judge !== 'PGREAT' && !missed && hasNumericDelta && deltaMs > 0;
    if (isFast) this.fastCount++;
    if (isSlow) this.slowCount++;

    this.updateGauge(judge, false, targetTimeMs);

    const rec: JudgeRecord = {
      noteId,
      lane,
      phase,
      judge,
      deltaMs: hasNumericDelta ? Number(deltaMs.toFixed(1)) : Number.NaN,
      targetTimeMs,
      isFast,
      isSlow,
      isEmptyPoor: false,
      missed,
    };
    this.records.push(rec);

    this.lastFeedback = {
      judge,
      combo: this.combo + this.linkedCombo,
      deltaMs: rec.deltaMs,
      isFast,
      isSlow,
      isEmptyPoor: false,
      shownAtPerfMs: perfNowMs,
    };
    return rec;
  }

  private updateGauge(judge: JudgeKind, isEmptyPoor: boolean, atTimeMs: number): void {
    for (const g of this.runningGauges) {
      // なくなったゲージは戻らない
      if (g.deadAtMs !== null) continue;
      g.value = this.nextGauge(g.type, g.value, judge, isEmptyPoor);
      if (g.value === 0) g.deadAtMs = Math.max(0, Math.round(atTimeMs));
    }
    if (this.shift) return this.shiftGauge();
    if (this.isFrozen) return;
    this.gauge = this.nextGauge(this.gaugeType, this.gauge, judge, isEmptyPoor);
    if (this.gauge === 0 && !this.gaugeDead) {
      this.gaugeDead = true;
      this.gaugeDeadAtMs = Math.max(0, Math.round(atTimeMs));
      if (this.freezes) this.dropHeld();
    }
  }

  /** 押さえている CN も、離したのと同じ見た目にする。終点は見逃しになる */
  private dropHeld(): void {
    for (const id of this.holdingNoteIds) this.failedCnIds.add(id);
    this.holdingNoteIds.clear();
  }

  private nextGauge(type: GaugeType, now: number, judge: JudgeKind, isEmptyPoor: boolean): number {
    const n = Math.max(100, this.totalJudgements);
    let gauge = now;
    const damage = GROOVE_DAMAGE[type];
    if (damage) {
      const gain = Math.max(0.16, Math.min(1.5, (260 + 0.16 * n) / n));
      if (judge === 'PGREAT' || judge === 'GREAT') gauge += gain;
      else if (judge === 'GOOD') gauge += gain * 0.5;
      else if (judge === 'BAD') gauge -= damage.bad;
      else if (isEmptyPoor) gauge -= damage.emptyPoor;
      else gauge -= damage.miss;
      return Math.max(2, Math.min(100, gauge));
    }

    if (type === 'class') {
      const d = CLASS_GAUGE;
      const change = judge === 'PGREAT' || judge === 'GREAT' ? d.gain : judge === 'GOOD' ? d.good : judge === 'BAD' ? -d.bad : isEmptyPoor ? -d.emptyPoor : -d.miss;
      const next = Math.min(100, gauge + (change < 0 && gauge < d.softBelow ? change * d.soft : change));
      return next < d.deadBelow ? 0 : next;
    }

    const isEx = type === 'ex-hard';
    const lowZoneScale = !isEx && gauge <= 30 ? 0.6 : 1.0;

    if (judge === 'PGREAT' || judge === 'GREAT') gauge += 0.16;
    else if (judge === 'GOOD') gauge += 0.08;
    else if (judge === 'BAD') gauge -= (isEx ? 10.0 : 5.0) * lowZoneScale;
    else if (isEmptyPoor) gauge -= (isEx ? 4.0 : 2.0) * lowZoneScale;
    else gauge -= (isEx ? 18.0 : 9.0) * lowZoneScale;
    return Math.max(0, Math.min(100, gauge));
  }

  /** ゲージの自動の切り替え。全部を同時に進めておき、使うものを選び直す */
  private shiftGauge(): void {
    if (!this.shift) return;
    const values = Object.fromEntries(this.runningGauges.map((g) => [g.type, g.value])) as Record<LadderGauge, number>;
    const type = pickGauge(this.shift, this.selectedGauge, values, this.gaugeFloor);
    const g = this.runningGauges.find((x) => x.type === type)!;
    this.gaugeType = type;
    this.gauge = g.value;
    this.gaugeDead = g.deadAtMs !== null;
    this.gaugeDeadAtMs = g.deadAtMs;
    this.gaugeHistory = g.history;
  }
}
