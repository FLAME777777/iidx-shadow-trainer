import { FrameLog } from '../engine/frameLog';
import { generateChart } from '../engine/generator';
import { JudgeEngine } from '../engine/judge';
import { computeEffectiveWhite, renderPlayfield, startHiSpeed } from '../engine/renderer';
import { DEFAULT_GENERATOR_CONFIG, DEFAULT_PLAY_SETTINGS } from '../engine/share';
import { baseHeightAt, fitFrame, playContext } from '../frameFit';
import { createBrowserHost } from './browserHost';
import type { Host, SoundMode } from './host';
import { createNativeHost, saveReport } from './nativeHost';
import { tone } from './sampleTones';

/**
 * PC版の試作。今の描画と判定をそのまま使い、入力と音だけを入れ替えて、遅れとコマ落ちを測る。
 * ?mode=exclusive|sharedLow|shared&measures=小節数&quiet=1（拍の音を鳴らさない）&direct=0（比べるために、合成を通して描く）
 */
const query = new URLSearchParams(location.search);
const inApp = '__TAURI_INTERNALS__' in window;
const host: Host = inApp ? createNativeHost() : createBrowserHost();
const canvas = document.querySelector<HTMLCanvasElement>('#lane')!;
const panel = document.querySelector<HTMLElement>('#panel')!;
document.body.style.cssText = 'margin:0;background:#0b0f17;color:#e2e8f0;font:14px/1.7 system-ui;display:flex;height:100vh;overflow:hidden';
canvas.style.cssText = 'height:100vh;flex:none';
panel.style.cssText = 'padding:24px;overflow:auto;flex:1';

/** 打鍵で白くする四角。画面の取り込みで見つけやすいように、レーンと同じ絵の中に描く */
const FLASH = { x: 0, y: 0, size: 64 };
const LEAD_MS = 2000;
const BGM = 100;
const SCHEDULE_AHEAD_MS = 300;

const settings = { ...DEFAULT_PLAY_SETTINGS, judgePositionPct: 38 };
const LONG_MEASURES = 404; // 約10分
const chartOf = (measures: number) => generateChart({ ...DEFAULT_GENERATOR_CONFIG, level: 12, density: 16, measures });
let chart = chartOf(Number(query.get('measures') ?? 32));
const judge = new JudgeEngine();
const frames = new FrameLog();
const held = new Array<boolean>(8).fill(false);
const arrivals: number[] = [];
const long = document.createElement('input');
long.type = 'checkbox';
let startHeardMs: number | null = null;
let nextBeat = 0;
let description = '';
let saved = '';

const percentile = (values: readonly number[], q: number): number => [...values].sort((a, b) => a - b)[Math.round((values.length - 1) * q)] ?? NaN;
const spread = (values: readonly number[]): string => (values.length === 0 ? '—' : `中央 ${percentile(values, 0.5).toFixed(1)} / 90% ${percentile(values, 0.9).toFixed(1)} ms（${values.length}回）`);
const chartMsAt = (nowMs: number): number | null => {
  const heard = host.heardMs(nowMs);
  return heard === null || startHeardMs === null ? null : heard - startHeardMs;
};

async function open(mode: SoundMode): Promise<void> {
  const info = await host.open(mode, ({ lane, down, atMs, arrivedMs }) => {
    held[lane] = down;
    if (down) arrivals.push(arrivedMs - atMs);
    const chartMs = chartMsAt(atMs);
    if (chartMs !== null && chartMs > 0) judge.handleInput(lane, down ? 'press' : 'release', chartMs, atMs);
  });
  description = info.description;
  for (let lane = 0; lane < 8; lane++) await host.load(lane, tone(info.rate, lane === 0 ? 180 : 520 + lane * 90, 0.12, 0.35));
  await host.load(BGM, tone(info.rate, 1500, 0.04, 0.12));
  await host.setLaneSounds([0, 1, 2, 3, 4, 5, 6, 7], 1);
}

function start(): void {
  const heard = host.heardMs(performance.now());
  if (heard === null) return;
  host.stop();
  if (long.checked) chart = chartOf(LONG_MEASURES);
  judge.reset(chart.notes, 'normal');
  frames.reset();
  arrivals.length = 0;
  nextBeat = 0;
  saved = '';
  startHeardMs = heard + LEAD_MS;
}

const report = () => {
  const { pressToSoundMs, glitches } = host.stats();
  return { host: host.name, query: location.search, sound: description, userAgent: navigator.userAgent, screen: `${screen.width}x${screen.height}@${devicePixelRatio}`, pressToSoundMs, glitches, arrivals: [...arrivals], frames: frames.report() };
};

