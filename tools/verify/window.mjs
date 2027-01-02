/** WIN-001 と AID-008 の自動検証。初回の全画面・F11・大きさと場所の記憶・窓の切り替え。画面の前面に窓を出すので、PC を使っていないときに流す。`switch` を付けると、窓の切り替えだけ */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openApp, sleep } from './app.mjs';
import { STEPS } from './steps.mjs';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'shadow-window-'));
const checks = [];
const check = (name, ok, seen) => (checks.push(ok), console.log(ok ? '合格' : '不合格', name, ok ? '' : JSON.stringify(seen)));
const file = path.join(data, 'window.json');
/** switch は窓の切り替えとアリーナだけ、arena はアリーナだけ */
const only = process.argv[2];
const session = async (work) => {
  const app = await openApp(data, { aside: false });
  await app.ready();
  await sleep(500);
  const look = () => app.run(`return {full:innerWidth*devicePixelRatio>=screen.width*devicePixelRatio-1&&innerHeight>=screen.height-1,w:Math.round(innerWidth*devicePixelRatio),h:Math.round(innerHeight*devicePixelRatio),x:screenX,y:screenY}`);
  const f11 = async () => {
    await app.run(`window.dispatchEvent(new KeyboardEvent('keydown',{code:'F11',bubbles:true,cancelable:true}))`);
    await sleep(700);
  };
  try {
    await work(look, f11, app);
  } catch (e) {
    check('最後まで進む', false, [String(e.message).slice(0, 300), app.errors.slice(0, 2)]);
  }
  // 書き終わった大きさと場所を残して閉じる
  void app.run(`await invoke('window_quit')`).catch(() => undefined);
  await Promise.race([app.exited, sleep(3000)]);
  app.app.kill();
  await sleep(500);
};
const LIB = `${STEPS}const failed=()=>document.querySelector('.stage-failed,.result-page')!==null;`;
/**
 * 窓を前面に出す・ほかの窓へ移る・最小化する。裏から起動した窓は、Windows が前面に出すのを止めるので、
 * 今の前面の窓の入力につないでから出す。答えは、終わった後に検証の窓が前面にあるか
 */
