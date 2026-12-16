import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, PointerEvent as ReactPointerEvent } from 'react';
import './App.css';
import { ControllerModal } from './components/ControllerModal';
import { HandclapEngine } from './engine/audio';
import {
  ControllerManager,
  DEFAULT_CONTROLLER_MAPPING,
  loadControllerMapping,
  saveControllerMapping,
} from './engine/gamepad';
import type { GamepadDebugSnapshot } from './engine/gamepad';
import {
  LV12_PRESETS,
  MIXABLE_MODE_LABELS,
  appendInfiniteMeasures,
  beatToTimeMs,
  generateChart,
} from './engine/generator';
import { randomSeed } from './engine/prng';
import { computeEffectiveWhite, computeHiSpeed, renderPlayfield } from './engine/renderer';
import type {
  CaptureTarget,
  ChartMode,
  ControllerMapping,
  GeneratorConfig,
  KeySoundPreset,
  MixableMode,
  PlaySettings,
  ScratchSoundPreset,
  SoflanType,
} from './engine/types';

const MODE_LABELS: { id: ChartMode; label: string }[] = [
  { id: 'randa', label: '16分乱打' },
  { id: 'stairs', label: '階段' },
  { id: 'gachi', label: 'ガチ押し' },
  { id: 'sran', label: 'S乱・縦連' },
  { id: 'zure', label: 'ズレ・認識難' },
  { id: 'soflan', label: 'ソフラン' },
  { id: 'axis', label: '軸・トリル' },
  { id: 'mix', label: '総合Mix' },
];

const ALL_MIX_MODES: MixableMode[] = [
  'randa',
  'stairs',
  'gachi',
  'sran',
  'zure',
  'soflan',
  'axis',
];

const MEASURE_PRESETS = [16, 32, 64, 128, 256, 512, 1024];
const DEFAULT_LANE_WIDTH = 360;

const KEYBOARD_LANE_MAP: Record<string, number> = {
  ShiftLeft: 0,
  ShiftRight: 0,
  KeyZ: 1,
  KeyS: 2,
  KeyX: 3,
  KeyD: 4,
  KeyC: 5,
  KeyF: 6,
  KeyV: 7,
};

