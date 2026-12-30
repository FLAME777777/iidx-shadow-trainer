import { useEffect, useMemo, useRef, useState } from 'react';
import { HandclapEngine } from '../engine/audio';
import { chartFromNotes } from '../engine/chartFromNotes';
import { beatToTimeMs } from '../engine/generator';
import { loadCustomSoundFile } from '../engine/mediaStore';
import { currentFit, usePlayFit } from '../frameFit';
import { computeEffectiveWhite, renderPlayfield, startHiSpeed } from '../engine/renderer';
import { ReplayPlayer } from '../engine/replay';
import { fileStamp } from '../engine/resultImage';
import { saveFile } from '../platform/files';
import type { RunBundle } from '../engine/runTypes';
import type { CoverMediaAsset, JudgeKind, JudgeLiveSnapshot, JudgeSkinAsset, PlaySettings } from '../engine/types';
import { Live, useLiveStore } from '../liveStore';
import { soundOf, useBmsSound } from '../useBmsSound';

interface ReplayViewProps {
  bundle: RunBundle;
  settings: PlaySettings;
  suddenMedia: CoverMediaAsset | null;
  liftMedia: CoverMediaAsset | null;
  judgeSkins: Partial<Record<JudgeKind, JudgeSkinAsset>>;
  onClose: () => void;
}

const RATES = [0.25, 0.5, 0.75, 1, 1.25];
const VIDEO_TYPES = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm'];

const clock = (ms: number): string => `${Math.floor(ms / 60_000)}:${String(Math.floor((ms / 1000) % 60)).padStart(2, '0')}`;