function finish(): void {
  startHeardMs = null;
  const text = JSON.stringify(report(), null, 1);
  saved = '保存中';
  void (inApp ? saveReport(text) : Promise.resolve('（ブラウザでは保存しない）')).then((path) => (saved = path));
  again.hidden = false;
}

let shownAt = 0;
function frame(nowMs: number): void {
  requestAnimationFrame(frame);
  const began = performance.now();
  // レーンの幅と判定ラインの高さは、窓の大きさから Web 版と同じ割合で決める
  const fit = fitFrame(window.innerWidth, window.innerHeight);
  canvas.style.width = `${fit.laneWidth}px`;
  canvas.style.marginLeft = `${fit.edge}px`;
  const box = canvas.getBoundingClientRect();
  const [w, h] = [Math.floor(box.width * devicePixelRatio), Math.floor(box.height * devicePixelRatio)];
  if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
  const ctx = query.get('direct') === '0' ? canvas.getContext('2d')! : playContext(canvas)!;
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  const chartMs = chartMsAt(began);
  if (chartMs !== null) {
    const beatMs = 60_000 / chart.referenceBpm;
    // 曲の代わりの拍。先に予約して、画面が遅れてもずれないようにする
    for (; nextBeat * beatMs < Math.min(chartMs + SCHEDULE_AHEAD_MS, chart.totalDurationMs); nextBeat++) if (!query.has('quiet')) host.playAt(BGM, 1, startHeardMs! + nextBeat * beatMs);
    judge.update(chartMs, nowMs);
  }
  renderPlayfield(ctx, box.width, box.height, chart, settings, startHiSpeed(chart, 1, settings.greenNumber, computeEffectiveWhite(settings)), chartMs ?? 0, 1, 0, held, null, null, judge.getSnapshot(), null, nowMs, null, baseHeightAt(box.bottom, box.height, window.innerHeight));
  ctx.fillStyle = held.some(Boolean) ? '#ffffff' : '#000000';
  ctx.fillRect(FLASH.x, FLASH.y, FLASH.size, FLASH.size);
  if (chartMs !== null) {
    if (chartMs > 0) frames.frame(nowMs, chartMs, 1, performance.now() - began);
    if (chartMs > chart.totalDurationMs) finish();
  }
  if (nowMs - shownAt > 500) {
    shownAt = nowMs;
    show();
  }
}

const info = document.createElement('div');
function show(): void {
  const { pressToSoundMs, glitches } = host.stats();
  const f = frames.report();
  const s = judge.getSnapshot();
  info.innerText = [
    host.name,
    `音: ${description || '未開始'}`,
    `打鍵→音が機器から出るまで（見積もり）: ${spread(pressToSoundMs)}`,
    `打鍵→画面側に届くまで: ${spread(arrivals)}`,
    `音の途切れ: ${glitches} 回`,
    f ? `画面: ${f.hz}Hz ${f.frames}コマ 乱れ ${f.hitchCount} 回（${((f.hitchCount / f.frames) * 100).toFixed(3)}%） 最長 ${f.worstGapMs}ms 処理 最大 ${f.maxWorkMs}ms` : '画面: —',
    `EX ${s.exScore}`,
    saved && `記録: ${saved}`,
  ].filter(Boolean).join('\n');
}

const guide = document.createElement('p');
guide.textContent = 'Z S X D C F V＝1〜7鍵、左Shift＝皿。コントローラーは PC版だけで使えます。音の出し方を選ぶと始まります。';
panel.append(guide);
const longLabel = document.createElement('label');
longLabel.append(long, ' 10分間つづける（コマ落ちを確かめるとき）');
const again = document.createElement('button');
again.textContent = 'もう一度';
again.hidden = true;
again.onclick = () => {
  again.hidden = true;
  start();
};
panel.append(longLabel);
const begin = async (mode: SoundMode) => {
  for (const b of panel.querySelectorAll('button')) b.disabled = b !== again;
  try {
    await open(mode);
    // 時計の位置が決まるのを待つ
    window.setTimeout(start, 600);
    show();
  } catch (e) {
    description = `開けませんでした: ${String(e)}`;
    show();
  }
};
const modes: [SoundMode, string][] = inApp ? [['exclusive', '排他（いちばん速い。ほかの音は止まる）'], ['sharedLow', '共有・小さい刻み'], ['shared', '共有・ふつう']] : [['shared', '始める']];
for (const [mode, label] of modes) {
  const button = document.createElement('button');
  button.textContent = label;
  button.style.cssText = 'display:block;margin:8px 0;padding:8px 16px;font:inherit';
  button.onclick = () => void begin(mode);
  panel.append(button);
}
panel.append(info, again);
requestAnimationFrame(frame);
const auto = query.get('mode');
if (auto) void begin(auto as SoundMode);