export default function App() {
  const [genConfig, setGenConfig] = useState<GeneratorConfig>({
    mode: 'randa',
    bpm: 180,
    density: 18,
    measures: 32,
    infinite: false,
    sranGuardMs: 60,
    scratchRate: 0.1,
    cnEnabled: false,
    cnRate: 0.08,
    seed: 1234567,
    stairsDivision: 16,
    stairsTurn: true,
    stairsRandomize: false,
    gachiSran: false,
    zureDivision: 48,
    zureRate: 0.22,
    soflanType: 'step-up',
    soflanMinBpm: 100,
    soflanMaxBpm: 200,
    axisCount: 1,
    axisDivision: 8,
    axisTrillRate: 0.25,
    mixBlockMeasures: 4,
    mixModes: ['randa', 'stairs', 'gachi', 'zure', 'axis'],
  });

  const [selectedPresetId, setSelectedPresetId] = useState<string>('');

  const [settings, setSettings] = useState<PlaySettings>({
    side: '1P',
    laneWidth: DEFAULT_LANE_WIDTH,
    keyBeamLength: 45,
    startDelaySec: 1.5,
    greenNumber: 280,
    suddenPlus: 250,
    suddenEnabled: true,
    lift: 100,
    fhs: true,
    hsStep: 0.5,
    keySoundEnabled: true,
    scratchSoundEnabled: true,
    keySoundPreset: 'light-click',
    scratchSoundPreset: 'deep-perc',
    handclapVolume: 0.75,
    audioOffsetMs: 0,
  });

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentMeasure, setCurrentMeasure] = useState(0);
  const [liveBpm, setLiveBpm] = useState(180);
  const [liveGreen, setLiveGreen] = useState(280);
  const [infiniteTick, setInfiniteTick] = useState(0);
  const [isResizing, setIsResizing] = useState(false);

  const [customKeyFileName, setCustomKeyFileName] = useState<string | null>(null);
  const [customScratchFileName, setCustomScratchFileName] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);

  const [mapping, setMapping] = useState<ControllerMapping>(() => loadControllerMapping());
  const [connectedGamepad, setConnectedGamepad] = useState<string | null>(null);
  const [showControllerModal, setShowControllerModal] = useState(false);
  const [captureTarget, setCaptureTarget] = useState<CaptureTarget>(null);
  const [debugSnapshot, setDebugSnapshot] = useState<GamepadDebugSnapshot>({
    name: null,
    pressedButtons: [],
    axes: [],
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HandclapEngine | null>(null);
  if (!audioRef.current) {
    audioRef.current = new HandclapEngine();
  }

  const controllerRef = useRef<ControllerManager | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = new ControllerManager(mapping);
  }

  const chart = useMemo(() => generateChart(genConfig), [genConfig]);

  useEffect(() => {
    audioRef.current?.updateAudioConfig(
      settings.keySoundEnabled,
      settings.scratchSoundEnabled,
      settings.keySoundPreset,
      settings.scratchSoundPreset,
      settings.handclapVolume,
      settings.audioOffsetMs
    );
  }, [
    settings.keySoundEnabled,
    settings.scratchSoundEnabled,
    settings.keySoundPreset,
    settings.scratchSoundPreset,
    settings.handclapVolume,
    settings.audioOffsetMs,
  ]);

  useEffect(() => {
    controllerRef.current?.setMapping(mapping);
    saveControllerMapping(mapping);
  }, [mapping]);

  useEffect(() => {
    audioRef.current?.reset();
    setIsPlaying(false);
    setCurrentMeasure(0);
    setLiveBpm(chart.bpmTimeline[0]?.bpm ?? chart.referenceBpm);
    setLiveGreen(settings.greenNumber);
    setInfiniteTick(0);
  }, [chart]);

  const chartRef = useRef(chart);
  chartRef.current = chart;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const updateWhiteCover = (
    patch: Partial<Pick<PlaySettings, 'suddenPlus' | 'suddenEnabled' | 'lift'>>
  ) => {
    setSettings((prev) => {
      const refBpm = chartRef.current.referenceBpm;
      const oldW = computeEffectiveWhite(prev);
      const oldHs = computeHiSpeed(refBpm, prev.greenNumber, oldW);

      const next: PlaySettings = { ...prev, ...patch };
      next.suddenPlus = Math.max(0, Math.min(850, Math.round(next.suddenPlus)));
      next.lift = Math.max(0, Math.min(500, Math.round(next.lift)));

      if (next.suddenPlus + next.lift > 950) {
        if (patch.suddenPlus !== undefined) {
          next.suddenPlus = Math.max(0, 950 - next.lift);
        } else if (patch.lift !== undefined) {
          next.lift = Math.max(0, 950 - next.suddenPlus);
        }
      }

      if (!next.fhs) {
        const newW = computeEffectiveWhite(next);
        const newG = Math.round((174.75 * (1000 - newW)) / (refBpm * oldHs));
        next.greenNumber = Math.max(100, Math.min(999, newG));
      }
      return next;
    });
  };

  // 本家準拠: E1/E4 + 黒鍵(HS UP) / 白鍵(HS DOWN)
  const adjustHiSpeedByStep = (direction: 1 | -1) => {
    setSettings((prev) => {
      const refBpm = chartRef.current.referenceBpm;
      const effW = computeEffectiveWhite(prev);
      const currentHs = computeHiSpeed(refBpm, prev.greenNumber, effW);
      const step = prev.hsStep;

      let nextHs: number;
      if (!prev.fhs) {
        // FHS OFF: 本家同様に指定刻み(0.50)へスナップして増減
        const nearest = Math.round(currentHs / step) * step;
        if (Math.abs(currentHs - nearest) < step * 0.15) {
          nextHs = nearest + direction * step;
        } else {
          nextHs =
            direction > 0
              ? Math.ceil(currentHs / step) * step
              : Math.floor(currentHs / step) * step;
        }
      } else {
        // FHS ON: 現在の浮動HSを基準に指定刻みずつ増減
        nextHs = currentHs + direction * step;
      }

      nextHs = Math.max(0.5, Math.min(10.0, Number(nextHs.toFixed(2))));
      const nextGreen = Math.round((174.75 * (1000 - effW)) / (refBpm * nextHs));
      return {
        ...prev,
        greenNumber: Math.max(100, Math.min(999, nextGreen)),
      };
    });
  };

  const togglePlay = () => {
    const engine = audioRef.current;
    if (!engine) return;
    if (engine.isPlaying()) {
      engine.pause();
      setIsPlaying(false);
    } else {
      const curMs = engine.getCurrentTimeMs();
      const startMs =
        !chartRef.current.config.infinite && (curMs >= chartRef.current.totalDurationMs || curMs < 0)
          ? 0
          : Math.max(0, curMs);
      const preRollMs = Math.round(settingsRef.current.startDelaySec * 1000);
      engine.start(chartRef.current.notes, startMs, preRollMs);
      setIsPlaying(true);
    }
  };

  const handleCaptureComplete = (target: Exclude<CaptureTarget, null>, index: number) => {
    setCaptureTarget(null);
    setMapping((prev) => {
      if (target === 'scratchAxis') {
        return { ...prev, scratchAxis: index };
      }
      if (target === 'e1' || target === 'e2' || target === 'e3' || target === 'e4') {
        return { ...prev, [target]: index };
      }
      const keyIdx = Number(target.replace('key', '')) - 1;
      const nextKeys = [...prev.keys] as ControllerMapping['keys'];
      if (keyIdx >= 0 && keyIdx < 7) {
        nextKeys[keyIdx] = index;
      }
      return { ...prev, keys: nextKeys };
    });
  };

  const actionsRef = useRef({
    togglePlay,
    updateWhiteCover,
    adjustHiSpeedByStep,
    handleCaptureComplete,
  });
  actionsRef.current = {
    togglePlay,
    updateWhiteCover,
    adjustHiSpeedByStep,
    handleCaptureComplete,
  };

  // メイン描画＆コントローラーポーリングループ
  useEffect(() => {
    let rafId = 0;
    let lastShownMeasure = -1;
    let lastShownBpm = -1;
    let lastShownGreen = -1;

    const frame = (nowMs: number) => {
      const engine = audioRef.current;
      const controller = controllerRef.current;

      if (controller && engine) {
        controller.poll(nowMs, {
          isPlaying: () => engine.isPlaying(),
          onTogglePlay: () => actionsRef.current.togglePlay(),
          onToggleSudden: () => {
            actionsRef.current.updateWhiteCover({
              suddenEnabled: !settingsRef.current.suddenEnabled,
            });
          },
          onToggleFhs: () => {
            setSettings((prev) => ({ ...prev, fhs: !prev.fhs }));
          },
          onAdjustCoverByScratch: (deltaSteps) => {
            if (settingsRef.current.suddenEnabled) {
              actionsRef.current.updateWhiteCover({
                suddenPlus: settingsRef.current.suddenPlus + deltaSteps,
              });
            } else {
              actionsRef.current.updateWhiteCover({
                lift: settingsRef.current.lift + deltaSteps,
              });
            }
          },
          onAdjustHiSpeed: (direction) => {
            actionsRef.current.adjustHiSpeedByStep(direction);
          },
          onRerollChart: () => {
            setGenConfig((c) => ({ ...c, seed: randomSeed() }));
          },
          onConnectionChange: (name) => {
            setConnectedGamepad(name);
          },
          onCaptureComplete: (target, index) => {
            actionsRef.current.handleCaptureComplete(target, index);
          },
        });
      }

      const canvas = canvasRef.current;
      if (canvas && engine) {
        const dpr = window.devicePixelRatio || 1;
        const rect = canvas.getBoundingClientRect();
        const targetW = Math.max(1, Math.floor(rect.width * dpr));
        const targetH = Math.max(1, Math.floor(rect.height * dpr));

        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          const nowPlayMs = engine.getCurrentTimeMs();
          const countdownMs = engine.getCountdownMs();
          const currentChart = chartRef.current;

          if (!currentChart.config.infinite && engine.isPlaying() && nowPlayMs >= currentChart.totalDurationMs) {
            engine.reset();
            setIsPlaying(false);
          }

          const hud = renderPlayfield(
            ctx,
            rect.width,
            rect.height,
            currentChart,
            settingsRef.current,
            nowPlayMs,
            countdownMs,
            controller?.activeLanes
          );

          // 無限モード：残り8小節を切ったら自動で次の16小節を音切れなしで継ぎ足す
          if (currentChart.config.infinite && engine.isPlaying()) {
            const remainingMeasures =
              currentChart.totalMeasures - (hud.currentBeat - currentChart.leadInBeats) / 4;
            if (remainingMeasures < 8) {
              appendInfiniteMeasures(currentChart, 16);
              engine.updateNotes(currentChart.notes);
              setInfiniteTick((t) => t + 1);
            }
          }

          const m = Math.floor((hud.currentBeat - currentChart.leadInBeats) / 4) + 1;
          const clampedM = Math.max(0, Math.min(currentChart.totalMeasures, m));
          if (clampedM !== lastShownMeasure) {
            lastShownMeasure = clampedM;
            setCurrentMeasure(clampedM);
          }
          if (hud.currentBpm !== lastShownBpm) {
            lastShownBpm = hud.currentBpm;
            setLiveBpm(hud.currentBpm);
          }
          if (hud.effectiveGreen !== lastShownGreen) {
            lastShownGreen = hud.effectiveGreen;
            setLiveGreen(hud.effectiveGreen);
          }
        }
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  useEffect(() => {
    if (!showControllerModal) return;
    const id = window.setInterval(() => {
      if (controllerRef.current) {
        setDebugSnapshot(controllerRef.current.getDebugSnapshot());
      }
    }, 80);
    return () => window.clearInterval(id);
  }, [showControllerModal]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        actionsRef.current.togglePlay();
        return;
      }
      const lane = KEYBOARD_LANE_MAP[e.code];
      if (lane !== undefined) {
        controllerRef.current?.setKeyboardLane(lane, true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const lane = KEYBOARD_LANE_MAP[e.code];
      if (lane !== undefined) {
        controllerRef.current?.setKeyboardLane(lane, false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const handleReset = () => {
    audioRef.current?.reset();
    setIsPlaying(false);
    setCurrentMeasure(0);
  };

  const jumpToMeasure = (measureNumberOneBased: number) => {
    const targetBeat = chart.leadInBeats + (measureNumberOneBased - 1) * 4;
    const targetMs = beatToTimeMs(chart.bpmTimeline, targetBeat);
    audioRef.current?.seek(targetMs, chart.notes);
    setCurrentMeasure(measureNumberOneBased);
  };

  const applyPreset = (presetId: string) => {
    setSelectedPresetId(presetId);
    const preset = LV12_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setGenConfig((prev) => ({
      ...prev,
      ...preset.patch,
      seed: randomSeed(),
    }));
  };

  const toggleMixMode = (mode: MixableMode) => {
    setGenConfig((prev) => {
      const exists = prev.mixModes.includes(mode);
      if (exists && prev.mixModes.length <= 1) return prev;
      const nextModes = exists
        ? prev.mixModes.filter((m) => m !== mode)
        : [...prev.mixModes, mode];
      return { ...prev, mixModes: nextModes };
    });
  };

  const handleResizeStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = settings.laneWidth;
    const dir = settings.side === '1P' ? 1 : -1;
    setIsResizing(true);

    const onMove = (ev: PointerEvent) => {
      const delta = (ev.clientX - startX) * dir;
      const nextW = Math.max(220, Math.min(640, Math.round(startW + delta)));
      setSettings((s) => ({ ...s, laneWidth: nextW }));
    };

    const onUp = () => {
      setIsResizing(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleImportAudio = async (kind: 'key' | 'scratch', e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !audioRef.current) return;
    setAudioError(null);
    try {
      await audioRef.current.loadCustomSound(kind, file);
      if (kind === 'key') {
        setCustomKeyFileName(file.name);
        setSettings((s) => ({ ...s, keySoundPreset: 'custom', keySoundEnabled: true }));
      } else {
        setCustomScratchFileName(file.name);
        setSettings((s) => ({ ...s, scratchSoundPreset: 'custom', scratchSoundEnabled: true }));
      }
      audioRef.current.playPreview(kind);
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : '音声ファイルの読み込みに失敗しました。');
    }
  };

  // 無限モード時の再描画トリガー参照（棒グラフ表示は最新64小節に絞って軽量維持）
  void infiniteTick;
  const displayedStats = genConfig.infinite
    ? chart.measureStats.slice(Math.max(0, chart.measureStats.length - 64))
    : chart.measureStats;

  const effectiveWhite = computeEffectiveWhite(settings);
  const hiSpeed = computeHiSpeed(chart.referenceBpm, settings.greenNumber, effectiveWhite);
  const maxMeasureNotes = Math.max(1, ...displayedStats.map((s) => s.total));
  const currentStat =
    currentMeasure > 0 ? chart.measureStats[currentMeasure - 1] : chart.measureStats[0];
  const currentPatternLabel = currentStat ? MIXABLE_MODE_LABELS[currentStat.mode] : '-';

  return (
    <div className={`app-shell ${isResizing ? 'resizing' : ''}`}>
      <header className="topbar">
        <div className="topbar-title">
          <span>IIDX Shadow Trainer</span>
          <span className="badge">Phase 1 / Step 4-3</span>
        </div>
        <div className="topbar-actions">
          <button
            className="btn"
            onClick={() =>
              setSettings((s) => ({ ...s, side: s.side === '1P' ? '2P' : '1P' }))
            }
          >
            サイド: {settings.side}（{settings.side === '1P' ? '左' : '右'}）
          </button>
          <button className="btn" onClick={() => setShowControllerModal(true)}>
            フェニワン設定
          </button>
          <button className="btn btn-primary" onClick={togglePlay}>
            {isPlaying ? '一時停止 (E3 / Space)' : '再生スタート (E3 / Space)'}
          </button>
          <button className="btn btn-danger" onClick={handleReset}>
            先頭へ戻す
          </button>
        </div>
      </header>

      <main className={`workspace ${settings.side === '2P' ? 'side-2p' : ''}`}>
        {/* プレイレーン領域 */}
        <section className="play-section">
          <div className="hud-column">
            <div className="hud-box">
              <div className="hud-label">BPM</div>
              <div className="hud-value bpm">{liveBpm}</div>
            </div>
            <div className="hud-box">
              <div className="hud-label">GREEN</div>
              <div className="hud-value green">{liveGreen}</div>
            </div>
            <div className="hud-box">
              <div className="hud-label">WHITE</div>
              <div className="hud-value white">{effectiveWhite}</div>
            </div>
            <div className="hud-box">
              <div className="hud-label">HI-SPEED {settings.fhs ? '(FHS)' : ''}</div>
              <div className="hud-value hs">{hiSpeed.toFixed(2)}</div>
            </div>
            <div className="hud-box">
              <div className="hud-label">PATTERN</div>
              <div className="hud-value small" style={{ color: '#fbbf24' }}>
                {currentPatternLabel}
              </div>
              <div className="hud-label" style={{ marginTop: 8 }}>
                MEASURE
              </div>
              <div className="hud-value small">
                {currentMeasure} / {genConfig.infinite ? '∞' : chart.totalMeasures}
              </div>
              <div className="hud-label" style={{ marginTop: 8 }}>
                NOTES
              </div>
              <div className="hud-value small">{chart.notes.length}</div>
            </div>
          </div>

          <div className="canvas-frame" style={{ width: settings.laneWidth }}>
            <canvas ref={canvasRef} className="playfield-canvas" />
          </div>

          <div
            className={`resize-handle ${isResizing ? 'active' : ''}`}
            title="左右にドラッグしてレーン幅を調整（ダブルクリックで初期幅に戻す）"
            onPointerDown={handleResizeStart}
            onDoubleClick={() => setSettings((s) => ({ ...s, laneWidth: DEFAULT_LANE_WIDTH }))}
          />
        </section>

        {/* 右カラム：常時表示エリア ＋ 折りたたみ整理された設定パネル */}
        <section className="control-section">
          {/* 1. 小節別棒グラフ（常時表示） */}
          <div className="panel">
            <div className="panel-header">
              <h2 className="panel-title">
                小節別ノーツ分布{genConfig.infinite ? '（無限モード・最新64小節表示）' : '（クリックでジャンプ）'}
              </h2>
              <div className="legend">
                <span>
                  <i className="legend-dot" style={{ background: '#f1f5f9' }} />
                  通常
                </span>
                <span>
                  <i className="legend-dot" style={{ background: '#3b82f6' }} />
                  CN
                </span>
                <span>
                  <i className="legend-dot" style={{ background: '#ef4444' }} />
                  皿
                </span>
              </div>
            </div>
            <div className="histogram-wrap">
              <div className="histogram-bars">
                {displayedStats.map((stat) => {
                  const totalPct = (stat.total / maxMeasureNotes) * 100;
                  const normalPct = stat.total ? (stat.normal / stat.total) * totalPct : 0;
                  const cnPct = stat.total ? (stat.cn / stat.total) * totalPct : 0;
                  const scratchPct = stat.total ? (stat.scratch / stat.total) * totalPct : 0;
                  return (
                    <div
                      key={stat.measure}
                      className={`hist-bar-col ${currentMeasure === stat.measure ? 'current' : ''}`}
                      title={`#${stat.measure}小節 [${MIXABLE_MODE_LABELS[stat.mode]} / BPM${stat.bpm}]: 計${stat.total} (通常${stat.normal} / CN${stat.cn} / 皿${stat.scratch})`}
                      onClick={() => jumpToMeasure(stat.measure)}
                    >
                      {scratchPct > 0 && (
                        <div className="hist-seg scratch" style={{ height: `${scratchPct}%` }} />
                      )}
                      {cnPct > 0 && <div className="hist-seg cn" style={{ height: `${cnPct}%` }} />}
                      {normalPct > 0 && (
                        <div className="hist-seg normal" style={{ height: `${normalPct}%` }} />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 2. 基本ジェネレーター（常時表示） */}
          <div className="panel">
            <div className="panel-header">
              <h2 className="panel-title">自動譜面生成（☆12全系統対応）</h2>
              <div className="inline-row">
                <span className="panel-sub">Seed:</span>
                <input
                  type="number"
                  className="num-input"
                  value={genConfig.seed}
                  onChange={(e) =>
                    setGenConfig((c) => ({ ...c, seed: Number(e.target.value) || 0 }))
                  }
                />
                <button
                  className="btn btn-primary"
                  onClick={() => setGenConfig((c) => ({ ...c, seed: randomSeed() }))}
                >
                  新譜面生成
                </button>
              </div>
            </div>

            {/* ☆12傾向別ワンクリックプリセット */}
            <div className="preset-bar">
              <span className="panel-sub" style={{ fontWeight: 700, color: '#38bdf8' }}>
                ☆12 練習プリセット:
              </span>
              <select
                className="preset-select"
                value={selectedPresetId}
                onChange={(e) => applyPreset(e.target.value)}
              >
                <option value="">-- プリセットを選んで一括設定 --</option>
                {LV12_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="mode-pills">
              {MODE_LABELS.map((m) => (
                <button
                  key={m.id}
                  className={`pill ${genConfig.mode === m.id ? 'active' : ''}`}
                  onClick={() => {
                    setSelectedPresetId('');
                    setGenConfig((c) => ({ ...c, mode: m.id }));
                  }}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="controls-grid">
              {genConfig.mode !== 'soflan' ? (
                <div className="field">
                  <div className="field-head">
                    <span>BPM</span>
                    <span className="field-val">{genConfig.bpm}</span>
                  </div>
                  <input
                    type="range"
                    min={80}
                    max={300}
                    step={1}
                    value={genConfig.bpm}
                    onChange={(e) => setGenConfig((c) => ({ ...c, bpm: Number(e.target.value) }))}
                  />
                </div>
              ) : (
                <div className="field">
                  <div className="field-head">
                    <span>ソフラン BPM範囲（最小 → 最大）</span>
                    <span className="field-val">
                      {genConfig.soflanMinBpm} → {genConfig.soflanMaxBpm}
                    </span>
                  </div>
                  <div className="inline-row">
                    <input
                      type="number"
                      className="num-input"
                      min={60}
                      max={300}
                      value={genConfig.soflanMinBpm}
                      onChange={(e) =>
                        setGenConfig((c) => ({
                          ...c,
                          soflanMinBpm: Math.max(60, Math.min(300, Number(e.target.value) || 100)),
                        }))
                      }
                    />
                    <span className="panel-sub">→</span>
                    <input
                      type="number"
                      className="num-input"
                      min={60}
                      max={320}
                      value={genConfig.soflanMaxBpm}
                      onChange={(e) =>
                        setGenConfig((c) => ({
                          ...c,
                          soflanMaxBpm: Math.max(60, Math.min(320, Number(e.target.value) || 200)),
                        }))
                      }
                    />
                  </div>
                </div>
              )}

              <div className="field">
                <div className="field-head">
                  <span>目標密度 (notes/sec)</span>
                  <span className="field-val">{genConfig.density.toFixed(1)} n/s</span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={32}
                  step={0.5}
                  value={genConfig.density}
                  onChange={(e) =>
                    setGenConfig((c) => ({ ...c, density: Number(e.target.value) }))
                  }
                />
              </div>

              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <div className="field-head">
                  <span>生成小節数（上限1024 ／ 無限エンドレス対応）</span>
                  <span className="field-val">
                    {genConfig.infinite ? '無限モード ON' : `${genConfig.measures} 小節`}
                  </span>
                </div>
                <div className="inline-row">
                  <label className="toggle-chip">
                    <input
                      type="checkbox"
                      checked={genConfig.infinite}
                      onChange={(e) =>
                        setGenConfig((c) => ({ ...c, infinite: e.target.checked }))
                      }
                    />
                    無限モード
                  </label>
                  <input
                    type="number"
                    className="num-input"
                    min={4}
                    max={1024}
                    disabled={genConfig.infinite}
                    value={genConfig.measures}
                    onChange={(e) =>
                      setGenConfig((c) => ({
                        ...c,
                        measures: Math.max(4, Math.min(1024, Number(e.target.value) || 4)),
                      }))
                    }
                  />
                  {MEASURE_PRESETS.map((m) => (
                    <button
                      key={m}
                      className="btn"
                      disabled={genConfig.infinite}
                      style={{ padding: '4px 8px', fontSize: 11 }}
                      onClick={() => setGenConfig((c) => ({ ...c, measures: m }))}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* モード固有クイック設定 */}
            {genConfig.mode === 'stairs' && (
              <div className="sub-options">
                <span className="panel-sub">階段:</span>
                {([16, 24, 32] as const).map((div) => (
                  <button
                    key={div}
                    className={`pill ${genConfig.stairsDivision === div ? 'active' : ''}`}
                    style={{ padding: '4px 10px', fontSize: 12 }}
                    onClick={() => setGenConfig((c) => ({ ...c, stairsDivision: div }))}
                  >
                    {div}分
                  </button>
                ))}
                <label className="toggle-chip">
                  <input
                    type="checkbox"
                    checked={genConfig.stairsTurn}
                    onChange={(e) =>
                      setGenConfig((c) => ({ ...c, stairsTurn: e.target.checked }))
                    }
                  />
                  折り返し
                </label>
                <label className="toggle-chip">
                  <input
                    type="checkbox"
                    checked={genConfig.stairsRandomize}
                    onChange={(e) =>
                      setGenConfig((c) => ({ ...c, stairsRandomize: e.target.checked }))
                    }
                  />
                  ランダム崩し
                </label>
              </div>
            )}

            {genConfig.mode === 'gachi' && (
              <div className="sub-options">
                <label className="toggle-chip">
                  <input
                    type="checkbox"
                    checked={genConfig.gachiSran}
                    onChange={(e) =>
                      setGenConfig((c) => ({ ...c, gachiSran: e.target.checked }))
                    }
                  />
                  S乱要素（縦連混入）ON
                </label>
              </div>
            )}

            {genConfig.mode === 'zure' && (
              <div className="sub-options">
                <span className="panel-sub">微ズレ間隔:</span>
                {([24, 32, 48] as const).map((div) => (
                  <button
                    key={div}
                    className={`pill ${genConfig.zureDivision === div ? 'active' : ''}`}
                    style={{ padding: '4px 10px', fontSize: 12 }}
                    onClick={() => setGenConfig((c) => ({ ...c, zureDivision: div }))}
                  >
                    {div}分
                  </button>
                ))}
                <span className="panel-sub">混入率 {Math.round(genConfig.zureRate * 100)}%</span>
                <input
                  type="range"
                  min={0.05}
                  max={0.5}
                  step={0.02}
                  value={genConfig.zureRate}
                  onChange={(e) =>
                    setGenConfig((c) => ({ ...c, zureRate: Number(e.target.value) }))
                  }
                />
              </div>
            )}

            {genConfig.mode === 'soflan' && (
              <div className="sub-options">
                <span className="panel-sub">加速タイプ:</span>
                {(
                  [
                    { id: 'step-up', label: '段階加速（冥型）' },
                    { id: 'rapid-ramp', label: '急勾配加速（ICARUS型）' },
                    { id: 'sudden-shift', label: '急加減速（低速↔高速）' },
                  ] as { id: SoflanType; label: string }[]
                ).map((t) => (
                  <button
                    key={t.id}
                    className={`pill ${genConfig.soflanType === t.id ? 'active' : ''}`}
                    style={{ padding: '4px 10px', fontSize: 12 }}
                    onClick={() => setGenConfig((c) => ({ ...c, soflanType: t.id }))}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            )}

            {genConfig.mode === 'axis' && (
              <div className="sub-options">
                <span className="panel-sub">軸本数:</span>
                {([1, 2] as const).map((cnt) => (
                  <button
                    key={cnt}
                    className={`pill ${genConfig.axisCount === cnt ? 'active' : ''}`}
                    style={{ padding: '4px 10px', fontSize: 12 }}
                    onClick={() => setGenConfig((c) => ({ ...c, axisCount: cnt }))}
                  >
                    {cnt}本
                  </button>
                ))}
                <span className="panel-sub">軸間隔:</span>
                {([8, 16] as const).map((div) => (
                  <button
                    key={div}
                    className={`pill ${genConfig.axisDivision === div ? 'active' : ''}`}
                    style={{ padding: '4px 10px', fontSize: 12 }}
                    onClick={() => setGenConfig((c) => ({ ...c, axisDivision: div }))}
                  >
                    {div}分
                  </button>
                ))}
                <span className="panel-sub">
                  トリル/デニム率 {Math.round(genConfig.axisTrillRate * 100)}%
                </span>
                <input
                  type="range"
                  min={0}
                  max={0.8}
                  step={0.05}
                  value={genConfig.axisTrillRate}
                  onChange={(e) =>
                    setGenConfig((c) => ({ ...c, axisTrillRate: Number(e.target.value) }))
                  }
                />
              </div>
            )}

            {genConfig.mode === 'mix' && (
              <div className="sub-options" style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
                <div className="inline-row">
                  <span className="panel-sub">切替区間:</span>
                  {([4, 8] as const).map((blk) => (
                    <button
                      key={blk}
                      className={`pill ${genConfig.mixBlockMeasures === blk ? 'active' : ''}`}
                      style={{ padding: '4px 10px', fontSize: 12 }}
                      onClick={() => setGenConfig((c) => ({ ...c, mixBlockMeasures: blk }))}
                    >
                      {blk}小節ごと
                    </button>
                  ))}
                  <span className="panel-sub">（複数選択可）</span>
                </div>
                <div className="mix-chip-grid">
                  {ALL_MIX_MODES.map((m) => (
                    <button
                      key={m}
                      className={`mix-chip ${genConfig.mixModes.includes(m) ? 'selected' : ''}`}
                      onClick={() => toggleMixMode(m)}
                    >
                      {MIXABLE_MODE_LABELS[m]}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 3. 折りたたみ：生成詳細オプション（S乱ガード・皿・CN） */}
          <details className="accordion">
            <summary className="accordion-summary">
              <span>譜面生成の詳細設定（S乱ガード・皿・CN）</span>
              <span className="accordion-meta">
                ガード {genConfig.sranGuardMs}ms / 皿 {Math.round(genConfig.scratchRate * 100)}% /
                CN {genConfig.cnEnabled ? `${Math.round(genConfig.cnRate * 100)}%` : 'OFF'}
                <span className="accordion-chevron">▼</span>
              </span>
            </summary>
            <div className="accordion-body">
              <div className="controls-grid">
                <div className="field">
                  <div className="field-head">
                    <span>S乱ガード（縦連最小間隔）</span>
                    <span className="field-val">{genConfig.sranGuardMs} ms</span>
                  </div>
                  <input
                    type="range"
                    min={35}
                    max={120}
                    step={1}
                    value={genConfig.sranGuardMs}
                    onChange={(e) =>
                      setGenConfig((c) => ({ ...c, sranGuardMs: Number(e.target.value) }))
                    }
                  />
                </div>

                <div className="field">
                  <div className="field-head">
                    <span>スクラッチ混入率</span>
                    <span className="field-val">{Math.round(genConfig.scratchRate * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={0.5}
                    step={0.02}
                    value={genConfig.scratchRate}
                    onChange={(e) =>
                      setGenConfig((c) => ({ ...c, scratchRate: Number(e.target.value) }))
                    }
                  />
                </div>

                <div className="field">
                  <div className="field-head">
                    <label className="toggle-chip">
                      <input
                        type="checkbox"
                        checked={genConfig.cnEnabled}
                        onChange={(e) =>
                          setGenConfig((c) => ({ ...c, cnEnabled: e.target.checked }))
                        }
                      />
                      チャージノーツ (CN) を混ぜる
                    </label>
                    <span className="field-val">{Math.round(genConfig.cnRate * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.02}
                    max={0.25}
                    step={0.01}
                    disabled={!genConfig.cnEnabled}
                    value={genConfig.cnRate}
                    onChange={(e) =>
                      setGenConfig((c) => ({ ...c, cnRate: Number(e.target.value) }))
                    }
                  />
                </div>
              </div>
            </div>
          </details>

          {/* 4. 折りたたみ：表示・ハイスピード・キービーム設定 */}
          <details className="accordion" open>
            <summary className="accordion-summary">
              <span>緑数字・白数字・キービーム・準備時間</span>
              <span className="accordion-meta">
                G:{settings.greenNumber} / W:{effectiveWhite} / HS:{hiSpeed.toFixed(2)} (
                {settings.fhs ? 'FHS' : '通常'})
                <span className="accordion-chevron">▼</span>
              </span>
            </summary>
            <div className="accordion-body">
              <div className="inline-row" style={{ marginBottom: 12 }}>
                <label className="toggle-chip">
                  <input
                    type="checkbox"
                    checked={settings.fhs}
                    onChange={(e) => setSettings((s) => ({ ...s, fhs: e.target.checked }))}
                  />
                  FHS（フローティングハイスピード）
                </label>
                <span className="panel-sub" style={{ marginLeft: 12 }}>
                  E1+鍵盤のHS変化幅:
                </span>
                {([0.5, 0.25] as const).map((step) => (
                  <button
                    key={step}
                    className={`pill ${settings.hsStep === step ? 'active' : ''}`}
                    style={{ padding: '3px 9px', fontSize: 12 }}
                    onClick={() => setSettings((s) => ({ ...s, hsStep: step }))}
                  >
                    ±{step.toFixed(2)}
                  </button>
                ))}
              </div>

              <div className="controls-grid">
                <div className="field">
                  <div className="field-head">
                    <span>基準緑数字 (GREEN)</span>
                    <span className="field-val">{settings.greenNumber}</span>
                  </div>
                  <input
                    type="range"
                    min={150}
                    max={600}
                    step={1}
                    value={settings.greenNumber}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, greenNumber: Number(e.target.value) }))
                    }
                  />
                </div>

                <div className="field">
                  <div className="field-head">
                    <label className="toggle-chip">
                      <input
                        type="checkbox"
                        checked={settings.suddenEnabled}
                        onChange={(e) => updateWhiteCover({ suddenEnabled: e.target.checked })}
                      />
                      SUDDEN+
                    </label>
                    <span className="field-val">{settings.suddenPlus}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={800}
                    step={5}
                    value={settings.suddenPlus}
                    onChange={(e) => updateWhiteCover({ suddenPlus: Number(e.target.value) })}
                  />
                </div>

                <div className="field">
                  <div className="field-head">
                    <span>LIFT</span>
                    <span className="field-val">{settings.lift}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={500}
                    step={5}
                    value={settings.lift}
                    onChange={(e) => updateWhiteCover({ lift: Number(e.target.value) })}
                  />
                </div>

                <div className="field">
                  <div className="field-head">
                    <span>キービームの長さ</span>
                    <span className="field-val">
                      {settings.keyBeamLength === 0 ? 'OFF' : `${settings.keyBeamLength}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={settings.keyBeamLength}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, keyBeamLength: Number(e.target.value) }))
                    }
                  />
                </div>

                <div className="field">
                  <div className="field-head">
                    <span>スタート準備時間（ワンテンポ）</span>
                    <span className="field-val">{settings.startDelaySec.toFixed(1)} 秒</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={4}
                    step={0.5}
                    value={settings.startDelaySec}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, startDelaySec: Number(e.target.value) }))
                    }
                  />
                </div>

                <div className="field">
                  <div className="field-head">
                    <span>レーン横幅（境界ドラッグでも可）</span>
                    <span className="field-val">{settings.laneWidth} px</span>
                  </div>
                  <input
                    type="range"
                    min={220}
                    max={640}
                    step={4}
                    value={settings.laneWidth}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, laneWidth: Number(e.target.value) }))
                    }
                  />
                </div>
              </div>
            </div>
          </details>

          {/* 5. 折りたたみ：サウンド設定 */}
          <details className="accordion">
            <summary className="accordion-summary">
              <span>サウンド設定（ノーツ音 / 皿音 / カスタム読込）</span>
              <span className="accordion-meta">
                ノーツ:{settings.keySoundEnabled ? 'ON' : 'OFF'} / 皿:
                {settings.scratchSoundEnabled ? 'ON' : 'OFF'} / 音量:
                {Math.round(settings.handclapVolume * 100)}%
                <span className="accordion-chevron">▼</span>
              </span>
            </summary>
            <div className="accordion-body">
              <div className="sound-row">
                <label className="toggle-chip">
                  <input
                    type="checkbox"
                    checked={settings.keySoundEnabled}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, keySoundEnabled: e.target.checked }))
                    }
                  />
                  ノーツ音
                </label>
                <div className="inline-row">
                  <select
                    className="select-input"
                    value={settings.keySoundPreset}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        keySoundPreset: e.target.value as KeySoundPreset,
                      }))
                    }
                  >
                    <option value="light-click">軽めクリック</option>
                    <option value="crisp-clap">ハンドクラップ</option>
                    <option value="wood-tick">木音ティック</option>
                    {customKeyFileName && (
                      <option value="custom">カスタム: {customKeyFileName}</option>
                    )}
                  </select>
                  <label className="btn btn-sm file-btn">
                    読込
                    <input
                      type="file"
                      accept="audio/*"
                      onChange={(e) => void handleImportAudio('key', e)}
                    />
                  </label>
                  <button
                    className="btn btn-sm"
                    onClick={() => audioRef.current?.playPreview('key')}
                  >
                    試聴
                  </button>
                </div>
              </div>

              <div className="sound-row">
                <label className="toggle-chip">
                  <input
                    type="checkbox"
                    checked={settings.scratchSoundEnabled}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, scratchSoundEnabled: e.target.checked }))
                    }
                  />
                  皿音
                </label>
                <div className="inline-row">
                  <select
                    className="select-input"
                    value={settings.scratchSoundPreset}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        scratchSoundPreset: e.target.value as ScratchSoundPreset,
                      }))
                    }
                  >
                    <option value="deep-perc">低めパーカッション</option>
                    <option value="vinyl-zip">スクラッチ風ジップ</option>
                    <option value="low-thud">低音アタック</option>
                    {customScratchFileName && (
                      <option value="custom">カスタム: {customScratchFileName}</option>
                    )}
                  </select>
                  <label className="btn btn-sm file-btn">
                    読込
                    <input
                      type="file"
                      accept="audio/*"
                      onChange={(e) => void handleImportAudio('scratch', e)}
                    />
                  </label>
                  <button
                    className="btn btn-sm"
                    onClick={() => audioRef.current?.playPreview('scratch')}
                  >
                    試聴
                  </button>
                </div>
              </div>

              {audioError && <div className="error-text">{audioError}</div>}

              <div className="controls-grid" style={{ marginTop: 10 }}>
                <div className="field">
                  <div className="field-head">
                    <span>全体音量</span>
                    <span className="field-val">{Math.round(settings.handclapVolume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.handclapVolume}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, handclapVolume: Number(e.target.value) }))
                    }
                  />
                </div>

                <div className="field">
                  <div className="field-head">
                    <span>音声オフセット補正</span>
                    <span className="field-val">
                      {settings.audioOffsetMs >= 0
                        ? `+${settings.audioOffsetMs}`
                        : settings.audioOffsetMs}{' '}
                      ms
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-100}
                    max={100}
                    step={1}
                    value={settings.audioOffsetMs}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, audioOffsetMs: Number(e.target.value) }))
                    }
                  />
                </div>
              </div>
            </div>
          </details>
        </section>
      </main>

      <footer className="controller-bar">
        <div className="controller-status">
          <span className={`status-dot ${connectedGamepad ? 'connected' : ''}`} />
          <span>
            Controller:{' '}
            <strong>
              {connectedGamepad ?? '未接続（PHOENIXWAN接続後に任意のボタンを押すと自動認識）'}
            </strong>
          </span>
          <button
            className="btn btn-sm"
            style={{ marginLeft: 6 }}
            onClick={() => setShowControllerModal(true)}
          >
            ボタン設定 / 調整
          </button>
        </div>

        <div className="shortcut-chips">
          <span>
            <span className="kbd">E1連打</span>SUD+切替
          </span>
          <span>
            <span className="kbd">E1+皿</span>SUD+/LIFT
          </span>
          <span>
            <span className="kbd">E1+黒/白鍵</span>HS ±{settings.hsStep.toFixed(2)}
          </span>
          <span>
            <span className="kbd">E1/E4+E2</span>FHS切替
          </span>
          <span>
            <span className="kbd">E3</span>再生/停止
          </span>
        </div>
      </footer>

      {showControllerModal && (
        <ControllerModal
          mapping={mapping}
          snapshot={debugSnapshot}
          captureTarget={captureTarget}
          onStartCapture={(target) => {
            setCaptureTarget(target);
            controllerRef.current?.startCapture(target);
          }}
          onCancelCapture={() => {
            setCaptureTarget(null);
            controllerRef.current?.startCapture(null);
          }}
          onUpdateMapping={(next) => setMapping(next)}
          onResetDefault={() =>
            setMapping({
              ...DEFAULT_CONTROLLER_MAPPING,
              keys: [...DEFAULT_CONTROLLER_MAPPING.keys],
            })
          }
          onClose={() => {
            setCaptureTarget(null);
            controllerRef.current?.startCapture(null);
            setShowControllerModal(false);
          }}
        />
      )}
    </div>
  );
}