const windows = (pid, act) => new Promise((r) => {
  const code = `Add-Type 'using System;using System.Runtime.InteropServices;public class W{[DllImport("user32.dll")]public static extern bool ShowWindow(IntPtr h,int n);[DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();[DllImport("user32.dll")]public static extern bool SetForegroundWindow(IntPtr h);[DllImport("user32.dll")]public static extern bool BringWindowToTop(IntPtr h);[DllImport("user32.dll")]public static extern uint GetWindowThreadProcessId(IntPtr h,IntPtr p);[DllImport("user32.dll")]public static extern bool AttachThreadInput(uint a,uint b,bool on);[DllImport("kernel32.dll")]public static extern uint GetCurrentThreadId();public static void To(IntPtr h){uint me=GetCurrentThreadId(),now=GetWindowThreadProcessId(GetForegroundWindow(),IntPtr.Zero);AttachThreadInput(me,now,true);BringWindowToTop(h);SetForegroundWindow(h);AttachThreadInput(me,now,false);}}';$h=(Get-Process -Id ${pid}).MainWindowHandle;switch('${act}'){'show'{[void][W]::ShowWindow($h,9);[W]::To($h)}'other'{Add-Type -AssemblyName System.Windows.Forms;$f=New-Object Windows.Forms.Form;$f.Show();[W]::To($f.Handle);[Windows.Forms.Application]::DoEvents();Start-Sleep -Milliseconds 900}'minimize'{[void][W]::ShowWindow($h,6)}};Start-Sleep -Milliseconds 300;exit [int]([W]::GetForegroundWindow() -ne $h)`;
  spawn('powershell', ['-NoProfile', '-Command', code], { stdio: 'ignore' }).on('exit', (c) => r(c === 0));
});
/** 始める前に前面へ出し、曲の途中で窓を切り替える */
const switching = () => session(async (_look, _f11, app) => {
  for (const [act, name] of [['other', 'ほかの窓へ移る'], ['minimize', '最小化する']]) {
    check('検証の窓を前面に出せた（出せなければ、次の項目は確かめられない）', await windows(app.app.pid, 'show'));
    await app.run(`${LIB}if(!playing()){if(document.querySelector('.game')&&!document.querySelector('.playfield-canvas')){await plug('検証用');await training()}await key(1);await until(playing)}await sleep(4000)`);
    check('窓が前面にある間は、曲が続く', await app.run(`${LIB}return playing()&&!failed()`));
    await windows(app.app.pid, act);
    await sleep(700);
    const after = await app.run(`${LIB}return [playing(),failed()]`);
    check(`${name}と、曲が終わる`, !after[0] && after[1], after);
    await app.run(`${LIB}await until(()=>document.querySelector('.result-page'),20000);await sleep(1200);await key(1);await until(()=>!document.querySelector('.result-page'));await sleep(500)`);
  }
});
/** アリーナの対戦中。曲は止まらず、離れている間は見逃しになる（AID-008）。相手とサーバーは、この中で動かす */
const arena = async () => {
  const { runnerImport } = await import('vite');
  const load = async (file) => (await runnerImport(file)).module;
  const [{ startArenaServer }, { ArenaClient }] = await Promise.all(['./tools/arena/server.ts', './src/engine/arena/client.ts'].map(load));
  const songs = path.join(data, 'songs');
  fs.mkdirSync(songs);
  fs.writeFileSync(path.join(songs, 'verify.bms'), ['#PLAYER 1', '#TITLE VERIFY SONG', '#ARTIST NONE', '#BPM 150', '#PLAYLEVEL 5', '#RANK 3', '#TOTAL 200', ...Array.from({ length: 12 }, (_, i) => `#${String(i + 1).padStart(3, '0')}${['18', '19', '11', '12'][i % 4]}:01010101`)].join('\r\n'));
  fs.writeFileSync(path.join(data, 'song-folders.json'), JSON.stringify([{ id: 1, path: songs }]));
  const server = await startArenaServer(0, '127.0.0.1');
  const rival = new ArenaClient();
  const until = async (test) => { for (let i = 0; i < 200; i++) { const v = test(); if (v) return v; await sleep(100); } throw new Error(`こない: ${test}`); };
  const ROOM = `${LIB}const type=(e,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,v);e.dispatchEvent(new Event('input',{bubbles:true}))};const usable=k=>{const e=document.querySelector('[data-row='+k+']');return e&&!e.classList.contains('off')&&e};const enter=async t=>{await until(()=>all('.wheel-item').some(e=>e.innerText.includes(t)));await find(t);await key(1);await sleep(300)};const num=k=>Number(document.querySelector('.hud-column').innerText.match(new RegExp(k+':([0-9]+)'))?.[1]??0);const hit=()=>num('PG')+num('GR')+num('GD');`;
  try {
    await session(async (_look, _f11, app) => {
      const code = await app.run(`${ROOM}await plug('検証用');await open('対戦・大会','アリーナ');const boxes=await until(()=>{const b=all('.arena-info input');return b.length===2&&b});type(boxes[0],'A');type(boxes[1],'127.0.0.1:${server.port}');await sleep(100);document.activeElement.blur();await row('make');await key(1);const code=(await until(()=>document.querySelector('.arena-code'))).innerText;await row('song');await key(1);await until(()=>document.querySelector('.song-wheel'));await sleep(300);for(let i=0;i<4&&!all('.wheel-item').some(e=>e.innerText.includes('手元の譜面'));i++)await key(2);await enter('手元の譜面');await enter('VERIFY SONG');await until(()=>usable('ready'));return code`);
      rival.connect(`127.0.0.1:${server.port}`, code, 'B');
      await until(() => rival.baseChart());
      rival.ready(true, { placement: 'regular', gaugeType: 'normal', gaugeShift: 'under' });
      check('検証の窓を前面に出せた（アリーナ）', await windows(app.app.pid, 'show'));
      const mash = `await pad(0,1,2,3,4,5,6);await pad();`;
      const before = await app.run(`${ROOM}await row('ready');await key(1);await until(()=>usable('go'));await row('go');await key(1);await until(()=>document.querySelector('.playfield-canvas')&&playing(),25000);await until(()=>{const n=hit()+num('BP');return n>0},15000);return [hit(),num('BP')]`);
      await windows(app.app.pid, 'other');
      const away = await app.run(`${ROOM}await sleep(1500);return [playing(),failed(),num('BP'),line(document.querySelector('.match-notice')?.innerText)??'']`);
      check('対戦中にほかの窓へ移っても、曲は止まらず、その間は見逃しになる', away[0] && !away[1] && away[2] > before[1], { before, away });
      const seen = rival.getState().room.players.find((p) => p.name === 'A');
      check('相手からは、対戦を続けているように見える（切断や棄権にならない）', seen.state === 'playing', seen.state);
      const back = await windows(app.app.pid, 'show');
      const after = await app.run(`${ROOM}const was=hit();for(let i=0;i<14&&playing();i++){${mash}}return [was,hit(),playing()||!!document.querySelector('.result-page')]`);
      check('戻ると、そのまま続きを叩ける', back && after[1] > after[0] && after[2], after);
      rival.send({ type: 'retire' });
      await app.run(`${ROOM}await until(()=>document.querySelector('.result-page'),30000)`);
      const end = await until(() => rival.getState().room.phase === 'result' && rival.getState().room.players.find((p) => p.name === 'A'));
      check('最後まで流れて、成績が認められ、順位が付く', end.verified === true && end.place === 1, { verified: end.verified, place: end.place, rank: end.rank, remarks: end.remarks });
      check('エラーが出ない', app.errors.length === 0, app.errors.slice(0, 2));
    });
  } finally {
    rival.disconnect();
    server.close();
  }
};
try {
  if (only) {
    fs.writeFileSync(file, JSON.stringify({ x: 20, y: 20, width: 800, height: 600, maximized: false, fullscreen: false }));
    if (only !== 'arena') await switching();
    await arena();
    process.exitCode = checks.every(Boolean) ? 0 : 1;
  } else {
  let small;
  await session(async (look, f11) => {
    const first = await look();
    check('初めては全画面', first.full, first);
    await f11();
    small = await look();
    check('F11 で窓に戻る', !small.full && small.w === 1280 && small.h === 720, small);
  });
  await session(async (look, f11) => {
    const again = await look();
    check('前と同じ大きさと場所で開く', JSON.stringify(again) === JSON.stringify(small), { again, small });
    await f11();
    const full = await look();
    check('F11 で全画面になる', full.full, full);
  });
  await session(async (look, f11) => {
    const full = await look();
    check('全画面で閉じたら、全画面で開く', full.full, full);
    await f11();
    const back = await look();
    check('戻すと、元の大きさと場所', JSON.stringify(back) === JSON.stringify(small), { back, small });
  });
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), x: 30_000, y: 30_000, width: 1000, height: 600 }));
  await session(async (look) => {
    const at = await look();
    const inside = at.x >= 0 && at.y >= 0 && at.x < 8000 && at.y < 5000;
    check('前の画面がなければ、主な画面に出す', inside && at.w === 1000 && at.h === 600, at);
  });
  await switching();
  await arena();
  }
} finally {
  // WebView2 の部品は、窓より少し後で終わる
  await sleep(1000);
  fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
process.exit(checks.every(Boolean) ? 0 : 1);