/** 保存した打鍵を、譜面と一緒に流し直す。表示は今の設定、判定はプレイしたときのもの */
export function ReplayView({ bundle, settings, suddenMedia, liftMedia, judgeSkins, onClose }: ReplayViewProps) {
  const { record } = bundle;
  const chart = useMemo(() => chartFromNotes({ config: record.config, source: record.source, ...bundle.chart }), [bundle, record]);
  const [player] = useState(() => new ReplayPlayer(bundle));
  const [engine] = useState(() => new HandclapEngine(true));
  const startMs = record.start.kind === 'start' ? 0 : record.start.chartMs;
  const endMs = record.outcome === 'full' || record.outcome === 'partial' ? chart.totalDurationMs : Math.min(chart.totalDurationMs, (record.finalWatermarkMs ?? 0) + 1000);
  const engineRef = useRef<HandclapEngine | null>(engine);
  const soundStatus = useLiveStore(() => '');
  useBmsSound(engineRef, soundOf(record.source), settings, soundStatus);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(record.initialRate);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timeStore = useLiveStore(() => startMs);
  const judgeStore = useLiveStore<JudgeLiveSnapshot>(() => player.judge.getSnapshot());
  const fit = usePlayFit(settings);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const view = useRef({ settings, suddenMedia, liftMedia, judgeSkins, rate });
  useEffect(() => {
    view.current = { settings, suddenMedia, liftMedia, judgeSkins, rate };
  });

  useEffect(() => {
    engine.setChartTiming(chart.bpmTimeline);
    engine.updateAudioConfig(settings.keySoundEnabled, settings.scratchSoundEnabled, settings.keySoundPreset, settings.scratchSoundPreset, settings.handclapVolume, settings.audioOffsetMs);
    for (const kind of ['key', 'scratch'] as const) {
      if ((kind === 'key' ? settings.keySoundPreset : settings.scratchSoundPreset) !== 'custom') continue;
      void loadCustomSoundFile(kind).then((f) => f && engine.loadCustomAudioBuffer(kind, f.buffer));
    }
  }, [engine, chart, settings]);

  useEffect(() => {
    engine.seek(startMs, chart.notes);
    player.seek(startMs - record.settings.judgeOffsetMs);
    let raf = 0;
    let lastHud = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;
      const v = view.current;
      const dpr = window.devicePixelRatio || 1;
      const box = canvas.getBoundingClientRect();
      const [w, h] = [Math.max(2, Math.floor(box.width * dpr)), Math.max(2, Math.floor(box.height * dpr))];
      // 録画の途中で大きさを変えると、動画が壊れる
      if (!recorderRef.current && (canvas.width !== w || canvas.height !== h)) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.setTransform(canvas.width / box.width, 0, 0, canvas.height / box.height, 0, 0);
      const now = performance.now();
      const ms = engine.getCurrentTimeMs();
      if (engine.isPlaying() && engine.getCountdownMs() <= 0) player.advance(ms - record.settings.judgeOffsetMs, now, (lane, at) => engine.pressKeySound(lane, at));
      const judge = player.judge.getSnapshot();
      const hs = startHiSpeed(chart, v.rate, v.settings.greenNumber, computeEffectiveWhite(v.settings));
      renderPlayfield(ctx, box.width, box.height, chart, v.settings, hs, ms, v.rate, engine.getCountdownMs(), player.activeLanes, v.suddenMedia, v.liftMedia, judge, v.judgeSkins, now, judge.fullComboAtPerfMs, currentFit(v.settings).lane);
      if (now - lastHud > 80) {
        lastHud = now;
        timeStore.set(ms);
        judgeStore.set(judge);
      }
      if (engine.isPlaying() && ms >= endMs) {
        engine.pause();
        setPlaying(false);
        recorderRef.current?.stop();
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      recorderRef.current?.stop();
      engine.reset();
    };
  }, [engine, player, chart, record, startMs, endMs, timeStore, judgeStore]);
  useEffect(() => () => void engine.getOutput()?.close(), [engine]);

  const start = (from: number, preRollMs = 0): void => {
    engine.ensureOutput();
    engine.start(chart.notes, from, preRollMs, rate);
    setPlaying(true);
  };
  const seek = (ms: number): void => {
    engine.seek(ms, chart.notes);
    player.seek(ms - record.settings.judgeOffsetMs);
    timeStore.set(ms);
    judgeStore.set(player.judge.getSnapshot());
  };
  const toggle = (): void => {
    if (engine.isPlaying()) {
      engine.pause();
      setPlaying(false);
      return;
    }
    const at = engine.getCurrentTimeMs();
    if (at >= endMs) seek(startMs);
    start(at >= endMs ? startMs : at);
  };
  const saveVideo = (): void => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const mimeType = typeof MediaRecorder === 'undefined' ? undefined : VIDEO_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    if (!mimeType) return setError('このブラウザは動画の書き出しに対応していません。');
    setError(null);
    const stream = new MediaStream([...canvas.captureStream(60).getVideoTracks(), ...engine.captureAudio().getAudioTracks()]);
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8_000_000 });
    const parts: Blob[] = [];
    recorder.ondataavailable = (e) => parts.push(e.data);
    recorder.onerror = () => setError('動画を書き出せませんでした。');
    recorder.onstop = () => {
      recorderRef.current = null;
      stream.getTracks().forEach((t) => t.stop());
      setRecording(false);
      if (parts.some((p) => p.size > 0)) saveFile(new Blob(parts, { type: mimeType }), `replay-${fileStamp(new Date(record.startedAt))}.${mimeType.startsWith('video/mp4') ? 'mp4' : 'webm'}`);
    };
    recorderRef.current = recorder;
    setRecording(true);
    seek(startMs);
    recorder.start(1000);
    start(startMs, 500);
  };

  return (
    <div className="modal-backdrop replay-backdrop">
      <div className="replay-view" role="dialog" aria-label="リプレイ">
        <div className="replay-stage" style={{ aspectRatio: `${fit.canvas.width} / ${fit.canvas.height}` }}><canvas ref={canvasRef} /></div>
        <div className="replay-side">
          <div className="panel-header">
            <h2 className="panel-title">リプレイ</h2>
            <button className="btn btn-sm" onClick={onClose}>閉じる</button>
          </div>
          {record.source && <strong>{record.source.title}</strong>}
          <Live store={soundStatus}>{(text) => <span className="panel-sub">{text}</span>}</Live>
          <p className="panel-sub">{new Date(record.startedAt).toLocaleString('ja-JP')} のプレイ</p>
          <Live store={judgeStore}>{(j) => (
            <dl className="replay-facts">
              <div><dt>EX SCORE</dt><dd>{j.exScore}</dd></div>
              <div><dt>DJ LEVEL</dt><dd>{j.djLevel}</dd></div>
              <div><dt>ゲージ</dt><dd>{j.gauge.toFixed(0)}%</dd></div>
              <div><dt>COMBO</dt><dd>{j.combo}</dd></div>
              <div><dt>BAD+POOR</dt><dd>{j.counts.BAD + j.counts.POOR}</dd></div>
              <div><dt>FAST / SLOW</dt><dd>{j.fastCount} / {j.slowCount}</dd></div>
            </dl>
          )}</Live>
          <Live store={timeStore}>{(ms) => (
            <label className="replay-seek">
              <span>{clock(ms)} / {clock(endMs)}</span>
              <input
                type="range"
                min={startMs}
                max={endMs}
                step={100}
                value={Math.min(endMs, Math.max(startMs, ms))}
                disabled={recording}
                aria-label="再生位置"
                onChange={(e) => seek(Number(e.target.value))}
              />
            </label>
          )}</Live>
          <div className="inline-row">
            <button className="btn btn-primary" onClick={toggle} disabled={recording}>{playing ? '一時停止' : '再生'}</button>
            <button className="btn" disabled={recording} onClick={() => seek(Math.max(startMs, engine.getCurrentTimeMs() - 4 * measureMs(chart, engine.getCurrentTimeMs())))}>4小節戻る</button>
          </div>
          <div className="inline-row" role="group" aria-label="再生の速さ">
            {[...new Set([...RATES, record.initialRate])].sort((a, b) => a - b).map((r) => (
              <button key={r} className={`pill ${rate === r ? 'active' : ''}`} disabled={recording} onClick={() => {
                setRate(r);
                engine.setPlaybackRate(r);
              }}>{r.toFixed(2)}x</button>
            ))}
          </div>
          <button className="btn" onClick={recording ? () => {
            engine.pause();
            setPlaying(false);
            recorderRef.current?.stop();
          } : saveVideo}>{recording ? '書き出しを止めて保存' : '動画ファイルに書き出す'}</button>
          <p className="panel-sub">{recording ? '最後まで再生しながら書き出しています。このタブを開いたままにしてください。' : '動画は、最初から最後まで再生しながら作ります。曲と同じだけの時間がかかります。'}</p>
          {error && <p className="error-text" role="alert">{error}</p>}
        </div>
      </div>
    </div>
  );
}

/** その場所の1小節の長さ */
function measureMs(chart: ReturnType<typeof chartFromNotes>, ms: number): number {
  const seg = chart.bpmTimeline.findLast((s) => s.timeMs <= ms) ?? chart.bpmTimeline[0];
  return beatToTimeMs([{ ...seg, beat: 0, timeMs: 0 }], 4);
}
