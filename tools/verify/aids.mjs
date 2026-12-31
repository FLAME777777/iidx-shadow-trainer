/** AID-001〜008 の自動検証。ノーツの厚さ・数字・ハイスピードの目盛り・始まりの案内・中断を、本物の PC版で確かめる。`node tools/verify/aids.mjs [画面写しの保存先]` */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openApp, sleep } from './app.mjs';

const [, , shots = '', part] = process.argv;
if (!part) {
  // 互いに関係しない組に分けて、同時に流す
  const codes = await Promise.all(['play', 'stop', 'retry', 'bms', 'away', 'gauge', '11', '20', 'views'].map((p) => new Promise((r) => spawn(process.execPath, [process.argv[1], shots, p], { stdio: 'inherit' }).on('exit', r))));
  process.exit(codes.every((c) => c === 0) ? 0 : 1);
}
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'shadow-aids-'));
if (part === 'bms' || part === 'away' || part === 'gauge') {
  // 公式の譜面は使わず、その場で作る
  const songs = path.join(data, 'songs');
  fs.mkdirSync(songs);
  // gauge は、16ノーツの短い曲
  const notes = Array.from({ length: part === 'gauge' ? 4 : 40 }, (_, i) => `#${String(i + 1).padStart(3, '0')}${['18', '19', '11', '12', '13', '14', '15', '16'][i % 8]}:01010101`);
  fs.writeFileSync(path.join(songs, 'verify.bms'), ['#PLAYER 1', '#TITLE VERIFY SONG', '#ARTIST NONE', '#BPM 150', '#PLAYLEVEL 5', '#RANK 3', '#TOTAL 200', ...notes].join('\r\n'));
  fs.writeFileSync(path.join(data, 'song-folders.json'), JSON.stringify([{ id: 1, path: songs }]));
}
const failed = `!!document.querySelector('.stage-failed')`;
const checks = [];
const check = (name, ok, seen) => (checks.push(ok), console.log(ok ? '合格' : '不合格', name, JSON.stringify(seen ?? '')));
const LIB = `const all=q=>[...document.querySelectorAll(q)];const click=t=>all('button').find(b=>b.innerText.trim().startsWith(t))?.click();const until=async(f,ms=15000)=>{const end=performance.now()+ms;while(performance.now()<end){const v=await f();if(v)return v;await sleep(30)}throw new Error('こない: '+f)};
const playing=()=>all('button').some(b=>b.innerText.startsWith('一時停止'));window.held??={};const blank=()=>all('button').some(b=>b.innerText.startsWith('開始を取りやめる'));
const pad=async(...on)=>{const {nowSec}=await invoke('clock');for(let button=0;button<12;button++)if(on.includes(button)!==!!held[button]){held[button]=on.includes(button);NATIVE({kind:'button',button,down:held[button],atSec:nowSec})}await sleep(120)};
const canvas=()=>document.querySelector('.playfield-canvas');
const count=(test,box)=>{const c=canvas(),x=Math.round(c.width*box[0]),y=Math.round(c.height*box[1]);const d=c.getContext('2d').getImageData(x,y,Math.round(c.width*box[2])-x,Math.round(c.height*box[3])-y).data;let n=0;for(let i=0;i<d.length;i+=4)if(test(d[i],d[i+1],d[i+2]))n++;return n};
const green=(r,g,b)=>g>180&&r<120&&b<170;const gold=(r,g,b)=>r>200&&g>150&&g<215&&b<120;
/* SUDDEN+ のすぐ下の、矢印が出る高さ */const ARROW=[0,0.215,1,0.25];const list=()=>{const e=document.querySelector('.hs-list');if(!e)return null;const a=e.getBoundingClientRect(),m=e.querySelector('i').getBoundingClientRect(),t=e.querySelector('.hs-list-bar > div').getBoundingClientRect(),c=canvas().getBoundingClientRect();return {gap:Math.round(Math.min(Math.abs(a.left-c.right),Math.abs(a.right-c.left))),width:a.width/innerHeight*1080,height:a.height/innerHeight*1080,inside:a.left>=0&&a.right<=innerWidth&&a.top>=0&&a.bottom<=innerHeight,at:(t.bottom-(m.top+m.bottom)/2)/t.height,now:e.querySelector('.hs-list-now b').innerText,numbers:!!e.querySelector('.hs-list-numbers')}};`;
const app = await openApp(data, { port: 9480 + ['play', 'stop', 'retry', 'bms', 'away', 'gauge', '11', '20', 'views'].indexOf(part) });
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
  // E1＋E2 の長押し → STAGE FAILED → リザルト → 先頭から
  await settings({ placement: 'random', placementSeed: 4242, suddenEnabled: false, lift: 0 });
  const hit = `for(let i=0;i<24;i++){await pad(i%7);await pad()}`;
  const green = `await pad(8);const g=(await until(()=>document.querySelector('.hs-list-numbers .green'),5000)).innerText;await pad();`;
  const fhs = `(async()=>{const s=await invoke('settings_load');return JSON.parse(s[Object.keys(s).find(k=>k.endsWith('play-settings-v1'))]).fhs})()`;
  await run(`await pad(10);await pad();await until(playing);await sleep(2500);await pad(8);await pad(8,1);await pad(8);await pad();${hit}`);
  const before = await run(`${green}return [g,await ${fhs}]`);
  const kept = await run(`await pad(9,10);await sleep(1300);const old=playing();await pad();await pad(8,9);await sleep(500);await pad();const tap=[playing(),await ${fhs}];await pad(8,9);await pad();await sleep(300);return [old,...tap,await ${fhs}]`);
  check('E2＋E3 と、1秒に足りない E1＋E2 では終わらない。短い E1＋E2 は FHS の切り替えのまま', kept[0] && kept[1] && kept[2] !== before[1] && kept[3] === before[1], [before, kept]);
  // 押したまま、リザルトまで待つ。押し続けている指では、やり直しは起きない
  const at = await run(`const t=performance.now();await pad(8,9);await until(()=>${failed});window.t0=performance.now();return [Math.round(t0-t),playing(),!!document.querySelector('.result-page')]`);
  await shot('STAGE FAILED');
  check('E1＋E2 を1秒押し続けると終わり、STAGE FAILED が出る', Math.abs(at[0] - 1030) < 130 && !at[1] && !at[2], at);
  const shown = await run(`await sleep(500);await pad(8);await pad();await until(()=>document.querySelector('.result-page'));const ms=performance.now()-t0;await sleep(300);return [Math.round(ms),document.querySelector('.result-lamp').innerText,document.querySelector('.result-page').innerText.includes('途中で終わった'),await ${fhs}]`);
  await shot('中断のリザルト');
  check('押したままでも、何もしなければ約1.5秒でリザルトへ進み、FAILED と途中までの結果が出る', Math.abs(shown[0] - 1500) < 250 && shown[1] === 'FAILED' && shown[2], shown);
  check('終わらせるための長押しでは、FHS が変わらない', shown[3] === before[1], [before[1], shown[3]]);
  const still = await run(`await sleep(700);for(const b of [8,9]){await pad(b);await pad()}await sleep(400);return [!!document.querySelector('.result-page'),blank()]`);
  check('リザルトでは、E1・E2 でやり直さない', still[0] && !still[1], still);
  const again = await run(`all('button').find(b=>b.innerText.startsWith('始める前の画面へ')).click();await sleep(400);const bar=document.querySelector('.hud-column').innerText.match(/MEASURE\\s+(\\d+)/)?.[1];if(document.querySelector('.settings-overlay')){await pad(8);await pad()}await pad(10);await pad();const waits=!!(await until(blank));await until(playing);return [bar,waits]`);
  check('閉じて始めると、続きからではなく先頭から', again[0] === '0' && again[1], again);
  } else if (part === 'retry') {
  // STAGE FAILED の間は、E1 が違う配置、E2 が同じ配置。どちらも押したときに始まる
  await settings({ placement: 'random', placementSeed: 4242, suddenEnabled: false, lift: 0 });
  const seed = `(async()=>{const s=await invoke('settings_load');return JSON.parse(s[Object.keys(s).find(k=>k.endsWith('play-settings-v1'))]).placementSeed})()`;
  const hit = `for(let i=0;i<24;i++){await pad(i%7);await pad()}`;
  const green = `await pad(8);const g=(await until(()=>document.querySelector('.hs-list-numbers .green'),5000)).innerText;await pad();`;
  // 直前の E1 と合わせて「2回押し」にならないように、間を空ける
  const stop = `await sleep(400);await pad(8,9);await until(()=>${failed});await pad();`;
  const before = await run(`await pad(10);await pad();await until(playing);await sleep(2500);await pad(8);await pad(8,1);await pad(8);await pad();${hit}${green}return g`);
  const same = await run(`${stop}await sleep(200);const t=performance.now();await pad(9);await until(blank);const r=performance.now();await until(playing);const p=performance.now();await pad();await sleep(200);return [Math.round(r-t),Math.round(p-r),await ${seed}]`);
  check('E2 は、押したときに同じ配置で始まる。3秒の空白をはさむ', same[0] < 300 && Math.abs(same[1] - 3000) < 250 && same[2] === 4242, same);
  const after = await run(`await sleep(2500);${hit}${green}return g`);
  check('緑数字を引き継ぐ', after === before, [before, after]);
  const other = await run(`${stop}await sleep(200);const t=performance.now();await pad(8);await pad();await until(blank);const ms=performance.now()-t;await sleep(500);return [Math.round(ms),await ${seed}]`);
  check('E1 は、押したときに違う配置で始まる', other[0] < 600 && other[1] !== 4242, other);
  const held = await run(`await pad(8);const open=!!(await until(()=>document.querySelector('.settings-overlay')));await sleep(3500);const waits=blank()&&!playing();await pad();return [open,waits]`);
  check('やり直しの空白でも、E1 で設定が開き、その間は進まない', held[0] && held[1], held);
  const both = await run(`await until(playing);await sleep(300);${stop}await sleep(200);await pad(8,9);await sleep(600);return [${failed},blank()]`);
  check('STAGE FAILED の間に E1 と E2 を両方押しても、何も起きない', both[0] && !both[1], both);
  await run(`await pad();await until(()=>document.querySelector('.result-page')||blank())`);
  const runs = await run(`return await new Promise(ok=>{const q=indexedDB.open('iidx-shadow-trainer-runs-v1');q.onsuccess=()=>{const g=q.result.transaction('runs').objectStore('runs').getAll();g.onsuccess=()=>{ok(g.result.map(r=>[r.outcome,r.chartHash,r.placementSeed].join()));q.result.close()}}})`);
  check('同じ配置の2回は、同じ譜面の中断の記録になる', runs.length === 2 && new Set(runs).size === 1 && runs[0].startsWith('interrupted,') && runs[0].endsWith(',4242'), runs);
  } else if (part === 'away') {
  // 窓の切り替え。機器が外れたときは、前のまま続きから
  await settings({ suddenEnabled: false, lift: 0 });
  const away = `NATIVE({kind:'left'});`;
  const plug = (name) => `NATIVE({kind:'pad',name:${JSON.stringify(name)},buttons:12,axes:1,atSec:0});`;
  const gone = await run(`await pad(10);await pad();await until(blank);${away}await sleep(400);const wait=[blank(),playing(),${failed}];await pad(10);await pad();await until(playing);await sleep(3500);${away}await until(()=>${failed});await until(()=>document.querySelector('.result-page'));return [...wait,document.querySelector('.result-lamp').innerText]`);
  check('空白の間に窓を切り替えると、始まりを取りやめる', !gone[0] && !gone[1] && !gone[2], gone);
  check('再生中に窓を切り替えると、曲が終わって FAILED', gone[3] === 'FAILED', gone[3]);
  const unplugged = await run(`await sleep(700);all('button').find(b=>b.innerText.startsWith('始める前の画面へ')).click();await sleep(400);if(document.querySelector('.settings-overlay')){await pad(8);await pad()}await pad(10);await pad();await until(playing);await sleep(4500);${plug(null)}await sleep(400);const bar=()=>Number(document.querySelector('.hud-column').innerText.match(/MEASURE\\s+(\\d+)/)?.[1]);const s=[playing(),${failed},bar()];${plug('PHOENIXWAN 検証')}await sleep(200);await pad(10);await pad();const wait=blank();await until(playing);await sleep(3600);return [...s,wait,bar()]`);
  check('コントローラーが外れたときは止まるだけで、続きから始められる', !unplugged[0] && !unplugged[1] && unplugged[2] >= 1 && !unplugged[3] && unplugged[4] >= unplugged[2], unplugged);
  // 大会。前の版で作った、生成した譜面の大会も入れておく
  const cup = await run(`await pad(8,9);await until(()=>${failed});await pad();await new Promise((ok,no)=>{const q=indexedDB.open('iidx-shadow-trainer-bms-v1');q.onerror=no;q.onsuccess=()=>{const t=q.result.transaction('tournaments','readwrite');const host={id:'1'.repeat(32),name:'主催'};t.objectStore('tournaments').put({id:'OLD',entries:[],tournament:{id:'OLD',title:'前の大会',host,startsAt:1,endsAt:4e12,generator:'1',rules:{gaugeType:'normal',judgeTiming:'normal',placements:['regular']},songs:[{source:{kind:'generated',config:{}},chartHash:'0'.repeat(16)}]}});t.oncomplete=()=>{q.result.close();ok()}}});await until(()=>document.querySelector('.result-page'));await sleep(1100);all('button').find(b=>b.innerText.startsWith('始める前の画面へ')).click();await sleep(300);click('← ホーム');await sleep(400);all('.hub-card').find(c=>c.innerText.includes('カジュアル大会')).click();await until(()=>all('.weak-card').some(c=>c.innerText.includes('前の大会')));all('summary').find(x=>x.innerText.includes('大会を開く')).click();await until(()=>all('.bms-row').some(b=>b.innerText.includes('VERIFY SONG')));const card=all('.weak-card').find(c=>c.innerText.includes('前の大会'));return [all('button').some(b=>b.innerText.includes('今のトレーニング設定の譜面')),card.innerText.includes('BMS だけ'),[...card.querySelectorAll('button')].map(b=>b.innerText).join()]`);
  await shot('大会');
  check('大会の課題曲は BMS からだけ選ぶ。前の版の、生成した譜面の大会は対象外と出る', !cup[0] && cup[1] && cup[2] === '一覧から外す', cup);
  } else if (part === 'gauge') {
  const saved = (key) => `(async()=>{const s=await invoke('settings_load');return JSON.parse(s[Object.keys(s).find(k=>k.endsWith('play-settings-v1'))]).${key}})()`;
  const name = `document.querySelector('.gauge-row .hud-label').innerText.trim()`;
  // 何も叩かずに、ゲージがなくなるのを待つ
  await settings({ suddenEnabled: false, lift: 0, gaugeType: 'ex-hard', gaugeShift: 'end', placement: 'random', placementSeed: 4242 });
  const end = await run(`await pad(10);await pad();await until(playing);const from=${name};await until(()=>${failed},20000);const t=performance.now();await until(()=>document.querySelector('.result-page'));return [from,Math.round(performance.now()-t),document.querySelector('.result-lamp').innerText]`);
  check('「その場で終了」なら、ゲージが0になると STAGE FAILED', end[0].startsWith('EX-HARD') && Math.abs(end[1] - 1500) < 250 && end[2] === 'FAILED', end);
  await sleep(1200);
  await shot('リザルトのキー');
  // 鍵盤の番号は、0 から数える
  const tap = await run(`await pad(4);await sleep(100);await pad();await sleep(700);return [!!document.querySelector('.result-page'),blank(),await ${saved('placementSeed')}]`);
  check('リザルトの5鍵は、短く押すだけなら始める前の画面へ', !tap[0] && !tap[1] && tap[2] === 4242, tap);
  const toResult = `if(document.querySelector('.settings-overlay')){await pad(8);await pad()}if(!blank()&&!playing()){await pad(10);await pad()}await until(playing);await pad(8,9);await until(()=>${failed});await pad();await until(()=>document.querySelector('.result-page'));await sleep(1200);`;
  const hold = (key) => `const t=performance.now();await pad(${key});await until(blank);const ms=Math.round(performance.now()-t);await pad();await sleep(400);`;
  const same = await run(`${toResult}await pad(10);await pad();await pad(11);await pad();await sleep(400);const stay=!!document.querySelector('.result-page');${hold(6)}return [stay,ms,await ${saved('placementSeed')}]`);
  check('E3・E4 では何も起きず、7鍵を押し続けると同じ配置', same[0] && Math.abs(same[1] - 550) < 200 && same[2] === 4242, same);
  const other = await run(`${toResult}${hold(4)}return [ms,await ${saved('placementSeed')}]`);
  check('5鍵を押し続けると違う配置', Math.abs(other[0] - 550) < 200 && other[1] !== 4242, other);
  await settings({ gaugeShift: 'under' });
  const under = await run(`await pad(10);await pad();await until(playing);const seen=[];const end=performance.now()+25000;while(performance.now()<end&&!seen.at(-1)?.startsWith('NORMAL')){const n=${name};if(n!==seen.at(-1))seen.push(n);await sleep(30)}return [seen,playing()]`);
  await shot('下のゲージへ');
  check('「下のゲージへ」なら、EX-HARD → HARD → NORMAL と移って曲が続く', under[0].join() === 'EX-HARD,HARD,NORMAL' && under[1], under);
  // 最後のノーツの後
  await run(`await pad(8,9);await until(()=>${failed});await pad();await until(()=>document.querySelector('.result-page'));await sleep(1100);await pad(0);await pad();await sleep(400);`);
  const skip = await run(`click('← ホーム');await sleep(400);(await until(()=>all('button').find(b=>/^BMS 選曲$/.test(b.innerText.trim())&&b.offsetParent))).click();(await until(()=>all('.bms-row').find(b=>b.innerText.includes('VERIFY SONG')))).click();(await until(()=>all('button').find(b=>b.innerText.startsWith('この譜面を練習する')))).click();await sleep(500);if(document.querySelector('.settings-overlay')){await pad(8);await pad()}await pad(10);await pad();await until(()=>all('button').some(b=>b.innerText.startsWith('曲を終わらせる')));const poor=()=>Number(document.querySelector('.hud-column').innerText.match(/BP:(\\d+)/)[1]);await until(()=>poor()===16,15000);const on=!document.querySelector('.result-page');await pad(8);const seen=${failed};await until(()=>document.querySelector('.result-page'),1000);await pad();return [on,seen,document.querySelector('.result-page').innerText.includes('完走リザルト')]`);
  check('最後のノーツの後は、E1 を1回押すとリザルトへ進み、完走になる', skip[0] && !skip[1] && skip[2], skip);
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
  await run(`await pad();await pad(8,9);await until(()=>${failed});await pad()`);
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
