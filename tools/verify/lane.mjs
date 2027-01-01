/**
 * VIEW-001・VIEW-002 の自動検証。画面を実際に描かせ、レーンの幅・位置・判定ライン・鍵の比を画素から測る。
 *   npm run build && npx vite preview --port 4173
 *   node tools/verify/lane.mjs http://localhost:4173/iidx-shadow-trainer/ [画面写しの保存先]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [url, shots] = process.argv.slice(2);
const CHROME = process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const WIDE = [[1280, 720], [1920, 1080], [2560, 1440], [2560, 1080]];
const SHAPES = [[1440, 1080], [1000, 1000], [480, 480], [1080, 1920], [480, 960]];
/** docs/references.md の「レーンの実測」。横は 16:9 の画面の幅、縦は画面の高さに対する % */
const SPEC = {
  ac: { left: 3.9, width: 22.55, bottom: 66.67, keys: [54, 42, 92] },
  beatoraja: { left: 2.8, width: 26.7, bottom: 79.0, keys: [63, 51, 111] },
  lr2: { left: 3.8, width: 29.4, bottom: 64.1, keys: [61, 47, 103] },
};
const LIMIT = 0.5;
if (!process.env.PRESET) {
  // プリセットごとに別のブラウザで、同時に測る
  const codes = await Promise.all(Object.keys(SPEC).map((PRESET) => new Promise((r) => spawn(process.execPath, process.argv.slice(1), { stdio: 'inherit', env: { ...process.env, PRESET } }).on('exit', r))));
  process.exit(codes.some(Boolean) ? 1 : 0);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'lane-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--mute-audio', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
const portFile = path.join(profile, 'DevToolsActivePort');
while (!fs.existsSync(portFile)) await sleep(100);
await sleep(200);
const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const waiting = new Map();
ws.onmessage = (e) => { const d = JSON.parse(e.data); waiting.get(d.id)?.(d.result); };
const send = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const run = async (f, ...args) => {
  const r = await send('Runtime.evaluate', { expression: `(${f})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description);
  return r.result.value;
};

/** 画面の中で動く。判定ラインの赤と、鍵の境目の線を探す */
const measure = () => {
  const canvas = document.querySelector('.playfield-canvas');
  const box = canvas.getBoundingClientRect();
  const { width: w, height: h } = canvas;
  const px = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  const red = (x, y) => { const i = (y * w + x) * 4; return px[i] > 180 && px[i + 1] < 110 && px[i + 2] < 120; };
  let left = -1; let right = -1; let bottom = -1;
  for (let y = h - 1; y > h / 3 && bottom < 0; y--) {
    let run0 = -1; let best = 0;
    for (let x = 0; x <= w; x++) {
      if (x < w && red(x, y)) { if (run0 < 0) run0 = x; continue; }
      if (run0 >= 0 && x - run0 > best) { best = x - run0; left = run0; right = x; }
      run0 = -1;
    }
    if (best > w * 0.5) bottom = y + 1;
  }
  // 何も流れていない高さの明るさを縦に平均し、隣より明るい列を境目とする
  const sum = [];
  for (let x = 0; x < w; x++) {
    const v = [];
    for (let y = Math.floor(bottom * 0.1); y < bottom * 0.6; y += 3) { const i = (y * w + x) * 4; v.push(px[i] + px[i + 1] + px[i + 2]); }
    v.sort((a, b) => a - b);
    sum.push(v[v.length >> 1]);
  }
  const lines = [];
  for (let x = left + 3; x < right - 3; x++) if (sum[x] > sum[x - 2] + 12 && sum[x] > sum[x + 2] + 12 && sum[x] >= sum[x - 1] && sum[x] > sum[x + 1]) lines.push(x + 0.5);
  const k = w / box.width;
  const overlaps = [];
  const boxes = [...document.querySelectorAll('.hud-box, .gauge-below, .score-pace, .play-side, .play-top, .canvas-frame')].map((el) => [el.className, el.getBoundingClientRect()]).filter(([, r]) => r.width && r.height);
  for (const [i, [a, p]] of boxes.entries()) for (const [b, q] of boxes.slice(i + 1)) if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) overlaps.push(`${a}×${b}`);
  const cut = boxes.filter(([, r]) => r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight + 1).map(([name]) => name);
  return { left: box.left + left / k, right: box.left + right / k, top: box.top, bottom: box.top + bottom / k, lines: [left, ...lines, right].map((x) => x / k), overlaps, cut };
};
const click = (text) => { const b = [...document.querySelectorAll('button')].find((el) => el.innerText.trim().startsWith(text)); b?.click(); return Boolean(b); };
const press = (code) => { for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true })); };
const prepare = (lanePreset, side) => {
  const key = Object.keys(localStorage).find((k) => k.endsWith('play-settings-v1'));
  const s = JSON.parse(localStorage.getItem(key));
  localStorage.setItem(key, JSON.stringify({ ...s, lanePreset, side, lift: 0, suddenEnabled: false, greenNumber: 800 }));
};

await send('Page.enable');
await send('Page.navigate', { url });
await sleep(1500);
let failed = 0;
for (const [preset, spec] of [[process.env.PRESET, SPEC[process.env.PRESET]]]) {
  for (const side of ['1P', '2P']) {
    await run(prepare, preset, side);
    await send('Page.reload');
    await sleep(1000);
    await run(click, 'あとで決める');
    await sleep(150);
    // タイトルから、トレーニング → 自動生成 → この譜面で練習する
    for (const code of ['Enter', 'ArrowDown', 'Enter', 'Enter', 'Enter']) {
      await run(press, code);
      await sleep(250);
    }
    await sleep(600);
    for (const [w, h] of [...WIDE, ...SHAPES]) {
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
      await sleep(350);
      const m = await run(measure);
      const unit = (h * 16) / 9;
      const lane = m.right - m.left;
      const [white, blue, scratch] = spec.keys;
      const total = white * 4 + blue * 3 + scratch;
      const order = [scratch, white, blue, white, blue, white, blue, white];
      if (side === '2P') order.reverse();
      let at = 0;
      const wanted = [0, ...order.map((k) => (at += k) / total)];
      const got = m.lines.map((x) => (x - m.lines[0]) / lane);
      const keys = got.length === 9 ? Math.max(...got.map((x, i) => Math.abs(x - wanted[i]))) * 100 : Infinity;
      // 小さい窓では、1画素が 0.5% に近い。鍵の比だけは 2 画素まで許す
      const errors = { 鍵の比: keys };
      if (w >= h) {
        const edge = side === '1P' ? m.left - Math.max(0, (w - unit) / 2) : w - Math.max(0, (w - unit) / 2) - m.right;
        errors.左端 = (edge / unit) * 100 - spec.left;
        errors.幅 = (lane / unit) * 100 - spec.width;
        errors.判定ライン = (m.bottom / h) * 100 - spec.bottom;
      }
      const shape = ((spec.width / 100) * 16) / 9 / (spec.bottom / 100);
      errors.形 = (lane / (m.bottom - m.top) / shape - 1) * 100;
      const bad = Object.entries(errors).filter(([k, e]) => !(Math.abs(e) <= (k === '鍵の比' ? Math.max(LIMIT, 200 / lane) : LIMIT))).map(([k]) => k);
      if (m.overlaps.length) bad.push(`重なり ${m.overlaps}`);
      if (m.cut.length) bad.push(`はみ出し ${m.cut}`);
      failed += bad.length ? 1 : 0;
      console.log(`${bad.length ? '不合格' : '合格'} ${preset.padEnd(9)} ${side} ${`${w}×${h}`.padEnd(9)} ${Object.entries(errors).map(([k, e]) => `${k} ${e >= 0 ? '+' : ''}${e.toFixed(2)}`).join('  ')}${bad.length ? `  → ${bad.join('、')}` : ''}`);
      if (shots) fs.writeFileSync(path.join(shots, `${preset}-${side}-${w}x${h}.png`), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    }
  }
}
console.log(failed ? `${failed} 件が不合格` : `${process.env.PRESET} はすべて合格`);
ws.close();
chrome.kill();
await sleep(500);
fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
process.exit(failed ? 1 : 0);
