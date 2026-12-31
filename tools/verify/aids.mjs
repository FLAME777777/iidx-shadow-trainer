/** AID-001〜008 の自動検証。ノーツの厚さ・数字・ハイスピードの目盛り・始まりの案内・中断を、本物の PC版で確かめる。`node tools/verify/aids.mjs [画面写しの保存先]` */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openApp, sleep } from './app.mjs';

const [, , shots = '', part] = process.argv;
if (!part) {
  // 互いに関係しない組に分けて、同時に流す
  const codes = await Promise.all(['play', 'stop', 'retry', 'bms', '11', '20', 'views'].map((p) => new Promise((r) => spawn(process.execPath, [process.argv[1], shots, p], { stdio: 'inherit' }).on('exit', r))));
  process.exit(codes.every((c) => c === 0) ? 0 : 1);
}
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'shadow-aids-'));
if (part === 'bms') {
  // 公式の譜面は使わず、その場で作る
  const songs = path.join(data, 'songs');
  fs.mkdirSync(songs);
  const notes = Array.from({ length: 40 }, (_, i) => `#${String(i + 1).padStart(3, '0')}${['11', '12', '13', '14', '15', '18', '19', '16'][i % 8]}:01010101`);
  fs.writeFileSync(path.join(songs, 'verify.bms'), ['#PLAYER 1', '#TITLE VERIFY SONG', '#ARTIST NONE', '#BPM 150', '#PLAYLEVEL 5', '#RANK 3', '#TOTAL 200', ...notes].join('\r\n'));
  fs.writeFileSync(path.join(data, 'song-folders.json'), JSON.stringify([{ id: 1, path: songs }]));
}
const checks = [];
const check = (name, ok, seen) => (checks.push(ok), console.log(ok ? '合格' : '不合格', name, JSON.stringify(seen ?? '')));
const LIB = `const all=q=>[...document.querySelectorAll(q)];const click=t=>all('button').find(b=>b.innerText.trim().startsWith(t))?.click();const until=async(f,ms=15000)=>{const end=performance.now()+ms;while(performance.now()<end){const v=await f();if(v)return v;await sleep(30)}throw new Error('こない: '+f)};
const playing=()=>all('button').some(b=>b.innerText.startsWith('一時停止'));window.held??={};const blank=()=>all('button').some(b=>b.innerText.startsWith('開始を取りやめる'));
const pad=async(...on)=>{const {nowSec}=await invoke('clock');for(let button=0;button<12;button++)if(on.includes(button)!==!!held[button]){held[button]=on.includes(button);NATIVE({kind:'button',button,down:held[button],atSec:nowSec})}await sleep(120)};
const canvas=()=>document.querySelector('.playfield-canvas');
const count=(test,box)=>{const c=canvas(),x=Math.round(c.width*box[0]),y=Math.round(c.height*box[1]);const d=c.getContext('2d').getImageData(x,y,Math.round(c.width*box[2])-x,Math.round(c.height*box[3])-y).data;let n=0;for(let i=0;i<d.length;i+=4)if(test(d[i],d[i+1],d[i+2]))n++;return n};
const green=(r,g,b)=>g>180&&r<120&&b<170;const gold=(r,g,b)=>r>200&&g>150&&g<215&&b<120;
/* SUDDEN+ のすぐ下の、矢印が出る高さ */const ARROW=[0,0.215,1,0.25];const list=()=>{const e=document.querySelector('.hs-list');if(!e)return null;const a=e.getBoundingClientRect(),m=e.querySelector('i').getBoundingClientRect(),t=e.querySelector('.hs-list-bar > div').getBoundingClientRect(),c=canvas().getBoundingClientRect();return {gap:Math.round(Math.min(Math.abs(a.left-c.right),Math.abs(a.right-c.left))),width:a.width/innerHeight*1080,height:a.height/innerHeight*1080,inside:a.left>=0&&a.right<=innerWidth&&a.top>=0&&a.bottom<=innerHeight,at:(t.bottom-(m.top+m.bottom)/2)/t.height,now:e.querySelector('.hs-list-now b').innerText,numbers:!!e.querySelector('.hs-list-numbers')}};`;
const app = await openApp(data, { port: 9480 + ['play', 'stop', 'retry', 'bms', '11', '20', 'views'].indexOf(part) });
await app.ready();
const run = (code) => app.run(LIB + code);
const size = (width, height) => app.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
const shot = async (name) => shots && fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from((await app.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
const settings = async (patch) => {
  await run(`const s=await invoke('settings_load');const k=Object.keys(s).find(k=>k.endsWith('play-settings-v1'));await invoke('settings_save',{changes:{[k]:JSON.stringify({...JSON.parse(s[k]),...${JSON.stringify(patch)}})}});setTimeout(()=>location.reload(),20)`);
  await sleep(900);
  await app.ready();
  await run(`click('トレーニング画面へ');await sleep(300);NATIVE({kind:'pad',name:'PHOENIXWAN 検証',buttons:12,axes:1,atSec:0});await sleep(100);if(document.querySelector('.settings-overlay')){await pad(8);await pad();}await sleep(200);if(document.querySelector('.settings-overlay')){await pad(8);await pad()}`);
};
try {
  await size(1920, 1080);
  if (part === 'play') {
  await settings({ suddenEnabled: true, suddenPlus: 260, lift: 100 });
  // 始まりの案内
  await run(`await pad(10);await pad();await until(()=>document.querySelector('.ready-hint strong'))`);
  let seen = 0;
  for (let i = 0; i < 12 && seen < 100; i++) seen = Math.max(seen, await run(`await sleep(100);return count(gold,ARROW)`));
  await shot('案内');
  check('始まりの前に「ここからスタート」が出る', seen > 100, seen);
  await run(`await until(playing);await sleep(200)`);
  const gone = await run(`return count(gold,ARROW)`);
  check('カウントダウンに入ると消える', gone === 0, gone);
  await run(`await sleep(4000)`);
  // 数字と目盛り
  const idle = await run(`return [count(green,[0,0.1,1,0.23]),count(green,[0,0.74,1,0.84]),list(),!!document.querySelector('.hud-value.green')]`);
  check('E1 を押していない間は、数字も目盛りも出ない', idle[0] === 0 && idle[1] === 0 && !idle[2] && !idle[3], idle);
  const held = await run(`await pad(8);return [count(green,[0,0.1,1,0.23]),count(green,[0,0.74,1,0.84]),list()]`);
  await shot('E1を押している間');
  check('押すと、SUDDEN+ の下端と LIFT の上端に出る', held[0] > 20 && held[1] > 20, held.slice(0, 2));
  const L = held[2];
  check('目盛りは、本家と同じ大きさでレーンの横に出る', L && L.gap <= 1 && L.inside && !L.numbers && Math.abs(L.width - 146) <= 1 && Math.abs(L.height - 438) <= 2, L);
  check('印の位置が、ハイスピードと合う', Math.abs(L.at - (Number(L.now) - 0.5) / 9.5) < 0.01, [L.at, L.now]);
  const moved = await run(`await pad(8,1);await pad(8);const l=list();await pad();return [l.now,list()]`);
  check('押したまま黒鍵で速くなり、離すと消える', Number(moved[0]) > Number(L.now) && moved[1] === null, moved);
  // 中断
  check('E3 だけでは止まらない', await run(`await pad(10);await pad();await sleep(200);return playing()`));
  } else if (part === 'stop') {
  // 終わらせる → STAGE FAILED → リザルト → 先頭から。押し続けると、同じ譜面をもう一度
  await settings({ placement: 'random', placementSeed: 4242, suddenEnabled: false, lift: 0 });
  const hit = `for(let i=0;i<24;i++){await pad(i%7);await pad()}`;
  const failed = `!!document.querySelector('.stage-failed')`;
  const green = `await pad(8);const g=document.querySelector('.hs-list-numbers .green').innerText;await pad();`;
  await run(`await pad(10);await pad();await until(playing);await sleep(2500);await pad(8);await pad(8,1);await pad(8);await pad();${hit}`);
  const before = await run(`${green}return g`);
  const at = await run(`await pad(9);await pad(9,10);await until(()=>${failed});window.t0=performance.now();await pad();return [playing(),!!document.querySelector('.result-page')]`);
  await shot('STAGE FAILED');
  check('E2＋E3 で終わり、STAGE FAILED が出る', !at[0] && !at[1], at);
  const shown = await run(`await until(()=>document.querySelector('.result-page'));const ms=performance.now()-t0;return [Math.round(ms),document.querySelector('.result-lamp').innerText,document.querySelector('.result-page').innerText.includes('途中で終わらせた')]`);
  await sleep(300);
  await shot('中断のリザルト');
  check('約2秒でリザルトへ進み、FAILED と途中までの結果が出る', Math.abs(shown[0] - 1950) < 250 && shown[1] === 'FAILED' && shown[2], shown);
  const again = await run(`await sleep(800);all('button').find(b=>b.innerText.startsWith('始める前の画面へ')).click();await sleep(400);const bar=document.querySelector('.hud-column').innerText.match(/MEASURE\\s+(\\d+)/)?.[1];if(document.querySelector('.settings-overlay')){await pad(8);await pad()}await pad(10);await pad();const waits=!!(await until(blank));await until(playing);return [bar,waits]`);
  check('閉じて始めると、続きからではなく先頭から', again[0] === '0' && again[1], again);
  const retried = await run(`await sleep(2500);${hit}await pad(9,10);await until(()=>${failed});const f=performance.now();await until(blank);const r=performance.now();await until(playing);const p=performance.now();await sleep(3500);const still=playing();await pad();return [Math.round(r-f),Math.round(p-r),still]`);
  check('押し続けると、FAILED が出てから1秒でやり直す。3秒の空白をはさみ、押したままでも終わらない', Math.abs(retried[0] - 1000) < 200 && Math.abs(retried[1] - 3000) < 250 && retried[2], retried);
  const after = await run(`${green}${hit}await pad(9,10);await pad();await until(()=>document.querySelector('.result-page'));await sleep(500);return g`);
  check('緑数字を引き継ぐ', after === before, [before, after]);
  const runs = await run(`return await new Promise(ok=>{const q=indexedDB.open('iidx-shadow-trainer-runs-v1');q.onsuccess=()=>{const g=q.result.transaction('runs').objectStore('runs').getAll();g.onsuccess=()=>{ok(g.result.map(r=>[r.outcome,r.chartHash,r.placementSeed].join()));q.result.close()}}})`);
  check('3回とも中断の記録になり、同じ譜面・同じ配置', runs.length === 3 && new Set(runs).size === 1 && runs[0].startsWith('interrupted'), runs);
  } else if (part === 'retry') {
  // E1 は違う配置、E2 は同じ配置。STAGE FAILED が消えるときは 0.5 秒で足りる
  await settings({ placement: 'random', placementSeed: 4242, suddenEnabled: false, lift: 0 });
  const failed = `!!document.querySelector('.stage-failed')`;
  const seed = `(async()=>{const s=await invoke('settings_load');return JSON.parse(s[Object.keys(s).find(k=>k.endsWith('play-settings-v1'))]).placementSeed})()`;
  const stop = `await until(playing);await sleep(300);await pad(9,10);await pad();await until(()=>${failed});`;
  await run(`await pad(10);await pad();`);
  const same = await run(`${stop}await sleep(200);await pad(9);const early=blank();await pad();await until(blank);await sleep(300);return [early,await ${seed}]`);
  check('E2 は、離したときに同じ配置で始まる', !same[0] && same[1] === 4242, same);
  const held = await run(`await pad(8);const open=!!(await until(()=>document.querySelector('.settings-overlay')));await sleep(3500);const waits=blank()&&!playing();await pad();return [open,waits]`);
  check('やり直しの空白でも、E1 で設定が開き、その間は進まない', held[0] && held[1], held);
  const other = await run(`${stop}await sleep(200);await pad(8);await pad();await until(blank);await sleep(500);return await ${seed}`);
  check('E1 は、違う配置で始まる', other !== 4242, other);
  const close = await run(`${stop}const t=performance.now();await sleep(1150);await pad(9,10);const h=performance.now();await until(blank,4000);const r=performance.now();await pad();return [Math.round(r-t),Math.round(r-h),document.querySelector('.result-page')===null,await ${seed}]`);
  check('STAGE FAILED が消えるときに 0.5 秒以上押していれば、同じ配置で始まる', close[1] >= 450 && close[1] < 950 && Math.abs(close[0] - 2000) < 250 && close[2] && close[3] === other, close);
  const short = await run(`${stop}await sleep(1650);await pad(9,10);await until(()=>document.querySelector('.result-page'));await pad();await sleep(1200);return [!!document.querySelector('.result-page'),blank()]`);
  check('0.5 秒に足りずに離せば、リザルトのまま', short[0] && !short[1], short);
  } else if (part === 'bms') {
  await settings({ suddenEnabled: false, lift: 0 });
  const open = `click('← ホーム');await sleep(400);const go=await until(()=>all('button').find(b=>/^BMS 選曲$/.test(b.innerText.trim())&&b.offsetParent));go.click();(await until(()=>all('.bms-row').find(b=>b.innerText.includes('VERIFY SONG')))).click();`;
  await run(`${open}(await until(()=>all('button').find(b=>b.innerText.startsWith('この譜面を練習する')))).click();await sleep(500);if(document.querySelector('.settings-overlay')){await pad(8);await pad()}await pad(10);await pad();await until(()=>all('button').some(b=>b.innerText.startsWith('曲を終わらせる')));await sleep(3500)`);
  const ending = `all('button').some(b=>b.innerText.startsWith('曲を終わらせる'))`;
  const space = await run(`const key=t=>{NATIVE({kind:'key',scan:0x39,down:t==='keydown',atSec:performance.now()/1000});window.dispatchEvent(new KeyboardEvent(t,{code:'Space',bubbles:true,cancelable:true}))};key('keydown');key('keyup');await sleep(400);return [${ending},playing(),all('button').some(b=>b.innerText.startsWith('リザルト表示')),all('button').find(b=>b.innerText.startsWith('オフセット校正')).disabled]`);
  await shot('BMS');
  check('BMS では、Space でも画面のボタンでも一時停止できない', space[0] && !space[1] && !space[2] && space[3], space);
  const ended = await run(`click('曲を終わらせる');await until(()=>document.querySelector('.stage-failed'));await until(()=>document.querySelector('.result-page'));return document.querySelector('.result-lamp').innerText`);
  check('BMS でも、画面のボタンで曲を終わらせられる', ended === 'FAILED', ended);
  } else if (part !== 'views') {
  // ノーツの厚さ。画素の境目に重なった分も、色の濃さで数える
  const thick = `const c=canvas(),d=c.getContext('2d').getImageData(0,0,c.width,Math.round(c.height*0.8)),runs=[];for(let x=2;x<c.width-2;x++){let n=0;for(let y=0;y<=d.height;y++){const i=(y*c.width+x)*4;const v=y<d.height&&d.data[i]>30&&d.data[i+1]<60&&Math.abs(d.data[i]-d.data[i+2])<30?d.data[i]/255:0;if(v)n+=v;else{if(n>1)runs.push(n);n=0}}}runs.sort((a,b)=>a-b);return runs[runs.length>>1]`;
  const noteHeightPx = Number(part);
  const px = {};
  await settings({});
  const now = await run(`const s=await invoke('settings_load');return JSON.parse(s[Object.keys(s).find(k=>k.endsWith('play-settings-v1'))]).colors`);
  await settings({ noteHeightPx, noteDesign: 'simple', suddenEnabled: false, lift: 0, bombLevel: 'off', judgeEnabled: false, colorPreset: 'custom', colors: { ...now, whiteKey: '#ff00ff', blueKey: '#ff00ff', scratch: '#ff00ff' } });
  await run(`await pad(10);await pad();await until(playing);await sleep(5200);click('一時停止');await until(()=>!playing());await sleep(200)`);
  for (const [w, h] of [[1280, 720], [1920, 1080], [2560, 1440], [2560, 1080]]) {
    await size(w, h);
    await sleep(250);
    px[`${noteHeightPx}px ${w}×${h}`] = [await run(thick), Math.round((noteHeightPx * h) / 1080)];
  }
  check('ノーツの厚さが、設定した px と画面の高さどおり', Object.values(px).every(([got, want]) => Math.abs(got - want) < 0.5), px);
  } else {
  // カバーなし・いつも出す・2P・縦長
  await settings({ suddenEnabled: false, lift: 0, judgeEnabled: true });
  check('カバーがなければ、数字は目盛りと一緒にレーンの横に出る', await run(`await pad(8);const l=list();await pad();return l.numbers&&l.gap<=1`));
  await settings({ side: '2P' });
  const second = await run(`await pad(8);const l=list();return l`);
  await shot('2P');
  check('2P側では、レーンの左に出る', second.gap <= 1 && second.inside, second);
  await run(`await pad()`);
  await size(1080, 1920);
  await run(`await pad(10);await pad();await until(playing);await sleep(300)`);
  const tall = await run(`await pad(8);const l=list();return l`);
  await shot('縦長');
  check('縦長の窓でも、画面の中に収まる', tall.inside, tall);
  await run(`await pad();await pad(9,10);await pad()`);
  await size(1920, 1080);
  await settings({ side: '1P', numbersAlways: true, suddenEnabled: true, suddenPlus: 260, lift: 100 });
  const always = await run(`await sleep(200);return [count(green,[0,0.1,1,0.23]),count(green,[0,0.74,1,0.84]),!!document.querySelector('.hud-value.green')]`);
  await shot('いつも出す');
  check('「いつも出す」なら、押さなくても出る', always[0] > 20 && always[1] > 20 && always[2], always);
  }
  check('エラーが出ない', app.errors.length === 0, app.errors);
} finally {
  await app.close();
  fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
process.exit(checks.every(Boolean) ? 0 : 1);
