/** WIN-001 と AID-008 の自動検証。初回の全画面・F11・大きさと場所の記憶・窓の切り替え。画面の前面に窓を出すので、PC を使っていないときに流す。`switch` を付けると、窓の切り替えだけ */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openApp, sleep } from './app.mjs';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'shadow-window-'));
const checks = [];
const check = (name, ok, seen) => (checks.push(ok), console.log(ok ? '合格' : '不合格', name, ok ? '' : JSON.stringify(seen)));
const file = path.join(data, 'window.json');
const only = process.argv[2] === 'switch';
const session = async (work) => {
  const app = await openApp(data, { aside: false });
  await app.ready();
  await sleep(500);
  const look = () => app.run(`return {full:innerWidth*devicePixelRatio>=screen.width*devicePixelRatio-1&&innerHeight>=screen.height-1,w:Math.round(innerWidth*devicePixelRatio),h:Math.round(innerHeight*devicePixelRatio),x:screenX,y:screenY}`);
  const f11 = async () => {
    await app.run(`window.dispatchEvent(new KeyboardEvent('keydown',{code:'F11',bubbles:true,cancelable:true}))`);
    await sleep(700);
  };
  await work(look, f11, app);
  // 書き終わった大きさと場所を残して閉じる
  void app.run(`await invoke('window_quit')`).catch(() => undefined);
  await Promise.race([app.exited, sleep(3000)]);
  app.app.kill();
  await sleep(500);
};
const LIB = `const all=q=>[...document.querySelectorAll(q)];const until=async f=>{for(let i=0;i<200;i++){if(await f())return true;await sleep(50)}return false};const playing=()=>all('button').some(b=>b.innerText.startsWith('一時停止'));const failed=()=>document.querySelector('.stage-failed,.result-page')!==null;`;
/** 最小化して、ほかの窓へ移る。前面に出ていなければ、先に知らせる */
const minimize = (pid) => new Promise((r) => {
  const code = `Add-Type 'using System;using System.Runtime.InteropServices;public class W{[DllImport("user32.dll")]public static extern bool ShowWindow(IntPtr h,int n);[DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();}';$h=(Get-Process -Id ${pid}).MainWindowHandle;$front=[W]::GetForegroundWindow() -eq $h;[void][W]::ShowWindow($h,6);exit [int](-not $front)`;
  spawn('powershell', ['-NoProfile', '-Command', code], { stdio: 'ignore' }).on('exit', (c) => r(c === 0));
});
const switching = () => session(async (_look, _f11, app) => {
  await app.run(`${LIB}all('button').find(b=>b.innerText.startsWith('トレーニング画面へ')).click();await sleep(400);const key=c=>{for(const t of ['keydown','keyup'])window.dispatchEvent(new KeyboardEvent(t,{code:c,bubbles:true,cancelable:true}))};if(document.querySelector('.settings-overlay')){key('Escape');await sleep(200)}key('Space');await until(playing);await sleep(4000)`);
  check('窓が前面にある間は、曲が続く', await app.run(`${LIB}return playing()&&!failed()`));
  const front = await minimize(app.app.pid);
  check('検証の窓が前面に出ていた（出ていなければ、次の項目は確かめられない）', front);
  await sleep(700);
  const after = await app.run(`${LIB}return [playing(),failed()]`);
  check('最小化して窓を切り替えると、曲が終わる', !after[0] && after[1], after);
});
try {
  if (only) {
    fs.writeFileSync(file, JSON.stringify({ x: 20, y: 20, width: 800, height: 600, maximized: false, fullscreen: false }));
    await switching();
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
  }
} finally {
  fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
process.exit(checks.every(Boolean) ? 0 : 1);
