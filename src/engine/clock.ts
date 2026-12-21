import { INPUT_LOG_MAX_EVENTS, LOW_REFRESH_WARN_HZ } from './limits';
import type { InputEdgeKind, InputEventRecord, InputSource } from './types';

export interface AudioTimestampLike {
  contextTime?: number;
  performanceTime?: number;
}

export interface AudioContextLike {
  readonly currentTime: number;
  readonly baseLatency?: number;
  readonly outputLatency?: number;
  getOutputTimestamp?: () => AudioTimestampLike;
}

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * KeyboardEvent.timeStamp と performance.now() の時間原点が一致するか確認し、
 * 一致していれば高精度な eventTimeStamp を採用、乖離（旧ブラウザの Unix Epoch 等）があれば fallback を返す。
 */
export function normalizeEventTimestamp(
  eventTimeStamp: number,
  fallbackPerfNow: number
): number {
  if (
    typeof eventTimeStamp === 'number' &&
    Number.isFinite(eventTimeStamp) &&
    eventTimeStamp > 0 &&
    Math.abs(eventTimeStamp - fallbackPerfNow) < 10_000
  ) {
    return eventTimeStamp;
  }
  return fallbackPerfNow;
}

/**
 * AudioContext.getOutputTimestamp() の移動中央値を用いて、
 * performance.now() から「今まさにスピーカーから聞こえている AudioContext 時刻」へ写像する。
 * 非対応ブラウザ・未初期化時は outputLatency / baseLatency へ安全フォールバックする。
 */
export class ClockMap {
  private ctx: AudioContextLike;
  private offsetSamplesSec: number[] = [];
  private latencySamplesMs: number[] = [];
  private readonly maxSamples: number;
  private mode: 'outputTimestamp' | 'latencyFallback' | 'uninitialized' = 'uninitialized';

  constructor(ctx: AudioContextLike, maxSamples = 9) {
    this.ctx = ctx;
    this.maxSamples = Math.max(3, maxSamples);
  }

  public sample(nowPerfMs = performance.now()): boolean {
    if (typeof this.ctx.getOutputTimestamp === 'function') {
      try {
        const ts = this.ctx.getOutputTimestamp();
        const ct = ts?.contextTime;
        const pt = ts?.performanceTime;
        if (
          typeof ct === 'number' &&
          typeof pt === 'number' &&
          Number.isFinite(ct) &&
          Number.isFinite(pt) &&
          ct > 0 &&
          pt > 0 &&
          Math.abs(pt - nowPerfMs) < 2000
        ) {
          const offsetSec = ct - pt / 1000;
          this.pushSample(this.offsetSamplesSec, offsetSec);

          const rawLatencyMs = Math.max(0, (this.ctx.currentTime - ct) * 1000);
          if (rawLatencyMs < 1000) {
            this.pushSample(this.latencySamplesMs, rawLatencyMs);
          }
          this.mode = 'outputTimestamp';
          return true;
        }
      } catch {
        // 非対応や例外時はフォールバックへ
      }
    }

    const fallbackLatencySec = this.getFallbackLatencySec();
    const audibleCtxSec = Math.max(0, this.ctx.currentTime - fallbackLatencySec);
    const offsetSec = audibleCtxSec - nowPerfMs / 1000;
    if (this.ctx.currentTime > 0) {
      this.pushSample(this.offsetSamplesSec, offsetSec);
      this.pushSample(this.latencySamplesMs, fallbackLatencySec * 1000);
      this.mode = 'latencyFallback';
      return true;
    }

    return false;
  }

  public reset(): void {
    this.offsetSamplesSec = [];
    this.latencySamplesMs = [];
    this.mode = 'uninitialized';
  }

  public isReady(): boolean {
    return this.offsetSamplesSec.length > 0;
  }

  public getMode(): 'outputTimestamp' | 'latencyFallback' | 'uninitialized' {
    return this.mode;
  }

  public getEstimatedOutputLatencyMs(): number {
    if (this.latencySamplesMs.length > 0) {
      return Number(medianOf(this.latencySamplesMs).toFixed(1));
    }
    return Number((this.getFallbackLatencySec() * 1000).toFixed(1));
  }

  public perfToAudibleCtxSec(perfMs: number): number {
    if (this.offsetSamplesSec.length === 0) {
      return Math.max(0, this.ctx.currentTime - this.getFallbackLatencySec());
    }
    const medianOffset = medianOf(this.offsetSamplesSec);
    return medianOffset + perfMs / 1000;
  }

  public perfToChartMs(
    perfMs: number,
    chartMsAtCtxSec: (ctxSec: number) => number
  ): number {
    return chartMsAtCtxSec(this.perfToAudibleCtxSec(perfMs));
  }

