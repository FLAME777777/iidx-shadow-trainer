/** PLAY-OPT-001 の自動検証。曲の終わりの緑数字が、BPM の違う次の曲・中断・再起動・Web版からの引き継ぎでも、始まりの値になるか */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openApp, sleep } from './app.mjs';
import { STEPS } from './steps.mjs';

/** 本物の打鍵は、画面と Rust の両方から届くので、両方から送る */
const LIB = `${STEPS}const SCANS={Space:0x39,Escape:1,Tab:15};const press=c=>{for(const t of ['keydown','keyup']){NATIVE({kind:'key',scan:SCANS[c],down:t==='keydown',atSec:performance.now()/1000});window.dispatchEvent(new KeyboardEvent(t,{code:c,bubbles:true,cancelable:true}))}};
const green=()=>Number(document.querySelector('.hud-value.green').innerText);
const put=async(input,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,v);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));await sleep(300)};
const slider=(text)=>all('.field').filter(f=>f.offsetParent&&f.innerText.includes(text)).at(-1).querySelector('input[type=range]');
/* 条件を選ぶ画面で BPM と長さを決めてから、始める前の画面まで進む */
const bpm=async v=>{await open('トレーニング','自動生成');await row('details');await key(1);await until(()=>all('.field').some(f=>f.innerText.includes('基準BPM')));all('button').find(b=>b.offsetParent&&/^16/.test(b.innerText.trim()))?.click();await put(slider('基準BPM'),v);await key(2);await sleep(200);await row('start');await key(1);await until(()=>state()==='ready');await sleep(400)};
const target=async v=>{await until(()=>document.querySelector('.settings-overlay'));all('.settings-overlay button').find(b=>b.innerText.includes('判定・表示'))?.click();await sleep(200);await put(slider('目標緑数字'),v);press('Escape');await until(()=>!document.querySelector('.settings-overlay'))};
const start=async()=>{press('Space');await until(playing);await sleep(5000)};
const faster=async n=>{for(let i=0;i<n;i++){await pad(8);await pad(8,1);await pad(8);await pad();await sleep(450)}};`;
const checks = [];
const check = (name, ok, seen) => (checks.push(ok), console.log(ok ? '合格' : '不合格', name, JSON.stringify(seen)));

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'shadow-green-'));
const one = async (work) => {
  const app = await openApp(data);
  await app.ready();
  const run = (code) => app.run(LIB + code);
  await run(`await plug('検証用');await training()`);
  await work(run, app);
  check('エラーが出ない', app.errors.length === 0, app.errors);
};
const quit = async (run, app) => {
  void run(`NATIVE({kind:'closing'})`);
  await app.exited;
};

await one(async (run, app) => {
  // 緑数字は、ふつう E1 を押している間しか出ない
  await run(`const s=await invoke('settings_load');const k=Object.keys(s).find(k=>k.endsWith('play-settings-v1'));await invoke('settings_save',{changes:{[k]:JSON.stringify({...JSON.parse(s[k]),numbersAlways:true})}});setTimeout(()=>location.reload(),20)`);
  await sleep(900);
  await app.ready();
  await run(`await plug('検証用');await training()`);
  const a = await run(`const first=green();await bpm(300);const begin=green();await start();await faster(2);const during=green();await until(()=>document.querySelector('.result-page'));await sleep(1200);press('Escape');await until(()=>!document.querySelector('.result-page'));await bpm(150);return {first,begin,during,next:green()}`);
  check('初回は 280', a.first === 280 && a.begin === 280, a);
  check('曲A（BPM 300）の終わり → 曲B（BPM 150）の始まり', a.during !== a.begin && a.next === a.during, a);
  const b = await run(`await start();press('Space');await until(()=>!playing());await sleep(400);window.dispatchEvent(new MouseEvent('mousemove',{movementX:9,movementY:9}));await until(()=>all('.play-tools button').length);click('詳しい設定');await target(300);press('Space');await until(playing);await sleep(1500);const during=green();press('Space');await until(()=>!playing());click('先頭へ戻す');await sleep(300);await bpm(220);return {during,next:green()}`);
  check('曲Bを 300 で中断 → 曲C（BPM 220）の始まり', b.during === 300 && b.next === 300, b);
  const c = await run(`await start();await faster(1);return green()`);
  await quit(run, app);
  check('再生中に変えて閉じる', c !== 300, c);
  await one(async (again, second) => {
    const next = await again(`return green()`);
    check('再起動した後の始まり', next === c, next);
    // Web版で書き出したファイルを読み込み、「置き換えて開き直す」
    await again(`await open('データ・設定','記録と分析');await until(()=>document.querySelector('input[type=file][accept=".jsonl"]'));const input=document.querySelector('input[type=file][accept=".jsonl"]');const now=await invoke('settings_load');const name=Object.keys(now).find(k=>k.endsWith('play-settings-v1'));const lines=[{format:'iidx-shadow-trainer/backup',version:1},{type:'setting',name:'play-settings-v1',value:JSON.stringify({...JSON.parse(now[name]),greenNumber:333})}];const files=new DataTransfer();files.items.add(new File([lines.map(l=>JSON.stringify(l)).join('\\n')],'web.jsonl'));input.files=files.files;input.dispatchEvent(new Event('change',{bubbles:true}));await until(()=>all('button').some(b=>b.innerText.startsWith('置き換えて')));setTimeout(()=>click('置き換えて'),50)`);
    await sleep(2500);
    await second.ready();
    const moved = await again(`await plug('検証用');await training();await until(()=>document.querySelector('.hud-value.green'));return green()`);
    check('Web版から引き継いで開き直した後の始まり', moved === 333, moved);
    await quit(again, second);
  });
});
fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
process.exit(checks.every(Boolean) ? 0 : 1);
