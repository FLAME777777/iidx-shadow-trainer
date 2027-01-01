/** PLAY-OPT-001 の自動検証。曲の終わりの緑数字が、BPM の違う次の曲・中断・再起動・Web版からの引き継ぎでも、始まりの値になるか */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openApp, sleep } from './app.mjs';

/** 本物の打鍵は、画面と Rust の両方から届くので、両方から送る */
const LIB = `const all=q=>[...document.querySelectorAll(q)];const click=t=>all('button').find(b=>b.innerText.trim().startsWith(t))?.click();const SCANS={Space:0x39,Escape:1,Tab:15};const key=c=>{for(const t of ['keydown','keyup']){NATIVE({kind:'key',scan:SCANS[c],down:t==='keydown',atSec:performance.now()/1000});window.dispatchEvent(new KeyboardEvent(t,{code:c,bubbles:true,cancelable:true}))}};
const until=async(f,ms=25000)=>{const end=performance.now()+ms;while(performance.now()<end){const v=await f();if(v)return v;await sleep(40)}throw new Error('こない: '+f)};
const playing=()=>all('button').some(b=>b.innerText.startsWith('一時停止'));const green=()=>Number(document.querySelector('.hud-value.green').innerText);const overlay=()=>document.querySelector('.settings-overlay');
const put=async(input,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,v);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));await sleep(300)};
const slider=(text)=>all('.settings-overlay .field').find(f=>f.innerText.includes(text)).querySelector('input[type=range]');
const open=async tab=>{if(!overlay())click('詳しい設定');await until(overlay);all('.settings-overlay button').find(b=>b.innerText.includes(tab))?.click();await sleep(200)};const shut=async()=>{for(let i=0;i<5&&overlay();i++){key('Escape');await sleep(300)}if(overlay())throw new Error('設定が閉じない: '+overlay().innerText.slice(0,200))};
const bpm=async v=>{await open('譜面');all('.settings-overlay button').find(b=>/^16/.test(b.innerText.trim()))?.click();await put(slider('基準BPM'),v);await shut();await sleep(300)};
const pad=async(...on)=>{const {nowSec}=await invoke('clock');for(const button of [0,1,2,3,4,5,6,7,8,9,10,11])if(on.includes(button)!==!!held[button]){held[button]=on.includes(button);NATIVE({kind:'button',button,down:held[button],atSec:nowSec})}await sleep(50)};window.held??={};
const start=async()=>{NATIVE({kind:'pad',name:'検証用',buttons:12,axes:1,atSec:0});key('Space');await until(playing);await until(()=>!document.querySelector('.countdown')&&document.querySelector('.hud-column'));await sleep(3500)};
const faster=async n=>{for(let i=0;i<n;i++){await pad(8);await pad(8,1);await pad(8);await pad();await sleep(450)}};`;
const checks = [];
const check = (name, ok, seen) => (checks.push(ok), console.log(ok ? '合格' : '不合格', name, JSON.stringify(seen)));

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'shadow-green-'));
const one = async (work) => {
  const app = await openApp(data);
  await app.ready();
  const run = (code) => app.run(LIB + code);
  await run(`click('トレーニング画面へ');await sleep(400);await shut()`);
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
  await run(`click('トレーニング画面へ');await sleep(400);await shut()`);
  const a = await run(`const first=green();await bpm(300);const begin=green();await start();await faster(2);const during=green();await until(()=>document.querySelector('.result-page'));await sleep(1200);key('Escape');await until(()=>!document.querySelector('.result-page'));await bpm(150);return {first,begin,during,next:green()}`);
  check('初回は 280', a.first === 280 && a.begin === 280, a);
  check('曲A（BPM 300）の終わり → 曲B（BPM 150）の始まり', a.during !== a.begin && a.next === a.during, a);
  const b = await run(`await start();key('Space');await until(()=>!playing());await sleep(400);await open('判定・表示');await put(slider('目標緑数字'),300);await shut();key('Space');await until(playing);await sleep(1500);const during=green();key('Space');await until(()=>!playing());click('先頭へ戻す');await sleep(300);await bpm(220);return {during,next:green()}`);
  check('曲Bを 300 で中断 → 曲C（BPM 220）の始まり', b.during === 300 && b.next === 300, b);
  const c = await run(`await start();await faster(1);return green()`);
  await quit(run, app);
  check('再生中に変えて閉じる', c !== 300, c);
  await one(async (again, second) => {
    const next = await again(`return green()`);
    check('再起動した後の始まり', next === c, next);
    // Web版で書き出したファイルを読み込み、「置き換えて開き直す」
    await again(`click('系統別分析');await until(()=>document.querySelector('input[type=file][accept=".jsonl"]'));const input=document.querySelector('input[type=file][accept=".jsonl"]');const saved=await invoke('settings_load');const name=Object.keys(saved).find(k=>k.endsWith('play-settings-v1'));const lines=[{format:'iidx-shadow-trainer/backup',version:1},{type:'setting',name:'play-settings-v1',value:JSON.stringify({...JSON.parse(saved[name]),greenNumber:333})}];const files=new DataTransfer();files.items.add(new File([lines.map(l=>JSON.stringify(l)).join('\\n')],'web.jsonl'));input.files=files.files;input.dispatchEvent(new Event('change',{bubbles:true}));await until(()=>all('button').some(b=>b.innerText.startsWith('置き換えて')));setTimeout(()=>click('置き換えて'),50)`);
    await sleep(2500);
    await second.ready();
    const moved = await again(`click('トレーニング画面へ');await until(()=>document.querySelector('.hud-value.green'));return green()`);
    check('Web版から引き継いで開き直した後の始まり', moved === 333, moved);
    await quit(again, second);
  });
});
fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
process.exit(checks.every(Boolean) ? 0 : 1);
