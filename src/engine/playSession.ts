import { computeChartHash } from './chartHash';
import { courseWindows } from './course';
import type { CourseLink } from './course';
import type { JudgeWindows } from './judge';
import { isBmsCn } from './cnBms';
import { keepsShift } from './gaugeShift';
import { stageOf } from './versus/clearRates';
import { InputLog } from './inputLog';
import { JUDGE_TIMINGS, JudgeEngine } from './judge';
import { GENERATOR_VERSION, JUDGE_VERSION, PLACEMENT_VERSION } from './limits';
import { buildDigest } from './replay';
import { computeResultSummary } from './resultStats';
import { RUN_SCHEMA_VERSION } from './runTypes';
import type {
  InputSample,
  RunBundle,
  RunControl,
  RunOutcome,
  RunRecord,
  RunStartKind,
} from './runTypes';
import type {
  ChartData,
  GaugeShift,
  GaugeType,
  JudgeTiming,
  PlacementOption,
  PlayHistoryEntry,
  PlaySettings,
} from './types';

/**
 * 描画フレームからの見逃し処理をこの分（実時間）だけ遅らせる。
 * 打鍵イベントは発生より少し遅れて届くため、先に見逃しを確定させると結果が環境に左右される。
 */
export const FRAME_SETTLE_MS = 25;
const MIN_JUDGED_TO_SAVE = 4;

/** 開始時点の環境。セッションが必要になった瞬間に呼び出し側から取得する。 */
export interface SessionEnvironment {
  settings: PlaySettings;
  rate: number;
  gamepadId: string | null;
  estimatedHz: number;
  appVersion: string;
}

type ControlInput = RunControl extends infer C
  ? C extends RunControl
    ? Omit<C, 'atInput' | 'watermarkMs'>
    : never
  : never;

interface ActiveRun {
  id: string;
  startedAt: string | null;
  env: SessionEnvironment | null;
  startKind: RunStartKind;
  startMs: number;
  initialNoteCount: number;
  initialGaugeType: GaugeType;
  judgeTiming: JudgeTiming;
  windows: JudgeWindows;
  course: CourseLink | null;
  gaugeShift: GaugeShift;
  rate: number;
  controls: RunControl[];
}

/**
 * プレイ1回の進行（判定・入力ログ・操作ログ・開始と終了）を受け持つ。React にも描画にも依存しない。
 */
export class PlaySession {
  public readonly judge = new JudgeEngine();
  /** 打鍵のたびに呼ぶ。アリーナで、相手に見せるために使う */
  private onInput: ((sample: InputSample) => void) | null = null;
  private readonly log = new InputLog();
  private readonly getEnv: () => SessionEnvironment;
  private readonly onRun: (bundle: RunBundle) => void;
  private chart: ChartData | null = null;
  private placement: PlacementOption = 'regular';
  private placementSeed = 0;
  private gaugeType: GaugeType = 'normal';
  private judgeTiming: JudgeTiming = 'normal';
  private gaugeShift: GaugeShift = 'continue';
  private run: ActiveRun | null = null;
  private course: CourseLink | null = null;
  private hashCache: { chart: ChartData; noteCount: number; hash: string } | null = null;

  /** 入力を1つ受けるたびに呼ぶ相手を決める */
  public listenInput(listener: (sample: InputSample) => void): void {
    this.onInput = listener;
  }

  constructor(getEnv: () => SessionEnvironment, onRun: (bundle: RunBundle) => void) {
    this.getEnv = getEnv;
    this.onRun = onRun;
  }

  /** 今のプレイの始め方。始めていなければ null */
  public get startKind(): RunStartKind | null {
    return this.run?.startKind ?? null;
  }

  /** 先頭から始めて、全部のノーツを判定し終えたか。無限モードは、続きが足されるので終わらない */
  public get isOver(): boolean {
    return this.run?.startKind === 'start' && !this.chart?.config.infinite && this.judge.allJudged();
  }

  public get pressCount(): number {
    return this.log.pressCount;
  }

  public loadChart(
    chart: ChartData,
    placement: PlacementOption,
    placementSeed: number,
    gaugeType: GaugeType
  ): void {
    this.close('interrupted');
    this.chart = chart;
    this.placement = placement;
    this.placementSeed = placementSeed;
    this.gaugeType = gaugeType;
    this.restart('start', 0);
  }

  /** 段位の曲として始める。次の loadChart か restart から効く。ゲージ・判定幅は段位のものになる */
  public setCourse(link: CourseLink | null): void {
    this.course = link;
  }

