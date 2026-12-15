import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import './App.css';
import { HandclapEngine } from './engine/audio';
import { beatToMs, generateChart } from './engine/generator';
import { randomSeed } from './engine/prng';
import { computeEffectiveWhite, computeHiSpeed, renderPlayfield } from './engine/renderer';
import type { ChartMode, GeneratorConfig, PlaySettings } from './engine/types';

const MODE_LABELS: { id: ChartMode; label: string }[] = [
  { id: 'randa', label: '16分乱打' },
  { id: 'stairs', label: '階段' },
  { id: 'gachi', label: 'ガチ押し' },
  { id: 'sran', label: 'S乱・縦連対策' },
];

const MEASURE_PRESETS = [16, 32, 64, 128, 256, 512, 1024];
const DEFAULT_LANE_WIDTH = 360;

export default function App() {
  const [genConfig, setGenConfig] = useState<GeneratorConfig>({
    mode: 'randa',
    bpm: 180,
    density: 18,
    measures: 32,
    sranGuardMs: 60,
    scratchRate: 0.1,
    cnEnabled: false,
    cnRate: 0.08,
    seed: 1234567,
    stairsDivision: 16,
    stairsTurn: true,
    stairsRandomize: false,
    gachiSran: false,
  });

  const [settings, setSettings] = useState<PlaySettings>({
    side: '1P',
    laneWidth: DEFAULT_LANE_WIDTH,
    startDelaySec: 1.5,
    greenNumber: 280,
    suddenPlus: 250,
    suddenEnabled: true,
    lift: 100,
    fhs: true,
    handclapEnabled: true,
    handclapVolume: 0.75,
    audioOffsetMs: 0,
  });

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentMeasure, setCurrentMeasure] = useState(0);
  const [isResizing, setIsResizing] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HandclapEngine | null>(null);
  if (!audioRef.current) {
    audioRef.current = new HandclapEngine();
  }

  const chart = useMemo(() => generateChart(genConfig), [genConfig]);

  useEffect(() => {
    audioRef.current?.updateAudioConfig(
      settings.handclapEnabled,
      settings.handclapVolume,
      settings.audioOffsetMs
    );
  }, [settings.handclapEnabled, settings.handclapVolume, settings.audioOffsetMs]);

  useEffect(() => {
    audioRef.current?.reset();
    setIsPlaying(false);
    setCurrentMeasure(0);
  }, [chart]);

  const chartRef = useRef(chart);
  chartRef.current = chart;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  // 高フレームレート描画ループ
  useEffect(() => {
    let rafId = 0;
    let lastShownMeasure = -1;

    const frame = () => {
      const canvas = canvasRef.current;
      const engine = audioRef.current;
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
          const nowMs = engine.getCurrentTimeMs();
          const countdownMs = engine.getCountdownMs();
          const currentChart = chartRef.current;

          if (engine.isPlaying() && nowMs >= currentChart.totalDurationMs) {
            engine.reset();
            setIsPlaying(false);
          }

          renderPlayfield(
            ctx,
            rect.width,
            rect.height,
            currentChart,
            settingsRef.current,
            nowMs,
            countdownMs
          );

          const leadInMs = beatToMs(currentChart.leadInBeats, currentChart.config.bpm);
          const msPerMeasure = beatToMs(4, currentChart.config.bpm);
          const m = Math.floor((nowMs - leadInMs) / msPerMeasure) + 1;
          const clampedM = Math.max(0, Math.min(currentChart.config.measures, m));
          if (clampedM !== lastShownMeasure) {
            lastShownMeasure = clampedM;
            setCurrentMeasure(clampedM);
          }
        }
      }
      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const togglePlay = () => {
    const engine = audioRef.current;
    if (!engine) return;
    if (engine.isPlaying()) {
      engine.pause();
      setIsPlaying(false);
    } else {
      const curMs = engine.getCurrentTimeMs();
      const startMs = curMs >= chartRef.current.totalDurationMs || curMs < 0 ? 0 : curMs;
      const preRollMs = Math.round(settingsRef.current.startDelaySec * 1000);
      engine.start(chartRef.current.notes, startMs, preRollMs);
      setIsPlaying(true);
    }
  };

  // Spaceキーで再生・一時停止
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !(e.target instanceof HTMLInputElement)) {
        e.preventDefault();
        togglePlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleReset = () => {
    audioRef.current?.reset();
    setIsPlaying(false);
    setCurrentMeasure(0);
  };

  const jumpToMeasure = (measureIndexZeroBased: number) => {
    const targetMs = beatToMs(chart.leadInBeats + measureIndexZeroBased * 4, chart.config.bpm);
    audioRef.current?.seek(targetMs, chart.notes);
    setCurrentMeasure(measureIndexZeroBased + 1);
  };

  // マウスドラッグでレーン横幅をリアルタイム調整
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

  const updateWhiteCover = (
    patch: Partial<Pick<PlaySettings, 'suddenPlus' | 'suddenEnabled' | 'lift'>>
  ) => {
    setSettings((prev) => {
      const oldW = computeEffectiveWhite(prev);
      const oldHs = computeHiSpeed(genConfig.bpm, prev.greenNumber, oldW);

      const next: PlaySettings = { ...prev, ...patch };
      if (next.suddenPlus + next.lift > 950) {
        if (patch.suddenPlus !== undefined) {
          next.suddenPlus = Math.max(0, 950 - next.lift);
        } else if (patch.lift !== undefined) {
          next.lift = Math.max(0, 950 - next.suddenPlus);
        }
      }

      if (!next.fhs) {
        const newW = computeEffectiveWhite(next);
        const newG = Math.round((174.75 * (1000 - newW)) / (genConfig.bpm * oldHs));
        next.greenNumber = Math.max(100, Math.min(999, newG));
      }
      return next;
    });
  };

  const effectiveWhite = computeEffectiveWhite(settings);
  const hiSpeed = computeHiSpeed(genConfig.bpm, settings.greenNumber, effectiveWhite);
  const maxMeasureNotes = Math.max(1, ...chart.measureStats.map((s) => s.total));

  return (
    <div className={`app-shell ${isResizing ? 'resizing' : ''}`}>
      <header className="topbar">
        <div className="topbar-title">
          <span>IIDX Shadow Trainer</span>
          <span className="badge">Phase 1 MVP</span>
        </div>
        <div className="topbar-actions">
          <button
            className="btn"
            onClick={() =>
              setSettings((s) => ({ ...s, side: s.side === '1P' ? '2P' : '1P' }))
            }
          >
            サイド切替: {settings.side}（{settings.side === '1P' ? '左レーン・左皿' : '右レーン・右皿'}）
          </button>
          <button className="btn btn-primary" onClick={togglePlay}>
            {isPlaying ? '一時停止 (Space)' : '再生スタート (Space)'}
          </button>
          <button className="btn btn-danger" onClick={handleReset}>
            先頭へ戻す
          </button>
        </div>
      </header>

      <main className={`workspace ${settings.side === '2P' ? 'side-2p' : ''}`}>
        {/* プレイレーン領域（1Pは左、2Pは右へ配置） */}
        <section className="play-section">
          <div className="hud-column">
            <div className="hud-box">
              <div className="hud-label">BPM</div>
              <div className="hud-value bpm">{genConfig.bpm}</div>
            </div>
            <div className="hud-box">
              <div className="hud-label">GREEN</div>
              <div className="hud-value green">{settings.greenNumber}</div>
            </div>
            <div className="hud-box">
              <div className="hud-label">WHITE</div>
              <div className="hud-value white">{effectiveWhite}</div>
            </div>
            <div className="hud-box">
              <div className="hud-label">HI-SPEED</div>
              <div className="hud-value hs">{hiSpeed.toFixed(2)}</div>
            </div>
            <div className="hud-box">
              <div className="hud-label">MEASURE</div>
              <div className="hud-value small">
                {currentMeasure} / {chart.config.measures}
              </div>
              <div className="hud-label" style={{ marginTop: 8 }}>
                TOTAL NOTES
              </div>
              <div className="hud-value small">{chart.notes.length}</div>
              <div className="hud-label" style={{ marginTop: 8 }}>
                LANE WIDTH
              </div>
              <div className="hud-value small">{settings.laneWidth}px</div>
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

        {/* 棒グラフ + ジェネレーター + プレイ設定 */}
        <section className="control-section">
          <div className="panel">
            <div className="panel-header">
              <h2 className="panel-title">小節別ノーツ分布（クリックでその小節へジャンプ）</h2>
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
                {chart.measureStats.map((stat, idx) => {
                  const totalPct = (stat.total / maxMeasureNotes) * 100;
                  const normalPct = stat.total ? (stat.normal / stat.total) * totalPct : 0;
                  const cnPct = stat.total ? (stat.cn / stat.total) * totalPct : 0;
                  const scratchPct = stat.total ? (stat.scratch / stat.total) * totalPct : 0;
                  return (
                    <div
                      key={stat.measure}
                      className={`hist-bar-col ${currentMeasure === stat.measure ? 'current' : ''}`}
                      title={`#${stat.measure}小節: 合計${stat.total} (通常${stat.normal} / CN${stat.cn} / 皿${stat.scratch})`}
                      onClick={() => jumpToMeasure(idx)}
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

          <div className="panel">
            <div className="panel-header">
              <h2 className="panel-title">自動譜面生成エンジン</h2>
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
                  新しい譜面を生成
                </button>
              </div>
            </div>

            <div className="mode-pills">
              {MODE_LABELS.map((m) => (
                <button
                  key={m.id}
                  className={`pill ${genConfig.mode === m.id ? 'active' : ''}`}
                  onClick={() => setGenConfig((c) => ({ ...c, mode: m.id }))}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="controls-grid">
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
                  <span>生成小節数（最大1024）</span>
                  <span className="field-val">{genConfig.measures} 小節</span>
                </div>
                <div className="inline-row">
                  <input
                    type="number"
                    className="num-input"
                    min={4}
                    max={1024}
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
                      style={{ padding: '4px 8px', fontSize: 11 }}
                      onClick={() => setGenConfig((c) => ({ ...c, measures: m }))}
                    >
                      {m}
                    </button>
                  ))}
                </div>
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

            {genConfig.mode === 'stairs' && (
              <div className="sub-options">
                <span className="panel-sub">階段オプション:</span>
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
                  折り返しあり
                </label>
                <label className="toggle-chip">
                  <input
                    type="checkbox"
                    checked={genConfig.stairsRandomize}
                    onChange={(e) =>
                      setGenConfig((c) => ({ ...c, stairsRandomize: e.target.checked }))
                    }
                  />
                  ランダムに崩す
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
                  S乱要素（縦連の混入）を ON にする
                </label>
              </div>
            )}
          </div>

          <div className="two-col-panels">
            <div className="panel">
              <div className="panel-header">
                <h2 className="panel-title">緑数字・白数字・レーン幅設定</h2>
                <label className="toggle-chip">
                  <input
                    type="checkbox"
                    checked={settings.fhs}
                    onChange={(e) => setSettings((s) => ({ ...s, fhs: e.target.checked }))}
                  />
                  FHS
                </label>
              </div>

              <div className="field" style={{ marginBottom: 10 }}>
                <div className="field-head">
                  <span>緑数字 (GREEN)</span>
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

              <div className="field" style={{ marginBottom: 10 }}>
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

              <div className="field" style={{ marginBottom: 10 }}>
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
            </div>

            <div className="panel">
              <div className="panel-header">
                <h2 className="panel-title">音声・ハンドクラップ設定</h2>
                <label className="toggle-chip">
                  <input
                    type="checkbox"
                    checked={settings.handclapEnabled}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, handclapEnabled: e.target.checked }))
                    }
                  />
                  クラップ ON
                </label>
              </div>

              <div className="field" style={{ marginBottom: 10 }}>
                <div className="field-head">
                  <span>クラップ音量</span>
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

              <div className="field" style={{ marginBottom: 12 }}>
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

              <div className="inline-row">
                <button
                  className="btn btn-sm"
                  onClick={() => audioRef.current?.playPreview('key')}
                >
                  鍵盤音テスト（軽め）
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => audioRef.current?.playPreview('scratch')}
                >
                  皿音テスト（低め・別音）
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}