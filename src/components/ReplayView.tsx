import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { PLAY_PARTS } from '../app/playScreen';
import { HandclapEngine } from '../engine/audio';
import { chartFromNotes } from '../engine/chartFromNotes';
import { beatToTimeMs, timeMsToBeatAndBpm } from '../engine/generator';
import { loadCustomSoundFile } from '../engine/mediaStore';
import { currentFit, usePlayFit } from '../frameFit';
import { computeEffectiveWhite, renderPlayfield, startHiSpeed } from '../engine/renderer';
import { ReplayPlayer } from '../engine/replay';
import { fileStamp } from '../engine/resultImage';
import { saveFile } from '../platform/files';
import { holdMovies } from '../platform/movies';
import type { RunBundle } from '../engine/runTypes';
import type { CoverMediaAsset, JudgeKind, JudgeLiveSnapshot, JudgeSkinAsset, PlaySettings } from '../engine/types';
import { Live, useLiveStore } from '../liveStore';
import { takeMenu } from '../menuInput';
import { soundOf, useBmsSound } from '../useBmsSound';
import { ScorePace } from './ScorePace';
import { GaugeBox } from './play/GaugeBox';
import { PlayHud } from './play/PlayHud';
import { PlayMedia } from './play/PlayMedia';
import { PlaySide } from './play/PlaySide';
import { PlayTools } from './play/PlayTools';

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
  useEffect(() => {
    holdMovies('replay', playing ? 'playing' : 'free');
    return () => holdMovies('replay', 'free');
  }, [playing]);
  const [rate, setRate] = useState(record.initialRate);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timeStore = useLiveStore(() => startMs);
  const bpmStore = useLiveStore(() => Math.round(chart.bpmTimeline[0].bpm));
  const measureStore = useLiveStore(() => 1);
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
        bpmStore.set(Math.round((chart.bpmTimeline.findLast((t) => t.timeMs <= ms) ?? chart.bpmTimeline[0]).bpm));
        measureStore.set(Math.min(chart.totalMeasures, Math.max(1, Math.floor((timeMsToBeatAndBpm(chart.bpmTimeline, ms).beat - chart.leadInBeats) / 4) + 1)));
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
  }, [engine, player, chart, record, startMs, endMs, timeStore, judgeStore, bpmStore, measureStore]);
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

  const rates = [...new Set([...RATES, record.initialRate])].sort((x, y) => x - y);
  const speed = (next: number): void => {
    setRate(next);
    engine.setPlaybackRate(next);
  };
  const turn = useEffectEvent((by: number) => {
    if (recording) return;
    const now = engine.getCurrentTimeMs();
    seek(Math.min(endMs, Math.max(startMs, now + by * measureMs(chart, now))));
  });
  const key = useEffectEvent((lane: number) => {
    if (lane === 2) return onClose();
    if (recording) return;
    if (lane === 4 || lane === 6) speed(rates[Math.max(0, Math.min(rates.length - 1, rates.indexOf(rate) + (lane === 6 ? 1 : -1)))]);
    else if (lane > 0) toggle();
  });
  useEffect(() => takeMenu({ turn: (by) => turn(by), key: (lane) => key(lane), overlay: true }), []);

  const laneSide = settings.side === '2P' ? 'right' : 'left';
  const freeSide = settings.side === '2P' ? 'left' : 'right';
  return (
    <div
      className={`replay-view playing ${fit.tall ? 'tall' : ''} ${settings.side === '2P' ? 'side-2p' : ''}`}
      role="dialog"
      aria-label="リプレイ"
      style={fit.tall ? { paddingTop: fit.canvas.top + fit.canvas.height } : { [`padding-${laneSide}`]: fit.canvas.left + fit.canvas.width, [`padding-${freeSide}`]: fit.side }}
    >
      <main className={`workspace ${settings.side === '2P' ? 'side-2p' : ''}`} data-kind="replay" data-state={playing ? 'playing' : 'ready'}>
        {fit.tall && <div className="play-top">{record.source?.title ?? 'リプレイ'}</div>}
        <section className="play-section">
          <PlayHud show={fit.show} bpmStore={bpmStore} liveRate={rate} settings={{ ...settings, numbersAlways: false, judgeEnabled: true }} activePlacementInfo={undefined} greenStore={bpmStore} speedGreens={null} effectiveWhite={0} liveHiSpeed={startHiSpeed(chart, rate, settings.greenNumber, computeEffectiveWhite(settings))} judgeStore={judgeStore} quiet={false} />
          <div className="canvas-frame" style={{ [laneSide]: fit.canvas.left, top: fit.canvas.top, width: fit.canvas.width, height: fit.canvas.height }}><canvas ref={canvasRef} className="playfield-canvas" /></div>
          {fit.tall ? <div className="hud-box gauge-tall"><GaugeBox judgeStore={judgeStore} /></div> : (
            <div className="gauge-below" style={{ [laneSide]: fit.canvas.left + fit.canvas.width * fit.lane.outer, top: fit.canvas.height, width: fit.canvas.width * (1 - fit.lane.outer - fit.lane.inner) }}><GaugeBox judgeStore={judgeStore} /></div>
          )}
          {settings.scoreGraphEnabled && fit.show.graph && <ScorePace store={judgeStore} best={null} target={settings.scoreTarget} nowMs={() => engine.getCurrentTimeMs()} />}
        </section>
        {fit.show.info && !fit.tall && (
          <PlaySide
            parts={PLAY_PARTS.replay}
            chart={chart}
            band="リプレイ"
            measureStore={measureStore}
            course={null}
            quiet={false}
            nowMs={() => 0}
            state="ready"
            media={<PlayMedia md5={record.source?.md5 ?? null} bga={settings.bga} nowMs={() => engine.getCurrentTimeMs()} isPlaying={() => ({ playing: engine.isPlaying() && engine.getCountdownMs() <= 0, rate: engine.getPlaybackRate() })} />}
            lanes={null}
            standings={null}
            measures={
              <div className="replay-bar">
                <Live store={timeStore}>{(ms) => (
                  <label className="replay-seek">
                    <span>{clock(ms)} / {clock(endMs)}</span>
                    <input type="range" min={startMs} max={endMs} step={100} value={Math.min(endMs, Math.max(startMs, ms))} disabled={recording} aria-label="再生位置" onChange={(e) => seek(Number(e.target.value))} />
                  </label>
                )}</Live>
                <span>{playing ? '再生中' : '停止中'}　{rate.toFixed(2)}倍　{new Date(record.startedAt).toLocaleString('ja-JP')} のプレイ</span>
                <Live store={soundStatus}>{(text) => <span>{text}</span>}</Live>
                {recording && <p>最後まで再生しながら書き出しています。この画面を開いたままにしてください。</p>}
                {error && <p className="error-text" role="alert">{error}</p>}
              </div>
            }
          />
        )}
        <PlayTools>
          <button className="btn" onClick={onClose}>閉じる</button>
          <select value={rate} disabled={recording} aria-label="再生の速さ" onChange={(e) => speed(Number(e.target.value))}>{rates.map((x) => <option key={x} value={x}>{x.toFixed(2)}倍</option>)}</select>
          <button className="btn" title="最初から最後まで再生しながら、レーンの動画を作ります。曲と打鍵の音も入ります" onClick={recording ? () => {
            engine.pause();
            setPlaying(false);
            recorderRef.current?.stop();
          } : saveVideo}>{recording ? '書き出しを止めて保存' : '動画ファイルに書き出す'}</button>
          <button className="btn btn-primary" onClick={toggle} disabled={recording}>{playing ? '一時停止' : '再生'}</button>
        </PlayTools>
      </main>
    </div>
  );
}

/** その場所の1小節の長さ */
function measureMs(chart: ReturnType<typeof chartFromNotes>, ms: number): number {
  const seg = chart.bpmTimeline.findLast((s) => s.timeMs <= ms) ?? chart.bpmTimeline[0];
  return beatToTimeMs([{ ...seg, beat: 0, timeMs: 0 }], 4);
}