  /** 判定と記録を新しく始める。進行中の記録があれば中断として確定する。 */
  public restart(startKind: RunStartKind, startMs: number): void {
    this.close('interrupted');
    if (!this.chart) return;
    const { course } = this;
    const windows = course ? courseWindows(JUDGE_TIMINGS[this.judgeTiming], course.constraints) : JUDGE_TIMINGS[this.judgeTiming];
    const gaugeShift: GaugeShift = course ? 'end' : this.gaugeShift;
    const gaugeType: GaugeType = course ? 'class' : this.gaugeType;
    this.judge.reset(this.chart.notes, gaugeType, windows, keepsShift(gaugeShift) ? gaugeShift : null);
    if (course) this.judge.carry(course.gauge, course.combo);
    if (startKind !== 'start') this.judge.resetFromTime(startMs);
    this.log.clear();
    this.run = {
      id: createRunId(),
      startedAt: null,
      env: null,
      startKind,
      startMs,
      initialNoteCount: this.chart.notes.length,
      initialGaugeType: gaugeType,
      judgeTiming: this.judgeTiming,
      windows,
      course,
      gaugeShift,
      rate: 1,
      controls: [],
    };
  }

  /** 再生開始・再開。最初の呼び出しで開始時の環境を固定する。 */
  public resume(chartMs: number): void {
    if (!this.run) return;
    if (this.run.env === null) {
      const env = this.getEnv();
      this.run.env = structuredClone(env);
      this.run.startedAt = new Date().toISOString();
      this.run.rate = env.rate;
      return;
    }
    this.control({ type: 'resume', chartMs });
  }

  /** 一時停止。タブを閉じられても残るよう、ここまでを中断として保存しておく。 */
  public pause(chartMs: number): void {
    if (!this.run?.env) return;
    this.control({ type: 'pause', chartMs });
    this.save('interrupted');
  }

  /** 途中で終わらせる。中断の記録として確定し、続きからは始められない。判定の結果は、次に始めるまで残す */
  public stop(chartMs: number): void {
    this.control({ type: 'pause', chartMs });
    this.close('interrupted');
  }

  public setRate(rate: number, chartMs: number): void {
    if (!this.run?.env || this.run.rate === rate) return;
    this.run.rate = rate;
    this.control({ type: 'rate', rate, chartMs });
  }

  public setGaugeType(gaugeType: GaugeType, chartMs: number): void {
    if (this.gaugeType === gaugeType) return;
    this.gaugeType = gaugeType;
    if (this.course) return;
    if (this.run && this.run.env === null) this.run.initialGaugeType = gaugeType;
    else this.control({ type: 'gauge', gaugeType, chartMs });
    this.judge.setGaugeType(gaugeType);
  }

  /**
   * 判定幅を変える。1つの記録に2つの判定幅を混ぜないため、始めたプレイには効かず、次に始めるときから使う。
   */
  public setJudgeTiming(judgeTiming: JudgeTiming): void {
    if (this.judgeTiming === judgeTiming) return;
    this.judgeTiming = judgeTiming;
    if (this.run && this.run.env === null) this.restart(this.run.startKind, this.run.startMs);
  }

  /** ゲージが0になったときの扱いを変える。判定幅と同じく、次に始めるときから使う */
  public setGaugeShift(gaugeShift: GaugeShift): void {
    if (this.gaugeShift === gaugeShift) return;
    this.gaugeShift = gaugeShift;
    if (this.run && this.run.env === null) this.restart(this.run.startKind, this.run.startMs);
  }

  /** ゲージが0になり、その場で終わる設定か */
  public get isFailed(): boolean {
    return this.run?.gaugeShift === 'end' && this.judge.isGaugeDead;
  }

  /** 無限モードの追記。chart.notes は同じ配列へ追記済みであること。 */
  public extendChart(chartMs: number): void {
    if (!this.chart) return;
    this.control({ type: 'extend', noteCount: this.chart.notes.length, chartMs });
    this.judge.updateNotes(this.chart.notes);
  }

  public input(sample: InputSample, judged: boolean): void {
    this.log.push(sample, judged, this.judge.getWatermarkMs());
    this.onInput?.(sample);
    if (judged) {
      this.judge.handleInput(sample.lane, sample.kind, sample.chartMs, sample.perfMs);
    }
  }

  /** chartMs には打鍵と同じ判定オフセットを適用した時刻を渡す。 */
  public frame(chartMs: number, perfMs: number): void {
    this.judge.update(chartMs - FRAME_SETTLE_MS * (this.run?.rate ?? 1), perfMs);
  }

  /** 譜面の終わり（またはループ終点）へ到達した。 */
  public finish(kind: 'end' | 'loop', endChartMs: number, perfMs: number): RunOutcome {
    this.judge.update(endChartMs, perfMs);
    const outcome: RunOutcome =
      kind === 'loop' ? 'loop' : this.judge.coversAllNotes() ? 'full' : 'partial';
    this.close(outcome);
    return outcome;
  }

