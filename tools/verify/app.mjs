/** 自動検証のために、PC版を画面の外で、本物の記録と別の場所を使って開く */
import { spawn } from 'node:child_process';
import path from 'node:path';

process.setMaxListeners(0);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const EXE = process.env.APP_EXE ?? 'desktop/target/release/shadow-trainer.exe';

export async function openApp(data, { port = 9480 + Math.floor(Math.random() * 400), aside = true, args = [] } = {}) {
  const env = { ...process.env, SHADOW_TRAINER_DATA: path.resolve(data), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --autoplay-policy=no-user-gesture-required` };
  if (aside) env.SHADOW_TRAINER_ASIDE = '1';
  const app = spawn(EXE, args, { env, stdio: 'ignore' });
  const exited = new Promise((r) => app.on('exit', r));
  process.on('exit', () => app.kill());
  let page;
  for (let i = 0; i < 100 && !page; i++) {
    await sleep(100);
    try {
      page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page');
    } catch {
      // まだ開いていない
    }
  }
  if (!page) throw new Error('PC版が開かない');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const waiting = new Map();
  const errors = [];
  ws.onmessage = (e) => {
    const d = JSON.parse(e.data);
    if (d.id) waiting.get(d.id)?.(d.result ?? d.error);
    else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((r) => (waiting.set(++id, r), ws.send(JSON.stringify({ id, method, params }))));
  await send('Runtime.enable');
  /** 画面の中で動かす。invoke と sleep が使える */
  const run = async (code) => {
    let r;
    // 開いた直後は、画面が入れ替わって答えが返らないことがある
    for (let i = 0; i < 20 && !r?.result; i++) {
      if (i > 0) await sleep(100);
      r = await send('Runtime.evaluate', { expression: `(async()=>{const invoke=(...a)=>window.__TAURI_INTERNALS__.invoke(...a);const sleep=ms=>new Promise(r=>setTimeout(r,ms));${code}})()`, returnByValue: true, awaitPromise: true, userGesture: true });
    }
    if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r?.result.value;
  };
  const ready = async () => {
    for (let i = 0; i < 100; i++) {
      if (await run(`return document.querySelector('button')!==null`)) return;
      await sleep(50);
    }
    throw new Error('画面が出ない');
  };
  return { app, exited, run, ready, send, errors, close: async () => (ws.close(), app.kill(), await exited) };
}
