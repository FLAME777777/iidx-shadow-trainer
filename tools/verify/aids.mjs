/** AID-001〜010 の自動検証。ノーツの厚さ・数字・ハイスピードの目盛り・始まりの案内・中断を、本物の PC版で確かめる。`node tools/verify/aids.mjs [画面写しの保存先]` */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openApp, sleep } from './app.mjs';

const [, , shots = '', part] = process.argv;
if (!part) {
  // 互いに関係しない組に分けて、同時に流す
  const codes = await Promise.all(['play', 'stop', 'retry', 'bms', 'away', 'gauge', 'match', 'share', 'table', '11', '20', 'views'].map((p) => new Promise((r) => spawn(process.execPath, [process.argv[1], shots, p], { stdio: 'inherit' }).on('exit', r))));
  process.exit(codes.every((c) => c === 0) ? 0 : 1);
}
// 検証用の配布元は、この PC の中で動かす
process.env.SHADOW_TRAINER_LOCAL_LINKS = '1';
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'shadow-aids-'));
if (part === 'bms' || part === 'away' || part === 'gauge' || part === 'match') {
  // 公式の譜面は使わず、その場で作る
  const songs = path.join(data, 'songs');
  fs.mkdirSync(songs);
  // gauge と match は、16ノーツの短い曲
  const notes = Array.from({ length: part === 'gauge' || part === 'match' ? 4 : 40 }, (_, i) => `#${String(i + 1).padStart(3, '0')}${['18', '19', '11', '12', '13', '14', '15', '16'][i % 8]}:01010101`);
  fs.writeFileSync(path.join(songs, 'verify.bms'), ['#PLAYER 1', '#TITLE VERIFY SONG', '#ARTIST NONE', '#BPM 150', '#PLAYLEVEL 5', '#RANK 3', '#TOTAL 200', ...notes].join('\r\n'));
  fs.writeFileSync(path.join(data, 'song-folders.json'), JSON.stringify([{ id: 1, path: songs }]));
}
// share の曲と音も、その場で作る
const wav = (seconds, hz) => {
  const n = Math.round(seconds * 44100);
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(44100, 24); b.writeUInt32LE(88200, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((i * hz * 2 * Math.PI) / 44100) * 3000), 44 + i * 2);
  return b;
};
const chart = (title, first) => ['#PLAYER 1', `#TITLE ${title}`, '#ARTIST NONE', '#BPM 150', '#PLAYLEVEL 5', '#RANK 3', '#TOTAL 200', '#WAV01 key.wav', '#WAV02 bgm.wav', '#BMP01 bg.png', '#00101:02', ...Array.from({ length: 4 }, (_, i) => `#${String(i + 1).padStart(3, '0')}${[first, '19', '11', '12'][i]}:01010101`)].join('\r\n');
const local = path.join(data, 'songs', 'share.bms');
if (part === 'share') {
  const songs = path.join(data, 'songs');
  fs.mkdirSync(songs);
  fs.writeFileSync(local, chart('SHARE SONG', '18'));
  fs.writeFileSync(path.join(songs, 'key.wav'), wav(0.2, 880));
  fs.writeFileSync(path.join(songs, 'bgm.wav'), wav(120, 220));
  fs.writeFileSync(path.join(songs, 'bg.png'), Buffer.alloc(3_000_000));
  fs.writeFileSync(path.join(data, 'song-folders.json'), JSON.stringify([{ id: 1, path: songs }]));
}
const failed = `!!document.querySelector('.stage-failed')`;
const checks = [];
const check = (name, ok, seen) => (checks.push(ok), console.log(ok ? '合格' : '不合格', name, JSON.stringify(seen ?? '')));
const LIB = `const all=q=>[...document.querySelectorAll(q)];const click=t=>all('button').find(b=>b.innerText.trim().startsWith(t))?.click();const until=async(f,ms=15000)=>{const end=performance.now()+ms;while(performance.now()<end){const v=await f();if(v)return v;await sleep(30)}throw new Error('こない: '+f)};
const playing=()=>all('button').some(b=>b.innerText.startsWith('一時停止'));window.held??={};const blank=()=>all('button').some(b=>b.innerText.startsWith('開始を取りやめる'));
const pad=async(...on)=>{const {nowSec}=await invoke('clock');for(let button=0;button<12;button++)if(on.includes(button)!==!!held[button]){held[button]=on.includes(button);NATIVE({kind:'button',button,down:held[button],atSec:nowSec})}await sleep(120)};
const canvas=()=>document.querySelector('.playfield-canvas');
/* BMS 選曲。いちばん上まで戻ってから、帯を名前で選んで開く */
const bar=t=>all('.wheel-item').find(e=>e.innerText.includes(t));const bars=()=>all('.wheel-item').map(e=>e.innerText.replace(/\\s+/g,' '));
const select=async t=>{const b=await until(()=>bar(t));if(!b.classList.contains('current')){b.click();await until(()=>bar(t)?.classList.contains('current'));await sleep(350)}};const enter=async t=>{await select(t);bar(t).click();await sleep(300)};
const openBms=async()=>{click('← ホーム');await sleep(400);(await until(()=>all('button').find(b=>/^BMS 選曲$/.test(b.innerText.trim())&&b.offsetParent))).click();await until(()=>document.querySelector('.song-wheel'));await sleep(200);click('あとで決める');for(let b;(b=all('button').find(x=>x.innerText==='← 戻る'));){b.click();await sleep(200)}};
const count=(test,box)=>{const c=canvas(),x=Math.round(c.width*box[0]),y=Math.round(c.height*box[1]);const d=c.getContext('2d').getImageData(x,y,Math.round(c.width*box[2])-x,Math.round(c.height*box[3])-y).data;let n=0;for(let i=0;i<d.length;i+=4)if(test(d[i],d[i+1],d[i+2]))n++;return n};
const green=(r,g,b)=>g>180&&r<120&&b<170;const gold=(r,g,b)=>r>200&&g>150&&g<215&&b<120;
/* SUDDEN+ のすぐ下の、矢印が出る高さ */const ARROW=[0,0.215,1,0.25];const list=()=>{const e=document.querySelector('.hs-list');if(!e)return null;const a=e.getBoundingClientRect(),m=e.querySelector('i').getBoundingClientRect(),t=e.querySelector('.hs-list-bar > div').getBoundingClientRect(),c=canvas().getBoundingClientRect();return {gap:Math.round(Math.min(Math.abs(a.left-c.right),Math.abs(a.right-c.left))),width:a.width/innerHeight*1080,height:a.height/innerHeight*1080,inside:a.left>=0&&a.right<=innerWidth&&a.top>=0&&a.bottom<=innerHeight,at:(t.bottom-(m.top+m.bottom)/2)/t.height,now:e.querySelector('.hs-list-now b').innerText,numbers:!!e.querySelector('.hs-list-numbers')}};`;
const app = await openApp(data, { port: 9480 + ['play', 'stop', 'retry', 'bms', 'away', 'gauge', 'match', 'share', 'table', '11', '20', 'views'].indexOf(part) });
await app.ready();
const run = (code) => app.run(LIB + code);
const size = (width, height) => app.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
const shot = async (name) => shots && fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from((await app.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
const settings = async (patch) => {
  await run(`let s;const k=await until(async()=>{s=await invoke('settings_load');return Object.keys(s).find(k=>k.endsWith('play-settings-v1'))});await invoke('settings_save',{changes:{[k]:JSON.stringify({...JSON.parse(s[k]),...${JSON.stringify(patch)}})}});setTimeout(()=>location.reload(),20)`);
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
  const again = await run(`all('button').find(b=>b.innerText.startsWith('始める前の画面へ')).click();await sleep(400);const from=document.querySelector('.hud-column').innerText.match(/MEASURE\\s+(\\d+)/)?.[1];if(document.querySelector('.settings-overlay')){await pad(8);await pad()}await pad(10);await pad();const waits=!!(await until(blank));await until(playing);return [from,waits]`);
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
  const held = await run(`await pad(8);const open=!!(await until(()=>document.querySelector('.hs-list')))&&!document.querySelector('.option-menu');await sleep(3500);const waits=blank()&&!playing();await pad();return [open,waits]`);
  check('やり直しの空白で E1 を押している間は、ハイスピードの目盛りが出て、進まない', held[0] && held[1], held);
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
  const unplugged = await run(`await sleep(700);all('button').find(b=>b.innerText.startsWith('始める前の画面へ')).click();await sleep(400);if(document.querySelector('.settings-overlay')){await pad(8);await pad()}await pad(10);await pad();await until(playing);await sleep(4500);${plug(null)}await sleep(400);const measure=()=>Number(document.querySelector('.hud-column').innerText.match(/MEASURE\\s+(\\d+)/)?.[1]);const s=[playing(),${failed},measure()];${plug('PHOENIXWAN 検証')}await sleep(200);await pad(10);await pad();const wait=blank();await until(playing);await sleep(3600);return [...s,wait,measure()]`);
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
  const under = await run(`await pad(10);await pad();await until(playing);const seen=[];const end=performance.now()+25000;while(performance.now()<end&&!seen.at(-1)?.startsWith('ASSIST')){const n=${name};if(n!==seen.at(-1))seen.push(n);await sleep(30)}return [seen,playing()]`);
  await shot('下のゲージへ');
  check('「下のゲージへ」なら、EX-HARD → HARD → ASSIST EASY（NORMAL と EASY は80%に届いていない）と移って曲が続く', under[0].join() === 'EX-HARD,HARD,ASSIST EASY' && under[1], under);
  // 最後のノーツの後
  await run(`await pad(8,9);await until(()=>${failed});await pad();await until(()=>document.querySelector('.result-page'));await sleep(1100);await pad(0);await pad();await sleep(400);`);
  const skip = await run(`await openBms();await enter('手元の譜面');await enter('VERIFY SONG');await until(()=>all('button').some(b=>b.innerText.startsWith('曲を終わらせる')));const poor=()=>Number(document.querySelector('.hud-column').innerText.match(/BP:(\\d+)/)[1]);await until(()=>poor()===16,15000);const on=!document.querySelector('.result-page');await pad(8);const seen=${failed};await until(()=>document.querySelector('.result-page'),1000);await pad();return [on,seen,document.querySelector('.result-page').innerText.includes('完走リザルト')]`);
  check('最後のノーツの後は、E1 を1回押すとリザルトへ進み、完走になる', skip[0] && !skip[1] && skip[2], skip);
  } else if (part === 'match') {
  const { runnerImport } = await import('vite');
  const load = async (file) => (await runnerImport(file)).module;
  const [bms, versus, arena, { ArenaClient }] = await Promise.all(['./src/engine/bms/bmsChart.ts', './src/engine/versus/tournament.ts', './tools/arena/server.ts', './src/engine/arena/client.ts'].map(load));
  // ゲージを参加者が決める大会と、主催者が決めていた前の版の大会
  const bytes = fs.readFileSync(path.join(data, 'songs', 'verify.bms'));
  const source = { kind: 'bms', md5: createHash('md5').update(bytes).digest('hex'), title: 'VERIFY SONG', artist: 'NONE', level: '5' };
  const songs = [versus.songOf(source, bms.bmsToChart(bms.readBmsChart(new Uint8Array(bytes)).data, source))];
  const cup = (title, rules) => versus.createTournament({ title, host: { id: '1'.repeat(32), name: '主催' }, startsAt: Date.now() - 60_000, days: 7, songs, rules: { judgeTiming: 'normal', placements: ['regular'], ...rules } });
  const cups = [cup('今の大会', { clearRates: { failed: 950, 'assist-easy': 975, easy: 1000, normal: 1000, hard: 1030, 'ex-hard': 1100, 'full-combo': 1200 } }), cup('前の版の大会', { gaugeType: 'hard' }), cup('前の版の倍率の大会', { gaugeRates: { 'assist-easy': 90, easy: 95, normal: 100, hard: 105, 'ex-hard': 110 } })].map((tournament) => ({ id: tournament.id, tournament, entries: [] }));
  // 倍率を掛けると同点（22）になる2人。BP は違う
  const other = (name, exScore, bp, stage) => ({ player: { id: (name === 'P' ? 'a' : 'b').repeat(32), name }, results: [{ exScore, bp, stage, lamp: 'FAILED', placement: 'regular', playedAt: Date.now(), verified: true, notes: [] }] });
  cups[0].entries.push(other('P', 22, 9, 'normal'), other('Q', 20, 3, 'ex-hard'));
  await settings({ suddenEnabled: false, lift: 0, gaugeType: 'normal', gaugeShift: 'end' });
  await run(`await new Promise((ok,no)=>{const q=indexedDB.open('iidx-shadow-trainer-bms-v1');q.onerror=no;q.onsuccess=()=>{const t=q.result.transaction('tournaments','readwrite');for(const c of ${JSON.stringify(cups)})t.objectStore('tournaments').put(c);t.oncomplete=()=>{q.result.close();ok()}}})`);
  const cardOf = (title) => `all('.weak-card').find(c=>c.querySelector('strong').innerText==='${title}')`;
  const openCup = `click('← ホーム');await sleep(400);click('ホーム');await sleep(200);all('.hub-card').find(c=>c.innerText.includes('カジュアル大会')).click();await until(()=>${cardOf('今の大会')});click('あとで決める');await sleep(100);`;
  const press = (title, text) => `[...${cardOf(title)}.querySelectorAll('button')].find(b=>b.innerText===${JSON.stringify(text)}).click();await sleep(150);`;
  const pills = (title) => `[...${cardOf(title)}.querySelectorAll('.pill')].map(b=>[b.innerText,b.getAttribute('aria-pressed')==='true',b.disabled])`;
  const hits = `[...document.querySelector('.hud-column').innerText.matchAll(/(?:PG|GR|GD):(\\d+)/g)].reduce((n,m)=>n+Number(m[1]),0)`;
  const label = `document.querySelector('.gauge-row .hud-label').innerText.trim()`;
  const mash = `await pad(0,1,2,3,4,5,6);await pad();`;
  const begin = `await sleep(500);if(document.querySelector('.settings-overlay')){await pad(8);await pad()}await pad(10);await pad();`;
  const first = await run(`${openCup}const before=${pills('今の大会')};${press('今の大会', 'EX-HARD')}return [before,${pills('今の大会')},${pills('前の版の大会')}.length]`);
  await shot('大会のゲージ');
  check('大会は、曲の前に自分でゲージを決める。初めは「ノーツが反応しなくなる」', first[0][0][1] && first[0][3].join() === 'ノーツが反応しなくなる,true,false' && first[0][4].join() === '次のゲージへ移る,false,false' && first[1][2][1] && !first[1][4][2] && first[2] === 0, first);
  const toResult = `await until(()=>document.querySelector('.result-page'),12000);`;
  const freeze = await run(`${press('今の大会', '挑戦する')}${begin}await until(()=>${label}.includes('DEAD'),12000);const failed=${failed};let n=0;while(!document.querySelector('.result-page')&&n<30){${mash}n++;if(n===4)window.seen=${hits}}${toResult}return [failed,window.seen,n,document.querySelector('.result-lamp').innerText,document.querySelector('.result-page').innerText.includes('完走リザルト'),document.querySelector('.result-page').innerText.match(/EX SCORE\\s+(\\d+)/)?.[1]]`);
  await shot('反応しなくなったリザルト');
  check('ゲージがなくなると、押してもノーツが反応しない。曲は最後まで流れて FAILED になる', !freeze[0] && freeze[1] === 0 && freeze[2] > 4 && freeze[3] === 'FAILED' && freeze[4] && freeze[5] === '0', freeze);
  await sleep(1100);
  const under = await run(`await pad(0);await pad();await sleep(400);${openCup}const kept=(await until(()=>${cardOf('今の大会')}.innerText.includes('自己ベスト')&&${cardOf('今の大会')})).innerText.match(/自己ベスト EX \\d+（\\S+?）/)?.[0];${press('今の大会', 'EX-HARD')}${press('今の大会', '次のゲージへ移る')}${press('今の大会', '挑戦する')}${begin}await until(()=>${label}==='HARD',12000);let n=0;for(let i=0;i<8;i++){${mash}n=Math.max(n,document.querySelector('.hud-column')?${hits}:0)}${toResult}return [kept,n]`);
  check('「次のゲージへ移る」なら HARD になり、ノーツも反応する。どちらも大会の記録になる', under[0] === '自己ベスト EX 0（FAILED）' && under[1] > 0, under);
  await sleep(1100);
  const rated = await run(`await pad(0);await pad();await sleep(400);${openCup}const card=${cardOf('今の大会')};const cells=[...card.querySelectorAll('tbody tr')].map(r=>[...r.cells].slice(0,5).map(x=>x.innerText).join());return [card.innerText.match(/倍率 [^／]+/)?.[0].trim(),[...card.querySelectorAll('th')].map(x=>x.innerText).slice(2,4),cells,${cardOf('前の版の倍率の大会')}.innerText.includes('前の版の決まり。終わったときのゲージで掛ける')]`);
  await shot('倍率のある大会');
  check('倍率が ON の大会は、達成した段階の倍率を掛けた合計点で並ぶ。同点なら BP が違っても同じ順位。前の版の大会は前の決まりのまま', rated[3] && rated[0]?.includes('EX-HARD ×1.100') && rated[0].includes('達成なし ×0.950') && rated[1].join() === '合計点,合計 EX' && ['1,P,22,22,9', '1,Q,22,20,3'].every((row) => rated[2].includes(row)), rated);
  await sleep(1100);
  const old = await run(`${press('前の版の大会', '挑戦する')}${begin}await until(()=>${label}.includes('DEAD'),12000);let n=0;for(let i=0;i<3;i++){${mash}n=Math.max(n,document.querySelector('.hud-column')?${hits}:0)}${toResult}return [document.querySelector('.result-page').innerText.includes('HARD')]`);
  check('前の版の大会は、主催者の決めたゲージのまま遊べる', old[0], old);
  await sleep(1100);
  // アリーナ。相手は、この検証の中で動かす
  const server = await arena.startArenaServer(0, '127.0.0.1');
  const rival = new ArenaClient();
  try {
    const code = await run(`await pad(0);await pad();await sleep(400);click('← ホーム');await sleep(400);click('ホーム');await sleep(200);all('.hub-card').find(c=>c.innerText.includes('アリーナを開く')).click();await sleep(300);const type=(e,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,v);e.dispatchEvent(new Event('input',{bubbles:true}))};const boxes=await until(()=>{const b=all('.bms-tools input[type=text]');return b.length>=3&&b});type(boxes[0],'A');type(boxes[1],'127.0.0.1:${server.port}');await sleep(100);click('部屋を作る');const code=(await until(()=>document.querySelector('.arena-code'))).innerText;(await until(()=>all('.bms-row').find(b=>b.innerText.includes('VERIFY SONG')))).click();type(document.querySelector('[aria-label="部屋の人数"] input'),'5');await sleep(200);all('[aria-label="1曲ごとの得点"] button')[1].click();await until(()=>all('[aria-label="1曲ごとの得点"] label').length===5);type(document.querySelector('[aria-label="1曲ごとの得点"] input'),'5');await sleep(200);[...document.querySelectorAll('[aria-label="倍率"] button')][0].click();await until(()=>document.querySelector('[aria-label="倍率"] label'));type(all('[aria-label="倍率"] label').find(l=>l.innerText.startsWith('EX-HARD')).querySelector('input'),'1.1');await until(()=>all('button').find(b=>b.innerText==='準備完了'&&!b.disabled));return code`);
    rival.connect(`127.0.0.1:${server.port}`, code, 'B');
    const until = async (test) => { for (let i = 0; i < 100; i++) { const v = test(); if (v) return v; await sleep(100); } throw new Error(`こない: ${test}`); };
    await until(() => rival.baseChart());
    check('アリーナの倍率・人数・順位ごとの得点は、部屋主が始める前に決め、相手にも届く。曲数は人数分になる', await until(() => { const r = rival.getState().room; return r.ratesOn && r.rates['ex-hard'] === 1100 && r.size === 5 && r.points.join() === '5,2,1,0,0' && r.songTotal === 2; }), [rival.getState().room.size, rival.getState().room.points, rival.getState().room.rates]);
    rival.ready(true, { placement: 'regular', gaugeType: 'hard', gaugeShift: 'under' });
    const lobby = await run(`all('button').find(b=>b.innerText==='あとで決める')?.click();await sleep(150);const one=(t)=>all('button').find(b=>b.innerText===t).click();one('EX-HARD');await sleep(100);one('準備完了');await until(()=>all('li').filter(l=>l.innerText.includes('準備完了（')).length===2);return all('li').filter(l=>l.innerText.includes('準備完了（')).map(l=>l.innerText)`);
    await shot('アリーナの準備');
    check('アリーナは、準備完了のときに各自がゲージを決め、部屋の全員に見える', lobby[0].includes('EX-HARD・なくなったらノーツが反応しなくなる') && lobby[1].includes('HARD・なくなったら次のゲージへ移る'), lobby);
    const fight = await run(`click('対戦を始める');await until(()=>document.querySelector('.gauge-row')&&${label}.includes('DEAD'),20000);const a=${hits};for(let i=0;i<8;i++){${mash}}return [a,${hits},!!document.querySelector('.playfield-canvas')&&!document.querySelector('.result-page')]`);
    const seen = await until(() => rival.getState().room.players.find((p) => p.name === 'A' && p.progress?.dead));
    await shot('アリーナで反応しなくなった');
    check('対戦中も、なくなると反応しなくなる。曲は流れ続け、相手には点数が止まって見える', fight[0] === 0 && fight[1] === 0 && fight[2] && seen.progress.exScore === 0 && seen.progress.gauge === 0, [fight, seen.progress]);
    rival.send({ type: 'retire' });
    const done = await run(`${toResult}await sleep(300);const row=()=>[...document.querySelectorAll('.arena-table tr')].map(r=>[...r.cells].map(c=>c.innerText));return row()`);
    const final = await until(() => rival.getState().room.phase === 'result' && rival.getState().room.players);
    check('曲が終わると、1位に決めた得点（5点）が入り、棄権した人は0点', final.map((p) => [p.name, p.points, p.total, p.place]).join('/') === 'A,5,5,1/B,0,0,2', [done, final.map((p) => [p.name, p.rank, p.points, p.total, p.verified, p.remarks])]);
    const next = await run(`const go=await until(()=>all('button').find(b=>b.innerText==='部屋に戻る'));go.click();await sleep(500);const t=document.querySelector('.arena-table')?.innerText;(await until(()=>all('button').find(b=>b.innerText==='次の曲へ'))).click();await until(()=>all('li').find(l=>l.innerText.includes('合計 5点')));click('あとで決める');await sleep(200);return [t,all('li').filter(l=>l.innerText.includes('合計')).map(l=>l.innerText)]`);
    await shot('アリーナの合計点');
    check('合計点は、次の対戦へ引き継がれる', next[1].length === 2 && next[1][0].includes('合計 5点（1位）') && next[0].includes('合計点（1/2曲）') && next[0].includes('×0.950'), next);
    const turn = await run(`return [all('h3').map(h=>h.innerText).find(t=>t.includes('曲目の譜面')),!!all('button').find(b=>b.innerText==='対戦を始める')?.disabled]`);
    check('2曲目は、もう1人が選ぶ番になる', turn[0] === '2曲目の譜面（Bが選ぶ番）' && turn[1], turn);
    rival.proposeChart({ source, judgeTiming: 'normal' }, bms.readBmsChart(new Uint8Array(bytes)).data);
    await until(() => rival.baseChart());
    rival.ready(true, { placement: 'regular', gaugeType: 'normal', gaugeShift: 'under' });
    const last = await run(`(await until(()=>all('button').find(b=>b.innerText==='準備完了'&&!b.disabled))).click();(await until(()=>all('button').find(b=>b.innerText==='対戦を始める'&&!b.disabled))).click();await until(()=>document.querySelector('.gauge-row')&&!document.querySelector('.result-page'),20000);return true`);
    rival.send({ type: 'retire' });
    // 1打も叩かないと成績が残らず、部屋は15秒待って切断とみなす
    const over = await run(`for(let i=0;i<60&&!document.querySelector('.result-page');i++){${mash}await sleep(300)}await until(()=>document.querySelector('.result-page'));(await until(()=>all('button').find(b=>b.innerText==='部屋に戻る'))).click();const h=await until(()=>all('h3').map(x=>x.innerText).find(t=>t==='最終結果'));all('button').find(b=>b.innerText==='あとで決める')?.click();await sleep(150);return [h,document.querySelector('.arena-table').innerText,!!all('button').find(b=>b.innerText==='次の試合へ')]`);
    await shot('アリーナの最終結果');
    check('人数分の曲が終わると、最終結果になる', last && over[1].includes('合計点（2/2曲）') && over[1].includes('10点（1位）') && over[2], over);
  } finally {
    rival.disconnect();
    server.close();
  }
  } else if (part === 'share') {
  // PC版を2つ開き、片方だけが持っている曲で対戦する。曲も配布元も、この場で作った物
  const { execFileSync } = await import('node:child_process');
  const http = await import('node:http');
  const site = path.join(data, 'site');
  fs.mkdirSync(path.join(site, '曲'), { recursive: true });
  fs.writeFileSync(path.join(site, '曲', 'link.bme'), chart('LINK SONG', '18'));
  fs.writeFileSync(path.join(site, '曲', 'key.wav'), wav(0.2, 880));
  fs.writeFileSync(path.join(site, '曲', 'bgm.wav'), wav(3, 220));
  execFileSync('C:\\Windows\\System32\\tar.exe', ['-c', '--format=7zip', '-f', 'song.7z', '曲'], { cwd: site });
  execFileSync('C:\\Windows\\System32\\tar.exe', ['-c', '--format=zip', '-f', 'song.zip', '曲'], { cwd: site });
  const pages = { '/page': ['text/html', Buffer.from('<html><body><a href="/files/song.7z">本体</a> <a href="https://mega.nz/file/x">予備</a> <a href="/about">説明</a></body></html>')], '/diff.bms': ['text/plain', Buffer.from(chart('LINK SONG [ANOTHER]', '13').replace('#00219', '#00218'))], '/song.zip': ['application/zip', fs.readFileSync(path.join(site, 'song.zip'))], '/files/song.7z': ['application/octet-stream', fs.readFileSync(path.join(site, 'song.7z'))] };
  const web = http.createServer((q, a) => (pages[q.url] ? a.writeHead(200, { 'content-type': pages[q.url][0] }).end(pages[q.url][1]) : a.writeHead(404).end()));
  await new Promise((ok) => web.listen(0, '127.0.0.1', ok));
  const at = `http://127.0.0.1:${web.address().port}`;
  const { runnerImport } = await import('vite');
  const server = await (await runnerImport('./tools/arena/server.ts')).module.startArenaServer(0, '127.0.0.1');
  const theirs = fs.mkdtempSync(path.join(os.tmpdir(), 'shadow-aids-b-'));
  const second = await openApp(theirs, { port: 9479 });
  try {
    await second.ready();
    const b = (code) => second.run(LIB + code);
    await second.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
    const shotB = async (name) => shots && fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from((await second.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    const type = `const type=(e,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,v);e.dispatchEvent(new Event('input',{bubbles:true}))};const one=t=>all('button').find(x=>x.innerText===t&&!x.disabled);`;
    const enter = (name) => `${type}click('← ホーム');await sleep(400);all('.hub-card').find(c=>c.innerText.includes('アリーナを開く')).click();const boxes=await until(()=>{const b=all('.bms-tools input[type=text]');return b.length>=3&&b});click('あとで決める');type(boxes[0],'${name}');type(boxes[1],'127.0.0.1:${server.port}');await sleep(100);`;
    await settings({ suddenEnabled: false, lift: 0 });
    const code = await run(`${enter('A')}click('部屋を作る');const code=(await until(()=>document.querySelector('.arena-code'))).innerText;(await until(()=>all('.bms-row').find(b=>b.innerText.includes('SHARE SONG')))).click();await until(()=>one('準備完了'));return code`);
    // 渡す側の曲が一時的に読めないと、理由が出て、準備完了にはできない
    fs.renameSync(local, `${local}.away`);
    const refused = await b(`${enter('B')}const box=boxes[2];type(box,'${code}');await sleep(100);all('button').find(x=>x.innerText==='入る').click();await until(()=>document.querySelector('.song-transfer .error-text'));return [document.querySelector('.song-transfer').innerText,!!one('準備完了'),!!one('音なしで遊ぶ')]`);
    await shotB('曲を受け取れない');
    check('渡す側が曲を読めないと、受け取る側に理由と「やり直す」「音なしで遊ぶ」が出る', refused[0].includes('受け取れませんでした') && refused[0].includes('やり直す') && !refused[1] && refused[2], refused);
    fs.renameSync(`${local}.away`, local);
    const got = await b(`${type}one('やり直す').click();const seen=[];await until(()=>{const t=document.querySelector('.song-transfer')?.innerText??'';if(t&&seen.at(-1)!==t)seen.push(t);return t.includes('受け取りました')},30000);return [seen,!!one('準備完了'),all('li').map(l=>l.innerText).find(t=>t.startsWith('B'))]`);
    await shotB('曲を受け取った');
    check('やり直すと、進み具合を見せながら受け取り、準備完了にできる。画像は渡さない', got[0].some((t) => t.includes('受け取っています')) && got[0].at(-1).includes('10.1MB') && got[1], [got[0].length, got[0].at(-1), got[2]]);
    const mine = await run(`return await until(()=>all('li').map(l=>l.innerText).find(t=>t.startsWith('B')&&t.includes('受け取り済み')))`);
    check('部屋の全員に、受け取り済みと見える', !!mine, mine);
    // 音の出口へ渡した音の大きさを数える。120秒の曲は 42MB になる
    await b(`${type}window.loaded=[];const f=window.fetch;window.fetch=(u,i)=>{if(String(u?.url??u).endsWith('/sound_load'))loaded.push(i.body.byteLength??i.body.length);return f(u,i)};one('準備完了').click()`);
    await run(`${type}one('準備完了').click();(await until(()=>one('対戦を始める'))).click()`);
    const sound = await b(`await until(()=>canvas()&&document.querySelector('.gauge-row'),20000);await until(()=>loaded.some(n=>n>4e7),15000);return loaded`);
    const mash = `await pad(0,1,2,3,4,5,6);await pad();`;
    const play = `for(let i=0;i<60&&!document.querySelector('.result-page');i++){${mash}await sleep(300)}await until(()=>document.querySelector('.result-page'));(await until(()=>all('button').find(b=>b.innerText==='部屋に戻る'))).click();return (await until(()=>all('h3').some(h=>h.innerText.startsWith('結果'))&&document.querySelector('.arena-table'))).innerText`;
    const tables = await Promise.all([run(play), b(play)]);
    await shotB('曲を受け取った対戦の結果');
    check('持っていなかった人も、曲の音つきで遊べ、2人とも成績が認められる', tables.every((t) => /\+1/.test(t) && !t.includes('確認できず')), [sound, tables[1]]);
    const kept = await b(`${type}one('部屋を出る').click();await sleep(300);await openBms();const top=bars();await enter('曲と難易度表を追加する');const d=await until(()=>all('details').find(d=>d.innerText.includes('アプリの中に置いた曲')));d.open=true;await sleep(150);return [d.innerText,top]`);
    await shotB('受け取った曲の一覧');
    check('受け取った曲は、初めの設定では部屋を出ると残らない。選曲の一覧にも出ない', !kept[0].includes('SHARE SONG') && !kept[1].some((t) => t.includes('手元の譜面 1')), kept);

    // 配布元から読み込む
    const open = `${type}const box=()=>all('.song-link').at(-1);const load=async(u)=>{const p=box();type(p.querySelector('input[type=url]'),u);await sleep(80);[...p.querySelectorAll('button')].find(x=>x.innerText==='リンクから読み込む').click();await sleep(80);await until(()=>!p.innerText.includes('読み込んでいます'));await sleep(80);return p.innerText};`;
    const page = await b(`${open}const none=await load('${at}/none');const page=await load('${at}/page');return [none,page]`);
    await shotB('配布ページの候補');
    check('404 は理由と「ブラウザで開く」が出る。配布ページなら、中の書庫が候補になる', page[0].includes('HTTP 404') && page[0].includes('ブラウザで開く') && page[1].includes('本体') && page[1].includes('これを読み込む') && page[1].includes('予備') && page[1].includes('ブラウザで開いて保存する') && !page[1].includes('説明 '), page);
    const seven = await b(`${open}[...box().querySelectorAll('button')].find(x=>x.innerText==='これを読み込む').click();const row=await until(()=>box().innerText.includes('LINK SONG')&&box());const first=row.innerText;const diff=await load('${at}/diff.bms');const zip=await load('${at}/song.zip');click('← 選曲へ戻る');await sleep(200);await enter('手元の譜面');return [first,diff,zip,bars()]`);
    await shotB('リンクから読み込んだ曲');
    check('7z と zip を開いて選曲の一覧に入る。差分だけのリンクは、前に読んだ曲の音と合わせる', seven[0].includes('LINK SONG') && seven[1].includes('1 譜面') === false && seven[1].includes('LINK SONG [ANOTHER]') && seven[2].includes('LINK SONG') && seven[3].filter((t) => t.includes('LINK SONG')).length === 2, seven);
    const listen = await b(`loaded.length=0;await enter('ANOTHER');await until(()=>loaded.filter(n=>n>1e6&&n<2e6).length===1);return loaded.slice(-2)`);
    check('リンクから読み込んだ差分が、曲の音つきで遊べる', listen.length === 2, listen);
    check('受け取る側でも、エラーが出ない', second.errors.length === 0, second.errors);
  } finally {
    await second.close();
    fs.rmSync(theirs, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    web.close();
    server.close();
  }
  } else if (part === 'table') {
  // 難易度表も配布元も、この場で作った物。表の曲を、1つも持っていないところから選ぶ
  const { execFileSync } = await import('node:child_process');
  const { createHash } = await import('node:crypto');
  const http = await import('node:http');
  const site = path.join(data, 'site');
  const pack = (name, title, first, seconds) => {
    fs.mkdirSync(path.join(site, name), { recursive: true });
    fs.writeFileSync(path.join(site, name, 'a.bme'), chart(title, first));
    fs.writeFileSync(path.join(site, name, 'key.wav'), wav(0.2, 880));
    fs.writeFileSync(path.join(site, name, 'bgm.wav'), wav(seconds, 220));
    execFileSync('C:\\Windows\\System32\\tar.exe', ['-c', '--format=7zip', '-f', `${name}.7z`, name], { cwd: site });
    return fs.readFileSync(path.join(site, `${name}.7z`));
  };
  const one = pack('one', 'TABLE SONG', '18', 3);
  const slow = pack('slow', 'SLOW SONG', '12', 40);
  const cup = pack('cup', 'CUP SONG', '13', 3);
  const edit = pack('edit', 'EDIT SONG', '14', 3);
  const diff = chart('TABLE SONG [ANOTHER]', '13').replace('#00219', '#00218');
  const md5 = (t) => createHash('md5').update(t).digest('hex');
  const hits = [];
  let at = '';
  const row = (title, text, url, url_diff = '') => ({ level: '1', title, artist: 'NONE', md5: md5(text), url: url && at + url, url_diff: url_diff && at + url_diff });
  const web = http.createServer((q, a) => {
    hits.push(q.url);
    const send = (type, body) => a.writeHead(200, { 'content-type': type, 'access-control-allow-origin': '*', 'content-length': body.length }).end(body);
    const json = (v) => send('application/json', Buffer.from(JSON.stringify(v)));
    if (q.url === '/header.json') return json({ name: '検証の表', symbol: 'v', data_url: 'data.json' });
    if (q.url === '/data.json') return json([row('TABLE SONG', chart('TABLE SONG', '18'), '/page'), row('TABLE SONG [ANOTHER]', diff, '/page', '/diff.bms'), row('DEAD SONG', 'x', '/none'), row('BARE SONG', 'y', ''), row('SLOW SONG', chart('SLOW SONG', '12'), '/slow.7z'), row('CUP SONG', chart('CUP SONG', '13'), '/cup.7z'), row('EDIT SONG', chart('EDIT SONG', '14'), '/edit.7z')]);
    if (q.url === '/page') return send('text/html', Buffer.from('<html><body>TABLE SONG <a href="/bga.7z">BGA</a> <a href="/one.7z">本体</a></body></html>'));
    if (q.url === '/one.7z') return send('application/octet-stream', one);
    if (q.url === '/cup.7z') return send('application/octet-stream', cup);
    if (q.url === '/edit.7z') return send('application/octet-stream', edit);
    if (q.url === '/diff.bms') return send('text/plain', Buffer.from(diff));
    if (q.url === '/slow.7z') {
      a.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': slow.length });
      let sent = 0;
      const id = setInterval(() => {
        if (sent >= slow.length || a.destroyed) return clearInterval(id), a.end();
        a.write(slow.subarray(sent, (sent += Math.ceil(slow.length / 20))));
      }, 150);
      return;
    }
    a.writeHead(404).end();
  });
  await new Promise((ok) => web.listen(0, '127.0.0.1', ok));
  at = `http://127.0.0.1:${web.address().port}`;
  const { runnerImport } = await import('vite');
  const server = await (await runnerImport('./tools/arena/server.ts')).module.startArenaServer(0, '127.0.0.1');
  const { ArenaClient } = (await runnerImport('./src/engine/arena/client.ts')).module;
  const rival = new ArenaClient();
  const until = async (test) => { for (let i = 0; i < 150; i++) { const v = test(); if (v) return v; await sleep(100); } throw new Error(`こない: ${test}`); };
  try {
    await settings({ suddenEnabled: false, lift: 0 });
    const L = `const type=(e,v)=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,v);e.dispatchEvent(new Event('input',{bubbles:true}))};const one=t=>all('button').find(x=>x.innerText===t&&!x.disabled);const rowOf=t=>all('.bms-row').find(b=>b.innerText.includes(t));const pickTable=async()=>{const s=await until(()=>all('.mode-pills .pill').find(b=>b.innerText.includes('検証の表'))??all('select').find(s=>s.offsetParent&&[...s.options].some(o=>o.text.includes('検証の表'))));if(s.tagName==='BUTTON'){s.click();return sleep(200)}const o=[...s.options].find(o=>o.text.includes('検証の表'));Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,o.value);s.dispatchEvent(new Event('change',{bubbles:true}));await sleep(200)};`;
    const listed = await run(`${L}await openBms();await enter('曲と難易度表を追加する');const box=await until(()=>document.querySelector('input[aria-label="難易度表のページの URL"]'));box.closest('details').open=true;await sleep(80);type(box,'${at}/header.json');await sleep(80);click('URL から追加');await until(()=>document.querySelector('.home-container').innerText.includes('検証の表'));click('← 選曲へ戻る');await sleep(200);await enter('検証の表');await enter('すべてのレベル');return bars()`);
    await shot('表の一覧');
    check('持っていない表の曲も一覧に並び、未取得・入手先なしが見分けられる', listed.length === 7 && listed.filter((t) => t.includes('未取得')).length === 6 && listed.find((t) => t.includes('BARE')).includes('入手先なし'), listed);
    const dead = await run(`${L}await enter('DEAD SONG');await until(()=>bar('やり直す'));return [document.querySelector('.song-fetch').innerText,bars().join()]`);
    await shot('取得できない');
    check('取得できないときは、理由が出て、やり直す・ブラウザで開く先・検索を、輪の中から選べる', ['リンクが切れています', 'やり直す', '配布元のページ', '検索する'].every((t) => dead[0].includes(t)) && ['やり直す', 'ブラウザで開く', '検索する', '閉じる'].every((t) => dead[1].includes(t)), dead);
    hits.length = 0;
    await run(`${L}window.loaded=[];const f=window.fetch;window.fetch=(u,i)=>{if(String(u?.url??u).endsWith('/sound_load'))loaded.push(i.body.byteLength??i.body.length);return f(u,i)};await enter('閉じる');await select('ANOTHER');const own=all('.wheel-item').find(e=>e.innerText.includes('TABLE SONG')&&!e.innerText.includes('ANOTHER'));own.click();await sleep(500);own.click();await until(()=>canvas()&&!document.querySelector('.song-wheel'));await until(()=>loaded.some(n=>n>1e6))`);
    await shot('取得してそのまま練習');
    check('選んで取得すると、ページから曲の書庫を見分けて読み、そのまま音つきで練習画面になる。BGA は落とさない', hits.join() === '/page,/one.7z', hits);
    hits.length = 0;
    const again = await run(`${L}await openBms();await enter('検証の表');await enter('すべてのレベル');const have=(await until(()=>all('.wheel-item').find(b=>b.innerText.includes('TABLE SONG')&&!b.innerText.includes('ANOTHER')))).innerText;await enter('ANOTHER');await until(()=>canvas()&&!document.querySelector('.song-wheel'));return have`);
    check('取得済みの曲は印が消え、同じ曲の差分は、差分だけを読んで音つきになる', !again.includes('未取得') && hits.join() === '/diff.bms', [again, hits]);

    hits.length = 0;
    const edited = await run(`click('← ホーム');await sleep(400);all('button').find(b=>b.innerText.trim()==='譜面創作').click();await until(()=>document.querySelector('.song-wheel'));await enter('検証の表');await enter('すべてのレベル');await enter('EDIT SONG');await until(()=>document.querySelector('.editor'));const t=document.querySelector('.editor-side').innerText;click('← 曲を選び直す');await sleep(200);return t`);
    check('譜面創作モードは、持っていない表の曲も取得して、そのまま作り始められる', edited.includes('元の曲: EDIT SONG') && hits.join() === '/edit.7z', [edited.slice(0, 80), hits]);

    // アリーナ。持っていない曲を選ぶと、取得の進み具合が相手にも見え、終わると部屋の譜面になる
    const code = await run(`${L}click('ホーム');await sleep(400);all('.hub-card').find(c=>c.innerText.includes('アリーナを開く')).click();const boxes=await until(()=>{const b=all('.bms-tools input[type=text]');return b.length>=3&&b});type(boxes[0],'A');type(boxes[1],'127.0.0.1:${server.port}');await sleep(100);click('部屋を作る');click('あとで決める');return (await until(()=>document.querySelector('.arena-code'))).innerText`);
    rival.connect(`127.0.0.1:${server.port}`, code, 'B');
    await until(() => rival.getState().room?.players.length === 2);
    check('部屋の人数は、初めは4人', rival.getState().room.size === 4, rival.getState().room.size);
    await run(`${L}await pickTable();(await until(()=>rowOf('SLOW SONG'))).click();await until(()=>document.querySelector('.song-fetch [role=progressbar]'))`);
    const seen = await until(() => (rival.getState().room.picking?.percent > 0 ? { ...rival.getState().room.picking } : null));
    await shot('アリーナで取得中');
    const chosen = await until(() => rival.getState().room.chart?.source.title);
    await sleep(500);
    await shot('アリーナで決まった');
    check('アリーナでは、取得の進み具合が相手にも見え、終わると自動で部屋の譜面になる', seen.title === 'SLOW SONG' && chosen === 'SLOW SONG' && rival.getState().room.picking === null, [seen, chosen]);
    rival.disconnect();

    // 大会。持っていない課題曲を、表から取得する
    hits.length = 0;
    const cupped = await run(`${L}one('部屋を出る').click();await sleep(300);all('button').find(x=>x.innerText.trim()==='大会').click();await sleep(300);click('あとで決める');const d=await until(()=>all('details').find(d=>d.innerText.includes('大会を開く')));d.open=true;await sleep(100);await pickTable();(await until(()=>rowOf('CUP SONG'))).click();return (await until(()=>all('ol li').find(l=>l.innerText.includes('CUP SONG')))).innerText`);
    await shot('大会の課題曲を取得');
    check('大会の課題曲も、持っていない表の曲から選べる', cupped.includes('外す') && hits.join() === '/cup.7z', [cupped, hits]);
  } finally {
    rival.disconnect();
    web.closeAllConnections();
    web.close();
    server.close();
  }
  } else if (part === 'bms') {
  await settings({ suddenEnabled: false, lift: 0 });
  await run(`await openBms();await enter('手元の譜面');await enter('VERIFY SONG');await until(()=>all('button').some(b=>b.innerText.startsWith('曲を終わらせる')));await sleep(3500)`);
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
} catch (e) {
  await shot(`失敗-${part}`);
  throw e;
} finally {
  await app.close();
  fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
process.exit(checks.every(Boolean) ? 0 : 1);
