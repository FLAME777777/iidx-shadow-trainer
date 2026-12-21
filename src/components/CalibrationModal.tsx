import { useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { HandclapEngine } from '../engine/audio';
import {
  ClockMap,
  computeCalibrationStats,
  normalizeEventTimestamp,
} from '../engine/clock';
import type { InputSource, TimingDiagnosticsSnapshot } from '../engine/types';

export type CalibrationTapHandler = (
  source: InputSource,
  perfTimeMs: number,
  quantizationMs: number
) => void;

interface CalibrationModalProps {
  audioEngine: HandclapEngine;
  currentJudgeOffsetMs: number;
  diagnostics: TimingDiagnosticsSnapshot;
  tapHandlerRef: MutableRefObject<CalibrationTapHandler | null>;
  onApplyOffset: (nextOffsetMs: number) => void;
  onClose: () => void;
}

const CALIBRATION_BPM = 120;
const BEAT_INTERVAL_SEC = 60 / CALIBRATION_BPM; // 0.500s (500ms)
const WARMUP_BEATS = 4;
const TARGET_TAPS = 12;

export function CalibrationModal({
  audioEngine,
  currentJudgeOffsetMs,
  diagnostics,
  tapHandlerRef,
  onApplyOffset,
  onClose,
}: CalibrationModalProps) {
  const [running, setRunning] = useState(false);
  const [beatNumber, setBeatNumber] = useState(0);
  const [pulseActive, setPulseActive] = useState(false);
  const [tapsMs, setTapsMs] = useState<number[]>([]);
  const [lastSource, setLastSource] = useState<InputSource | null>(null);
  const [clockLatencyMs, setClockLatencyMs] = useState(diagnostics.outputLatencyMs);

  const runningRef = useRef(false);
  const startCtxSecRef = useRef(0);
  const nextBeatIdxRef = useRef(0);
  const timerIdRef = useRef<number | null>(null);
  const nodesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const localClockRef = useRef<ClockMap | null>(null);
  const recordedBeatsRef = useRef<Set<number>>(new Set());

  const stopSession = () => {
    runningRef.current = false;
    setRunning(false);
    setPulseActive(false);
    if (timerIdRef.current !== null) {
      window.clearInterval(timerIdRef.current);
      timerIdRef.current = null;
    }
    for (const node of nodesRef.current) {
      try {
        node.stop();
      } catch {
        // 終了済み
      }
    }
    nodesRef.current.clear();
  };

  const startSession = () => {
    stopSession();
    const ctx = audioEngine.ensureAudioContext();
    const clock = new ClockMap(ctx, 7);
    clock.sample(performance.now());
    localClockRef.current = clock;
    setClockLatencyMs(clock.getEstimatedOutputLatencyMs());

    startCtxSecRef.current = ctx.currentTime + 0.35;
    nextBeatIdxRef.current = 0;
    recordedBeatsRef.current.clear();
    setTapsMs([]);
    setBeatNumber(0);
    setLastSource(null);
    runningRef.current = true;
    setRunning(true);

    const schedule = () => {
      if (!runningRef.current) return;
      const nowPerf = performance.now();
      clock.sample(nowPerf);
      setClockLatencyMs(clock.getEstimatedOutputLatencyMs());

      const horizonSec = ctx.currentTime + 0.14;
      while (true) {
        const idx = nextBeatIdxRef.current;
        const targetSec = startCtxSecRef.current + idx * BEAT_INTERVAL_SEC;
        if (targetSec > horizonSec) break;
        nextBeatIdxRef.current++;

        const accent = idx % 4 === 0;
        const node = audioEngine.scheduleCalibrationClick(targetSec, accent);
        if (node) {
          nodesRef.current.add(node);
          node.onended = () => nodesRef.current.delete(node);
        }
      }

      const audibleSec = clock.perfToAudibleCtxSec(nowPerf);
      const elapsedBeats = (audibleSec - startCtxSecRef.current) / BEAT_INTERVAL_SEC;
      if (elapsedBeats >= 0) {
        const curBeat = Math.floor(elapsedBeats) + 1;
        setBeatNumber(curBeat);
        const phase = elapsedBeats - Math.floor(elapsedBeats);
        setPulseActive(phase < 0.22);
      }
    };

    schedule();
    timerIdRef.current = window.setInterval(schedule, 25);
  };

  // タップ処理（キーボード・PHOENIXWAN 共通）
  const handleTap: CalibrationTapHandler = (source, perfTimeMs) => {
    if (!runningRef.current || !localClockRef.current) return;
    const audibleSec = localClockRef.current.perfToAudibleCtxSec(perfTimeMs);
    const beatFloat = (audibleSec - startCtxSecRef.current) / BEAT_INTERVAL_SEC;
    const nearestIdx = Math.round(beatFloat);

    // 最初の4拍はリズム把握のウォームアップ区間として除外
    if (nearestIdx < WARMUP_BEATS) return;
    // 同じ拍に対する二重カウントを防止
    if (recordedBeatsRef.current.has(nearestIdx)) return;

    const deltaMs = (audibleSec - (startCtxSecRef.current + nearestIdx * BEAT_INTERVAL_SEC)) * 1000;
    if (Math.abs(deltaMs) > 220) return;

    recordedBeatsRef.current.add(nearestIdx);
    setLastSource(source);
    setTapsMs((prev) => {
      const next = [...prev, Number(deltaMs.toFixed(1))];
      if (next.length >= TARGET_TAPS) {
        window.setTimeout(() => stopSession(), 120);
      }
      return next;
    });
  };

  useEffect(() => {
    tapHandlerRef.current = handleTap;
    return () => {
      tapHandlerRef.current = null;
      stopSession();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.code === 'Escape') {
        stopSession();
        onClose();
        return;
      }
      if (!runningRef.current) return;
      if (
        e.code === 'Space' ||
        e.code === 'Enter' ||
        e.code === 'ShiftLeft' ||
        e.code === 'ShiftRight' ||
        e.code === 'KeyZ' ||
        e.code === 'KeyS' ||
        e.code === 'KeyX' ||
        e.code === 'KeyD' ||
        e.code === 'KeyC' ||
        e.code === 'KeyF' ||
        e.code === 'KeyV'
      ) {
        e.preventDefault();
        const perfMs = normalizeEventTimestamp(e.timeStamp, performance.now());
        handleTap('keyboard', perfMs, 0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const stats = computeCalibrationStats(tapsMs);
  const inWarmup = running && beatNumber <= WARMUP_BEATS;

  return (
    <div
      className="modal-backdrop"
      onClick={() => {
        stopSession();
        onClose();
      }}
    >
      <div className="modal-card" style={{ width: 'min(680px, 100%)' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 className="panel-title">オフセット校正ウィザード（BPM 120 同期計測）</h2>
            <div className="panel-sub" style={{ marginTop: 4 }}>
              4拍カウント後に、聴こえるクリック音に合わせて任意の鍵盤または Space キーを {TARGET_TAPS} 回タップしてください。
            </div>
          </div>
          <button
            className="btn btn-sm"
            onClick={() => {
              stopSession();
              onClose();
            }}
          >
            閉じる
          </button>
        </div>

        {/* 環境診断サマリー */}
        <div className="monitor-box">
          <div>
            <span className="panel-sub">現在の設定：</span>
            <span className="mono-accent">判定オフセット {currentJudgeOffsetMs >= 0 ? `+${currentJudgeOffsetMs}` : currentJudgeOffsetMs} ms</span>
            <span className="panel-sub" style={{ marginLeft: 12 }}>推定出力遅延：</span>
            <span className="mono-accent">{clockLatencyMs.toFixed(1)} ms</span>
          </div>
          <div>
            <span className="panel-sub">モニター更新：</span>
            <span className="mono-accent">
              約 {diagnostics.estimatedHz} Hz（{diagnostics.medianFrameMs.toFixed(1)} ms/frame）
            </span>
            {diagnostics.isLowRefreshWarning && (
              <span className="status-wait" style={{ marginLeft: 8 }}>
                ※ 60Hz帯ではパッド入力が約16.7ms単位に量子化されます
              </span>
            )}
          </div>
        </div>

        {/* ビート視覚インジケータ */}
        <div className="calib-stage">
          <div className={`calib-pulse ${pulseActive ? 'lit' : ''}`}>
            {!running
              ? tapsMs.length >= TARGET_TAPS
                ? '計測完了'
                : '待機中'
              : inWarmup
                ? `準備 ${Math.min(WARMUP_BEATS, Math.max(1, beatNumber))} / ${WARMUP_BEATS}`
                : `${tapsMs.length} / ${TARGET_TAPS}`}
          </div>
          <div className="inline-row" style={{ justifyContent: 'center', marginTop: 12 }}>
            {!running ? (
              <button className="btn btn-primary" onClick={startSession}>
                {tapsMs.length > 0 ? 'もう一度計測する' : '計測スタート（BPM 120）'}
              </button>
            ) : (
              <button className="btn btn-danger" onClick={stopSession}>
                計測を停止
              </button>
            )}
            <button
              className="btn btn-sm"
              onClick={() => {
                onApplyOffset(0);
              }}
            >
              判定オフセットを 0ms に戻す
            </button>
          </div>
        </div>

        {/* タップ履歴 */}
        {tapsMs.length > 0 && (
          <div className="monitor-box">
            <div className="panel-sub">
              計測タップ（{lastSource === 'gamepad' ? 'PHOENIXWAN' : 'キーボード'}・＋＝遅め/SLOW、−＝早め/FAST）:
            </div>
            <div className="calib-chips">
              {tapsMs.map((d, i) => (
                <span
                  key={i}
                  className={`calib-chip ${Math.abs(d) <= 16.7 ? 'ok' : d > 0 ? 'slow' : 'fast'}`}
                >
                  #{i + 1}: {d >= 0 ? `+${d.toFixed(1)}` : d.toFixed(1)}ms
                </span>
              ))}
            </div>
          </div>
        )}

        {/* 集計結果とワンクリック適用 */}
        {stats && (
          <div className="calib-result-box">
            <div>
              <div className="panel-sub">
                外れ値除外中央値（採用 {stats.usedCount}/{stats.sampleCount} 打鍵）
              </div>
              <div style={{ fontSize: 20, fontWeight: 800, color: '#4ade80', marginTop: 2 }}>
                推奨判定オフセット:{' '}
                {stats.recommendedJudgeOffsetMs >= 0
                  ? `+${stats.recommendedJudgeOffsetMs}`
                  : stats.recommendedJudgeOffsetMs}{' '}
                ms
              </div>
              <div className="bind-desc" style={{ marginTop: 2 }}>
                平均 {stats.meanMs >= 0 ? `+${stats.meanMs}` : stats.meanMs} ms ／ ばらつき(SD) ±{stats.sdMs} ms
              </div>
            </div>
            <button
              className="btn btn-primary"
              onClick={() => {
                onApplyOffset(stats.recommendedJudgeOffsetMs);
                stopSession();
                onClose();
              }}
            >
              この値を判定オフセットへ適用
            </button>
          </div>
        )}

        <div className="modal-footer">
          <span className="panel-sub">
            ※ 無線(Bluetooth)イヤホンは数十〜百ms以上遅延するため、有線環境での計測を推奨します。
          </span>
          <button
            className="btn btn-sm"
            onClick={() => {
              stopSession();
              onClose();
            }}
          >
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}