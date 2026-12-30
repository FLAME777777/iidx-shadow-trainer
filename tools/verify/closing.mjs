/** WIN-001 の自動検証。再生中に閉じたときの記録と、二重の起動。`node tools/verify/closing.mjs` */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EXE, openApp, sleep } from './app.mjs';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'shadow-closing-'));
const LIB = `const click=t=>[...document.querySelectorAll('button')].find(b=>b.innerText.trim().startsWith(t))?.click();const key=c=>{for(const t of ['keydown','keyup'])window.dispatchEvent(new KeyboardEvent(t,{code:c,bubbles:true,cancelable:true}))};const until=async f=>{for(let i=0;i<200;i++){if(await f())return true;await sleep(50)}return false};const playing=()=>[...document.querySelectorAll('button')].some(b=>b.innerText.startsWith('一時停止'));`;
/** × ボタンと同じ知らせを送る */
const pressClose = (pid) => new Promise((r) => spawn('powershell', ['-NoProfile', '-Command', `[void](Get-Process -Id ${pid}).CloseMainWindow()`], { stdio: 'ignore' }).on('exit', r));
const checks = [];
const check = (name, ok) => (checks.push(ok), console.log(ok ? '合格' : '不合格', name));

const first = await openApp(data);
await first.ready();
await first.run(`${LIB}click('トレーニング画面へ');await sleep(400);[...document.querySelectorAll('.settings-overlay button')].find(b=>/^16/.test(b.innerText.trim()))?.click();await sleep(300);key('Escape');await sleep(100);key('Space');await until(playing);await sleep(4500);NATIVE({kind:'pad',name:'検証用',buttons:12,axes:1,atSec:0});for(let i=0;i<10;i++){const {nowSec}=await invoke('clock');NATIVE({kind:'button',button:0,down:true,atSec:nowSec});await sleep(40);NATIVE({kind:'button',button:0,down:false,atSec:nowSec+0.04});await sleep(60)}`);
const second = spawn(EXE, [], { env: { ...process.env, SHADOW_TRAINER_DATA: path.resolve(data), SHADOW_TRAINER_ASIDE: '1' }, stdio: 'ignore' });
const code = await Promise.race([new Promise((r) => second.on('exit', r)), sleep(5000).then(() => 'まだ動いている')]);
check('2つ目の起動は、すぐ終わる', code === 0);
if (code !== 0) second.kill();
check('1つ目は動き続ける', await first.run(`${LIB}return playing()`));
const began = Date.now();
await pressClose(first.app.pid);
const closed = await Promise.race([first.exited.then(() => Date.now() - began), sleep(6000)]);
check(`再生中に閉じられる（${closed}ms。画面の返事を待つ上限は3秒）`, closed < 2500);
if (!closed) await first.close();
const again = await openApp(data);
await again.ready();
const runs = await again.run(`return await new Promise(ok=>{const q=indexedDB.open('iidx-shadow-trainer-runs-v1');q.onsuccess=()=>{const g=q.result.transaction('runs').objectStore('runs').getAll();g.onsuccess=()=>{ok(g.result.map(r=>r.outcome));q.result.close()}}})`);
check(`中断として記録が残る（${runs}）`, runs.length === 1 && runs[0] === 'interrupted');
check('エラーが出ない', first.errors.length + again.errors.length === 0);
await again.close();
fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
process.exit(checks.every(Boolean) ? 0 : 1);
