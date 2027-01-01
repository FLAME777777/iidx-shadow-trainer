import { hash64Hex } from './chartHash';
import { JUDGE_TIMINGS, JudgeEngine } from './judge';
import type { JudgeWindows } from './judge';
import { JUDGE_VERSION } from './limits';
import type { RunBundle, RunControl, RunDigest, RunRecord } from './runTypes';

export function buildDigest(judge: JudgeEngine): RunDigest {
  const s = judge.getSnapshot();
  return {
    judgedCount: s.judgedCount,
    totalJudgements: s.totalJudgements,
    exScore: s.exScore,
    maxCombo: s.maxCombo,
    gauge: s.gauge,
    gaugeDeadAtMs: s.gaugeDeadAtMs,
    fastCount: s.fastCount,
    slowCount: s.slowCount,
    counts: s.counts,
    recordsHash: hash64Hex(
      judge
        .getRecords()
        .map((r) => `${r.noteId},${r.lane},${r.phase},${r.judge},${r.deltaMs},${r.targetTimeMs}`)
        .join(';')
    ),
  };
}

/** 記録したときの判定幅。設定が選べるようになる前は normal だけだった */
export const windowsOf = (record: RunRecord): JudgeWindows =>
  record.judgeTiming?.windows ?? JUDGE_TIMINGS.normal;

/** 離れた空打ちも空POORになっていた版 */
const EMPTY_POOR_ANYWHERE_VERSIONS: ReadonlySet<string> = new Set(['1.0.0', '1.1.0']);

/**
 * 保存した記録を、譜面の時刻に合わせて少しずつ再演する。空打ちの扱いと判定幅は、記録したときに合わせる。
 * 判定は打鍵の時刻だけで決まるので、どんな刻みや速さで進めても、最後の成績は記録と同じになる。
 */
export class ReplayPlayer {
  public readonly bundle: RunBundle;
  /** 今押している鍵盤 */
  public activeLanes: boolean[] = new Array<boolean>(8).fill(false);
  private engine!: JudgeEngine;
  private nextInput = 0;
  private nextControl = 0;

  public constructor(bundle: RunBundle) {
    this.bundle = bundle;
    this.rewind();
  }

  public get judge(): JudgeEngine {
    return this.engine;
  }

  private rewind(): void {
    const { record, chart } = this.bundle;
    this.engine = new JudgeEngine({
      emptyPoorAnywhere: EMPTY_POOR_ANYWHERE_VERSIONS.has(record.versions.judge),
    });
    this.engine.reset(
      chart.notes.slice(0, record.initialNoteCount),
      record.initialGaugeType,
      windowsOf(record),
      record.gaugeShift ?? null,
      record.gaugeFloor ?? 'normal'
    );
    if (record.course) this.engine.carry(record.course.gauge, record.course.combo);
    if (record.start.kind !== 'start') this.engine.resetFromTime(record.start.chartMs);
    this.nextInput = 0;
    this.nextControl = 0;
    this.activeLanes = new Array<boolean>(8).fill(false);
  }

  private settle(ms: number | null, perfMs: number): void {
    if (ms !== null && Number.isFinite(ms)) this.engine.update(ms, perfMs);
  }

  private applyControls(perfMs: number): void {
    const { record, chart } = this.bundle;
    while (this.nextControl < record.controls.length && record.controls[this.nextControl].atInput <= this.nextInput) {
      const c: RunControl = record.controls[this.nextControl++];
      if (c.type === 'gauge') {
        this.settle(c.watermarkMs, perfMs);
        this.engine.setGaugeType(c.gaugeType);
      } else if (c.type === 'extend') {
        this.settle(c.watermarkMs, perfMs);
        this.engine.updateNotes(chart.notes.slice(0, c.noteCount));
      }
    }
  }

  /** chartMs（判定に使う時刻）までの打鍵を流す。perfMs は、判定の表示が始まる時刻になる */
  public advance(chartMs: number, perfMs: number, onPress?: (lane: number, chartMs: number) => void): void {
    const { inputs, record } = this.bundle;
    for (;;) {
      this.applyControls(perfMs);
      if (this.nextInput >= inputs.count || inputs.chartMs[this.nextInput] > chartMs) break;
      const i = this.nextInput++;
      this.settle(inputs.watermarkMs[i], perfMs);
      this.activeLanes[inputs.lane[i]] = inputs.kind[i] === 0;
      if (inputs.kind[i] === 0) onPress?.(inputs.lane[i], inputs.chartMs[i]);
      if (inputs.judged[i]) {
        this.engine.handleInput(inputs.lane[i], inputs.kind[i] === 0 ? 'press' : 'release', inputs.chartMs[i], perfMs);
      }
    }
    // 見逃しは、記録したときに確定していた所までしか進めない
    const next = this.nextInput < inputs.count ? inputs.watermarkMs[this.nextInput] : record.finalWatermarkMs;
    if (next !== null && Number.isFinite(next)) this.settle(Math.min(chartMs, next), perfMs);
  }

  /** 残りを最後まで流す */
  public finish(perfMs = 0): void {
    this.advance(Number.POSITIVE_INFINITY, perfMs);
  }

  /** 好きな所へ移る。戻るときは、最初から流し直す */
  public seek(chartMs: number): void {
    this.rewind();
    this.advance(chartMs, 0);
  }
}

/** 画面も音も使わずに、判定を最初からやり直す */
export function replayRun(bundle: RunBundle): JudgeEngine {
  const player = new ReplayPlayer(bundle);
  player.finish();
  return player.judge;
}

export interface ReplayCheck {
  matches: boolean;
  /** 記録時と判定処理の版が違う場合、不一致でも記録の破損とは限らない */
  sameJudgeVersion: boolean;
  digest: RunDigest;
}

export function verifyReplay(bundle: RunBundle): ReplayCheck {
  const digest = buildDigest(replayRun(bundle));
  return {
    matches: JSON.stringify(digest) === JSON.stringify(bundle.record.digest),
    sameJudgeVersion: bundle.record.versions.judge === JUDGE_VERSION,
    digest,
  };
}