  private control(c: ControlInput): void {
    if (!this.run?.env) return;
    const w = this.judge.getWatermarkMs();
    this.run.controls.push({
      ...c,
      atInput: this.log.count,
      watermarkMs: Number.isFinite(w) ? w : null,
    } as RunControl);
  }

  private close(outcome: RunOutcome): void {
    this.save(outcome);
    this.run = null;
  }

  private save(outcome: RunOutcome): void {
    const { run, chart } = this;
    if (!run?.env || !run.startedAt || !chart) return;
    // 1打も叩いていない再生（譜面の鑑賞）は成績ではないので残さない
    if (this.log.pressCount === 0) return;
    if (this.judge.getSnapshot().judgedCount < MIN_JUDGED_TO_SAVE) return;

    const w = this.judge.getWatermarkMs();
    const chartHash = this.hashOf(chart);
    const record: RunRecord = {
      kind: 'run',
      schemaVersion: RUN_SCHEMA_VERSION,
      id: run.id,
      startedAt: run.startedAt,
      endedAt: new Date().toISOString(),
      versions: {
        app: run.env.appVersion,
        generator: GENERATOR_VERSION,
        placement: PLACEMENT_VERSION,
        judge: JUDGE_VERSION,
      },
      chartHash,
      config: structuredClone(chart.config),
      ...(chart.source ? { source: chart.source } : {}),
      placement: this.placement,
      placementSeed: this.placementSeed,
      start: { kind: run.startKind, chartMs: run.startMs },
      outcome,
      initialGaugeType: run.initialGaugeType,
      ...(keepsShift(run.gaugeShift) ? { gaugeShift: run.gaugeShift } : {}),
      ...(run.gaugeShift === 'under' || run.gaugeShift === 'best' ? { gaugeFloor: 'assist-easy' as const } : {}),
      judgeTiming: { id: run.judgeTiming, windows: structuredClone(run.windows) },
      ...(run.course ? { course: structuredClone(run.course) } : {}),
      initialRate: run.env.rate,
      initialNoteCount: run.initialNoteCount,
      finalWatermarkMs: Number.isFinite(w) ? w : null,
      controls: [...run.controls],
      settings: run.env.settings,
      gamepadId: run.env.gamepadId,
      estimatedHz: run.env.estimatedHz,
      digest: buildDigest(this.judge),
      stage: stageOf(this.judge.getSnapshot(), outcome === 'full'),
      entry: this.buildEntry(run, chart, outcome),
    };
    this.onRun({
      record,
      chart: {
        hash: chartHash,
        leadInBeats: chart.leadInBeats,
        bpmTimeline: chart.bpmTimeline.map((s) => ({ ...s })),
        notes: chart.notes.slice(),
        ...(chart.barLines ? { barLines: chart.barLines } : {}),
      },
      inputs: this.log.toColumns(),
    });
  }

  private buildEntry(run: ActiveRun, chart: ChartData, outcome: RunOutcome): PlayHistoryEntry {
    const snap = this.judge.getSnapshot();
    const summary = computeResultSummary(
      chart.notes,
      this.judge.getRecords(),
      snap,
      outcome === 'full'
    );
    const misses = snap.counts.BAD + Math.max(0, snap.counts.POOR - snap.counts.emptyPoor);
    const startRate = run.env?.rate ?? 1;
    return {
      id: run.id,
      playedAt: run.startedAt ?? new Date().toISOString(),
      mode: chart.config.mode,
      level: chart.config.level,
      bpm: chart.config.bpm,
      playbackRate: startRate,
      ...(run.rate !== startRate ? { finalPlaybackRate: run.rate } : {}),
      placement: this.placement,
      seed: chart.config.seed,
      scoreRate: Number(snap.scoreRate.toFixed(4)),
      exScore: snap.exScore,
      maxPossibleEx: snap.maxPossibleEx,
      djLevel: snap.djLevel,
      clearLamp: summary.clearLamp,
      gaugeType: snap.gaugeType,
      missRate: Number((misses / Math.max(1, snap.judgedCount)).toFixed(4)),
      meanMs: summary.meanMs,
      sdMs: summary.sdMs,
      weakestLane: summary.weakestLane,
      judgeTiming: run.judgeTiming,
      ...(isBmsCn(chart.config) ? { cnRange: 'bms' as const } : {}),
    };
  }

  private hashOf(chart: ChartData): string {
    const c = this.hashCache;
    if (c && c.chart === chart && c.noteCount === chart.notes.length) return c.hash;
    const hash = computeChartHash(chart);
    this.hashCache = { chart, noteCount: chart.notes.length, hash };
    return hash;
  }
}

function createRunId(): string {
  // randomUUID は https / localhost 以外では使えない
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}