  private getFallbackLatencySec(): number {
    const out = typeof this.ctx.outputLatency === 'number' && Number.isFinite(this.ctx.outputLatency)
      ? Math.max(0, this.ctx.outputLatency)
      : 0;
    const base = typeof this.ctx.baseLatency === 'number' && Number.isFinite(this.ctx.baseLatency)
      ? Math.max(0, this.ctx.baseLatency)
      : 0;
    return out > 0 ? out : base;
  }

  private pushSample(buf: number[], value: number): void {
    buf.push(value);
    if (buf.length > this.maxSamples) {
      buf.shift();
    }
  }
}

/**
 * rAF フレーム間隔の移動中央値から実測リフレッシュレート(Hz)と
 * パッドポーリングの量子化誤差リスク（60Hz帯）を監視する。
 */
export class FrameRateMonitor {
  private prevMs: number | null = null;
  private deltasMs: number[] = [];
  private readonly maxSamples: number;

  constructor(maxSamples = 30) {
    this.maxSamples = Math.max(5, maxSamples);
  }

  public tick(nowMs: number): number {
    let deltaMs = 16.67;
    if (this.prevMs !== null) {
      const diff = nowMs - this.prevMs;
      if (diff >= 1.5 && diff <= 120) {
        deltaMs = diff;
        this.deltasMs.push(diff);
        if (this.deltasMs.length > this.maxSamples) {
          this.deltasMs.shift();
        }
      }
    }
    this.prevMs = nowMs;
    return deltaMs;
  }

  public reset(): void {
    this.prevMs = null;
    this.deltasMs = [];
  }

  public getStats(): {
    medianFrameMs: number;
    estimatedHz: number;
    isLowRefreshWarning: boolean;
  } {
    if (this.deltasMs.length === 0) {
      return { medianFrameMs: 16.67, estimatedHz: 60, isLowRefreshWarning: true };
    }
    const medianFrameMs = medianOf(this.deltasMs);
    const estimatedHz = Math.max(1, Math.round(1000 / medianFrameMs));
    return {
      medianFrameMs: Number(medianFrameMs.toFixed(2)),
      estimatedHz,
      isLowRefreshWarning: estimatedHz < LOW_REFRESH_WARN_HZ,
    };
  }
}

/**
 * Phase 2 判定・同期度分析向けの打鍵イベント記録バッファ（useRef 管理前提）。
 */
export class InputRecorder {
  private events: InputEventRecord[] = [];
  private pressCount = 0;

  public record(
    lane: number,
    kind: InputEdgeKind,
    source: InputSource,
    perfTimeMs: number,
    rawChartTimeMs: number,
    judgeOffsetMs: number,
    quantizationMs: number
  ): InputEventRecord {
    const rec: InputEventRecord = {
      lane,
      kind,
      source,
      perfTimeMs,
      chartTimeMs: rawChartTimeMs - judgeOffsetMs,
      quantizationMs: Number(Math.max(0, quantizationMs).toFixed(2)),
    };
    if (this.events.length >= INPUT_LOG_MAX_EVENTS) {
      this.events.shift();
    }
    this.events.push(rec);
    if (kind === 'press') {
      this.pressCount++;
    }
    return rec;
  }

  public clear(): void {
    this.events = [];
    this.pressCount = 0;
  }

  public getEvents(): readonly InputEventRecord[] {
    return this.events;
  }

  public getPressCount(): number {
    return this.pressCount;
  }
}

export interface CalibrationStats {
  sampleCount: number;
  usedCount: number;
  medianMs: number;
  meanMs: number;
  sdMs: number;
  recommendedJudgeOffsetMs: number;
}

/**
 * 校正ウィザードで計測した「タップ時刻 − 最寄り拍時刻 (ms)」配列から
 * 上下外れ値を除外した中央値・平均・標準偏差・推奨オフセットを算出する。
 */
export function computeCalibrationStats(deltasMs: number[]): CalibrationStats | null {
  const valid = deltasMs.filter((d) => Number.isFinite(d) && Math.abs(d) <= 220);
  if (valid.length < 4) return null;

  const sorted = [...valid].sort((a, b) => a - b);
  // 8件以上あれば上下2件ずつ、それ未満は上下1件ずつトリムして誤タップを排除
  const trim = sorted.length >= 8 ? 2 : 1;
  const trimmed = sorted.slice(trim, sorted.length - trim);
  if (trimmed.length === 0) return null;

  const medianMs = medianOf(trimmed);
  const meanMs = trimmed.reduce((s, v) => s + v, 0) / trimmed.length;
  const variance =
    trimmed.reduce((s, v) => s + Math.pow(v - meanMs, 2), 0) / trimmed.length;
  const sdMs = Math.sqrt(variance);

  return {
    sampleCount: valid.length,
    usedCount: trimmed.length,
    medianMs: Number(medianMs.toFixed(1)),
    meanMs: Number(meanMs.toFixed(1)),
    sdMs: Number(sdMs.toFixed(1)),
    recommendedJudgeOffsetMs: Math.round(medianMs),
  };
}