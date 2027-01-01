/** SCR・NAV・OPT・SEL・DAN の自動検証。タイトルから段位の結果まで、コントローラーの入力だけで動かす。`node tools/verify/controls.mjs [画面写しの保存先] [組]` */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openApp, sleep } from './app.mjs';
import { STEPS } from './steps.mjs';

const PARTS = ['option', 'select', 'dan', 'editor', 'sizes', 'flow', 'loop', 'conflict'];
const [, , shots = '', part] = process.argv;
if (!part) {
  const codes = await Promise.all(PARTS.map((p) => new Promise((r) => spawn(process.execPath, [process.argv[1], shots, p], { stdio: 'inherit' }).on('exit', r))));
  process.exit(codes.every((c) => c === 0) ? 0 : 1);
}
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'shadow-controls-'));
const opened = path.join(data, 'opened.txt');
process.env.SHADOW_TRAINER_OPENED_LINKS = opened;
const songs = path.join(data, 'songs');
fs.mkdirSync(songs);
const md5 = {};
for (const [i, title] of ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA'].entries()) {
  const text = ['#PLAYER 1', `#TITLE ${title}`, '#ARTIST NONE', '#BPM 200', `#PLAYLEVEL ${i + 1}`, '#RANK 3', '#TOTAL 200', ...Array.from({ length: 4 }, (_, k) => `#${String(k + 1).padStart(3, '0')}${['11', '12', '18', '19'][k]}:01010101`)].join('\r\n');
  fs.writeFileSync(path.join(songs, `${title}.bms`), text);
  md5[title] = createHash('md5').update(text).digest('hex');
}
fs.writeFileSync(path.join(data, 'song-folders.json'), JSON.stringify([{ id: 1, path: songs }]));
const entry = (level, title, over = {}) => ({ level, title, artist: 'NONE', md5: md5[title] ?? 'f'.repeat(32), sha256: '', url: 'http://127.0.0.1:9/song', urlDiff: 'http://127.0.0.1:9/diff', ...over });
const table = {
  source: 'file:verify', name: '検証表', symbol: '▼', levels: ['1', '2'], fetchedAt: Date.now(),
  entries: [entry('1', 'ALPHA'), entry('1', 'BRAVO'), entry('2', 'CHARLIE'), entry('2', 'MISSING')],
  courses: [
    { name: '検証 初段', constraints: ['grade_mirror', 'gauge_lr2'], charts: ['ALPHA', 'BRAVO'].map((t) => ({ md5: md5[t], sha256: '' })), trophies: [] },
    { name: '検証 皆伝', constraints: ['grade', 'no_speed'], charts: ['ALPHA', 'ALPHA', 'ALPHA', 'ALPHA'].map((t) => ({ md5: md5[t], sha256: '' })), trophies: [] },
  ],
};
if (part === 'sizes') table.entries = Array.from({ length: 300 }, (_, i) => entry(String(1 + (i % 2)), `SONG ${String(i).padStart(3, '0')}`, { md5: String(i).padStart(32, '0') }));
const checks = [];
const check = (name, ok, seen) => (checks.push(Boolean(ok)), console.log(ok ? '合格' : '不合格', name, JSON.stringify(seen ?? '')));
const LIB = `${STEPS}const on=()=>all('.option-list li.on').map(e=>e.innerText);const page=()=>document.querySelector('.game-head h1')?.innerText;const result=()=>document.querySelector('.result-page');
const begun=async()=>{await until(()=>waiting()||playing())};
/* キーボード */const kb=(type,code)=>window.dispatchEvent(new KeyboardEvent(type,{code,key:code,bubbles:true}));`;
const app = await openApp(data, { port: 9880 + PARTS.indexOf(part) });
await app.ready();
const run = (code) => app.run(LIB + code);
const shot = async (name) => shots && fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from((await app.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
try {
  await app.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await run(`await new Promise((ok,no)=>{const q=indexedDB.open('iidx-shadow-trainer-bms-v1');q.onerror=no;q.onsuccess=()=>{const t=q.result.transaction(['tables','meta'],'readwrite');t.objectStore('tables').put(${JSON.stringify(table)});t.objectStore('meta').put([],'tableChoice');t.oncomplete=()=>{q.result.close();ok()}}});const k=await until(async()=>Object.keys(await invoke('settings_load')).find(k=>k.endsWith('play-settings-v1')));const s=await invoke('settings_load');await invoke('settings_save',{changes:{[k]:JSON.stringify({...JSON.parse(s[k]),gaugeType:'normal',placement:'regular',suddenEnabled:false,startDelaySec:1})}});setTimeout(()=>location.reload(),20)`);
  await sleep(900);
  await app.ready();
  await run(`await plug()`);
  /** タイトルから、モードを皿と白鍵で選んで入る */
  const enter = (title) => run(`await open(${JSON.stringify(title)});await until(()=>document.querySelector('.song-wheel'));await sleep(300);return page()`);

  if (part === 'option') {
    await enter('BMSプレイ');
    const first = await run(`const none=option()??null;await pad(8);return [none,option(),on()]`);
    await shot('START');
    check('START を押している間だけ、オプションの画面が出る', first[0] === null && first[1] === 'OPTION MENU', first);
    const changed = await run(`const before=at();await key(1,8);await key(1,8);await key(2,8);await key(3,8);await key(4,8);await turn(1,8);await sleep(200);const s=await saved();await pad();await sleep(100);return [s.placement,s.gaugeType,s.suddenEnabled,s.scoreTarget,option()??null,before===at()]`);
    check('1・2鍵で譜面オプション、3鍵でゲージ、4鍵で SUDDEN+、皿でターゲット。離すと閉じ、選曲は動かない', changed[0] === 'mirror' && changed[1] === 'hard' && changed[2] && changed[3] === 'MAX-' && changed[4] === null && changed[5], changed);
    const sub = await run(`const a=await saved();await pad(8);await pad(8,9);const t=option();await key(2,8,9);await key(6,8,9);await key(7,8,9);await key(7,8,9);await sleep(200);const b=await saved();return [t,a.gaugeShift,b.gaugeShift,b.greenNumber-a.greenNumber,b.judgeOffsetMs-a.judgeOffsetMs]`);
    await shot('START+SELECT');
    check('START＋SELECT で GAS・緑数字・判定タイミング', sub[0] === 'SUB OPTION MENU' && sub[1] !== sub[2] && sub[3] === 1 && sub[4] === 2, sub);
    const hold = await run(`const a=(await saved()).greenNumber;await pad(8,9,5);await sleep(1200);await pad(8,9);await sleep(200);const b=(await saved()).greenNumber;await sleep(400);return [b-a,(await saved()).greenNumber-b]`);
    check('押し続けると数字が続けて変わり、離すと止まる', hold[0] > 5 && hold[1] === 0, hold);
    const assist = await run(`await pad(9);const t=option();await key(1,9);const s=(await saved()).judgeTiming;await sleep(200);return [t,(await saved()).judgeTiming]`);
    await shot('SELECT');
    check('SELECT で ASSIST', assist[0] === 'ASSIST OPTION MENU' && assist[1] !== 'normal', assist);
    const keys = await run(`await pad();kb('keydown','Tab');await sleep(100);const a=option();kb('keyup','Tab');await sleep(100);return [a,option()??null]`);
    check('キーボードの Tab でも出る', keys[0] === 'OPTION MENU' && keys[1] === null, keys);
  } else if (part === 'select') {
    const into = await enter('BMSプレイ');
    check('モードセレクトから、皿と白鍵で選曲に入れる', into === 'MUSIC SELECT', into);
    const top = await run(`await until(()=>all('.wheel-item').some(e=>e.innerText.includes('検証表')));const list=all('.wheel-item').map(e=>e.innerText.replace(/\\s+/g,' '));return list`);
    await shot('選曲のいちばん上');
    check('いちばん上は、手元の譜面・自動フォルダ・難易度表', ['手元の譜面', '自動フォルダ', '検証表'].every((t) => top.some((x) => x.includes(t))), top);
    const level = await run(`await find('検証表');await key(1);const a=all('.wheel-item').map(e=>e.innerText.replace(/\\s+/g,' '));await find('▼2');await key(1);await sleep(300);return [a,all('.wheel-item').map(e=>e.innerText.replace(/\\s+/g,' '))]`);
    check('表を開くと段位コースとレベル、レベルを開くと譜面', level[0].some((x) => x.includes('段位コース')) && level[1].some((x) => x.includes('CHARLIE')) && level[1].some((x) => x.includes('未取得')), level);
    const link = await run(`await find('MISSING');await key(5);await key(7);await sleep(600);return at()`);
    const urls = fs.existsSync(opened) ? fs.readFileSync(opened, 'utf8').trim().split(/\r?\n/) : [];
    await shot('持っていない譜面');
    check('配布ページが、5鍵・7鍵でブラウザで開く', urls.length === 2 && urls[0].endsWith('/song') && urls[1].endsWith('/diff'), [link, urls]);
    const fail = await run(`await key(1);await until(()=>all('.wheel-item').some(e=>e.innerText.includes('やり直す')));const list=all('.wheel-item').map(e=>e.innerText);await key(2);await sleep(200);return [list,at()]`);
    check('取得できなかったときの答えも、同じ輪で選べて、2鍵で閉じる', fail[0].some((x) => x.includes('検索する')) && fail[1].includes('MISSING'), fail);
    const begin = await run(`await find('CHARLIE');const t=performance.now();await key(1);await until(waiting);const a=Math.round(performance.now()-t);await until(playing);return [a,all('.play-tools button').some(b=>b.offsetParent&&getComputedStyle(b).opacity!=='0')]`);
    check('1鍵で選ぶと、ほかの画面を挟まずに始まる', begin[0] < 1500 && !begin[1], begin);
    await run(`await pad(8);await sleep(200)`);
    await shot('プレイ中のSTART');
    const ready = await run(`const o=option()??null;const l=!!document.querySelector('.hs-list');await pad();return [o,l]`);
    check('プレイ中の START は、ハイスピードとカバー', ready[0] === null && ready[1], ready);
    const back = await run(`await sleep(200);await pad(8,9);await until(()=>document.querySelector('.result-page'));await pad();await sleep(1200);await key(4);await until(()=>document.querySelector('.song-wheel'));await sleep(300);return at()`);
    check('途中でやめてリザルトを閉じると、選曲の同じ譜面へ戻る', back?.includes('CHARLIE'), back);
    const quit = await run(`await key(1);await until(waiting);await sleep(300);await pad(8,9);await until(()=>document.querySelector('.song-wheel'),3000);await pad();return at()`);
    check('始まる前の空白でも、START＋SELECT の長押しで選曲へ戻る', quit?.includes('CHARLIE'), quit);
    const random = await run(`await key(2);await key(2);await find('手元の譜面');await key(1);await find('ランダムに選ぶ');await key(1);await sleep(300);const a=at();const b=waiting()||playing();await key(2);await find('検証表');await key(1);await find('▼2');await key(1);await find('CHARLIE');return [a,b]`);
    check('輪の最後の「ランダムに選ぶ」で、手元の1曲が選ばれて止まる', /ALPHA|BRAVO|CHARLIE|DELTA/.test(random[0]) && !random[1], random);
    const practice = await run(`await key(3);await until(()=>document.querySelector('[data-pad-scope]'));await turn(2);const f=document.querySelector('.pad-focus')?.innerText;await key(2);await sleep(200);return [f,at(),!!document.querySelector('[data-pad-scope]')]`);
    check('3鍵の難所の練習も皿で選べ、2鍵で選曲へ戻る', practice[0] && practice[1].includes('CHARLIE') && !practice[2], practice);
    const up = await run(`await key(2);await sleep(200);const a=at();await key(2);await sleep(200);const b=at();await find('追加する');await key(1);await sleep(200);const m=page()==='LIBRARY';await turn(3);const f=document.querySelector('.pad-focus')?.tagName;await key(2);await sleep(300);return [a,b,m,f,at()]`);
    check('2鍵で1つずつ上へ戻り、元のフォルダが選ばれている。管理の画面も皿で動く', up[0].includes('▼2') && up[1].includes('検証表') && up[2] && up[3] && up[4].includes('追加する'), up);
  } else if (part === 'sizes') {
    await enter('BMSプレイ');
    await run(`await find('検証表');await key(1);await find('すべて');await key(1);await sleep(300)`);
    for (const [width, height] of [[1280, 720], [1920, 1080], [2560, 1440], [2560, 1080]]) {
      await app.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await sleep(400);
      const box = `(e)=>{const r=e.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom].map(Math.round)}`;
      const wheel = await run(`await turn(1);await sleep(300);const box=${box};const w=box(document.querySelector('.song-wheel')),c=box(document.querySelector('.wheel-item.current'));const s=document.scrollingElement,h=document.querySelector('.game-body');return {bars:all('.wheel-item').length,off:Math.abs((w[1]+w[3])/2-(c[1]+c[3])/2),inside:w[1]>=0&&w[3]<=innerHeight&&w[2]<=innerWidth,scroll:[s.scrollHeight-s.clientHeight,h.scrollHeight-h.clientHeight]}`);
      await shot(`選曲-${width}x${height}`);
      check(`${width}×${height}: 19行が並び、選んだ帯が真ん中にあり、全体が画面に収まる`, wheel.bars === 19 && wheel.off <= 1.5 && wheel.inside && wheel.scroll.every((v) => v <= 1), wheel);
      const menu = await run(`const out=[];for(const on of [[8],[9],[8,9]]){await pad(...on);const m=document.querySelector('.option-menu');const bad=[m,...all('.option-menu *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.left<-1||r.top<-1||r.right>innerWidth+1||r.bottom>innerHeight+1)}).length;const cut=all('.option-list').filter(e=>e.scrollHeight>e.clientHeight+1).length;out.push([bad,cut])}await pad();return out`);
      check(`${width}×${height}: オプションの3画面が、どれも切れずに収まる`, menu.flat().every((v) => v === 0), menu);
    }
  } else if (part === 'flow') {
    const seen = await run(`const out=[];for(const n of ['BMSプレイ','トレーニング','段位認定','対戦・大会','譜面創作','データ・設定']){await open(n);await sleep(300);out.push(page())}await home();return out`);
    check('タイトルから、6つのモードへコントローラーだけで行き、タイトルへ戻れる（SCR-001）', seen.every(Boolean) && new Set(seen).size === 6, seen);
    const deep = await run(`const out=[];for(const [a,b] of [['トレーニング','自動生成'],['トレーニング','曲の傾向から練習'],['トレーニング','リコメンド'],['トレーニング','弱点の対策'],['トレーニング','保存した譜面'],['対戦・大会','アリーナ'],['対戦・大会','大会に挑戦'],['データ・設定','大会をひらく・集計する'],['対戦・大会','ライバル'],['データ・設定','記録と分析'],['データ・設定','プレイ環境'],['データ・設定','曲と難易度表'],['データ・設定','音と校正'],['データ・設定','ボタン設定']]){try{await open(a,b);await sleep(300);await key(2);await sleep(200);out.push([b,menuAt()])}catch(e){out.push([b,String(e.message)])}}return out`);
    check('中の項目もすべて開き、2鍵で戻ると、入ってきた項目が選ばれている', deep.every(([a, b]) => a === b), deep.filter(([a, b]) => a !== b));
  } else if (part === 'loop') {
    const look = `const text=all('.workspace *').filter(e=>e.children.length===0&&e.offsetParent&&getComputedStyle(e).opacity!=='0').map(e=>e.innerText||'').join(' ');const tools=all('.workspace :is(button,input,select)').filter(e=>e.offsetParent&&!all('.play-tools').some(t=>t.contains(e)&&getComputedStyle(t).opacity==='0'));const names={loop:text.includes('区間を繰り返す'),course:!!document.querySelector('.course-steps'),rank:!!document.querySelector('.arena-standings'),buttons:tools.map(e=>e.innerText||e.tagName),odd:/E[1-4]\\b|PHOENIXWAN/.test(text)}`;
    const play = await run(`await open('BMSプレイ');await find('手元の譜面');await key(1);await find('DELTA');await key(1);await until(playing);await sleep(300);${look};return names`);
    check('プレイ中の画面に、ボタン・入力欄・機器の名前・E1〜E4 がなく、区間の繰り返し・コース・順位も出ない（HUD-001）', play.buttons.length === 0 && !play.odd && !play.loop && !play.course && !play.rank, play);
    const sizes = [];
    await run(`await until(result,30000);await sleep(1200)`);
    for (const [width, height] of [[1280, 720], [1920, 1080], [2560, 1440], [2560, 1080]]) {
      await app.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await sleep(400);
      sizes.push(await run(`return [innerWidth+'×'+innerHeight,all('.result-page, .result-page *').filter(e=>/auto|scroll/.test(getComputedStyle(e).overflowY)&&e.scrollHeight>e.clientHeight+1).length,all('.result-page *').filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&!(e instanceof SVGElement)&&(r.left<-1||r.top<-1||r.right>innerWidth+1||r.bottom>innerHeight+1)}).length]`));
      await shot(`リザルト-${width}x${height}`);
    }
    await app.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
    check('リザルトは4つの解像度で縦に流れず、窓からはみ出さない（SCR-007）', sizes.every(([, a, b]) => a === 0 && b === 0), sizes);
    const next = await run(`await key(1);await until(()=>document.querySelector('.song-wheel'));await sleep(300);const a=at();await turn(1);return [a,at()]`);
    check('選曲 → プレイ → 結果 → 次の曲が、鍵と皿だけでつながる', next[0].includes('DELTA') && next[1] !== next[0], next);
    const train = await run(`await open('トレーニング','自動生成');await row('start');await key(1);await until(()=>state()==='ready');await sleep(500);${look};await key(1);await until(playing);const t=names;await abort();await key(2);await until(()=>rowAt());return [t,page()]`);
    check('自動生成では、始める前の画面に区間の繰り返しが出る。黒鍵で条件を選ぶ画面へ戻る', train[0].loop && train[1] === 'GENERATE', train);
  } else if (part === 'conflict') {
    // 伝達文（2027-01-01 操作感と見た目の再構築）§8 の、操作どうしのぶつかり
    await enter('BMSプレイ');
    await run(`await find('手元の譜面');await key(1);await find('DELTA')`);
    const held = await run(`const a=at();await pad(8);await pad(8,0);await pad(0);await sleep(200);const b=[option()??null,state()??null];await pad();await sleep(300);const s=await saved();return [b,at()===a,state()??null,s.placement]`);
    check('オプションの中で押した鍵を、START を離した後に離しても、決定に流れない', held[0][0] === null && held[1] && held[2] === null && held[3] === 'mirror', held);
    const move = await run(`const s=await saved();await pad(8);await pad(8,9);await pad(9);await pad(8,9);await pad(8);await pad();await sleep(200);const e=await saved();return Object.keys(e).filter(k=>JSON.stringify(e[k])!==JSON.stringify(s[k]))`);
    check('START から START＋SELECT、SELECT へと持ち替えても、設定は変わらない', move.length === 0, move);
    const blur = await run(`kb('keydown','Tab');await sleep(100);const a=option();window.dispatchEvent(new Event('blur'));await sleep(150);const b=option()??null;kb('keyup','Tab');return [a,b]`);
    check('START を押したまま窓を離れると、オプションは閉じる', blur[0] === 'OPTION MENU' && blur[1] === null, blur);
    const unplug = await run(`await pad(8);const a=option();NATIVE({kind:'pad',name:null,buttons:0,axes:0,atSec:0});await sleep(200);const b=option()??null;held={};await plug();await sleep(100);const c=option()??null;const d=at();await key(3);await sleep(300);const e=page();await key(2);return [a,b,c,d,at()]`);
    check('START を押したままコントローラーが抜けると閉じ、つなぎ直しても押したままにならない', unplug[0] === 'OPTION MENU' && unplug[1] === null && unplug[2] === null && unplug[3] === unplug[4], unplug);

    const play = await run(`await key(1);await until(playing);const s=async()=>{await sleep(150);const x=await saved();return [x.fhs,x.suddenEnabled]};const a=await s();await pad(8,9);await pad();const b=await s();await pad(8);await pad();const c=await s();await sleep(400);await pad(8);await pad();await pad(8);await pad();const d=await s();await sleep(400);await pad(8);await pad(8,9);await pad(8);await pad();const e=await s();return [a,b,c,d,e,!!result()]`);
    const [a, b, c, d, e, over] = play;
    check('START＋SELECT の短押しは FHS だけ、START 1回は何もせず、2回で SUDDEN+ だけが変わる', a[0] !== b[0] && a[1] === b[1] && c.join() === b.join() && d[0] === c[0] && d[1] !== c[1] && !over, play);
    check('START から START＋SELECT へ変えたときは、FHS だけが1回変わる', e[0] !== d[0] && e[1] === d[1], [d, e]);
    const lost = await run(`NATIVE({kind:'pad',name:null,buttons:0,axes:0,atSec:0});await sleep(300);const a=[state(),!!result()];held={};await plug();return [a,state()]`);
    check('プレイ中にコントローラーが抜けると、曲が止まる。つなぎ直しても勝手に進まない', lost[0][0] !== 'playing' && !lost[0][1] && lost[1] !== 'playing', lost);
    const on = await run(`const g=line(document.querySelector('.play-side .game-keys').innerText);await key(1);await until(playing);const a=state();NATIVE({kind:'pad',name:null,buttons:0,axes:0,atSec:0});await sleep(300);held={};await plug();await key(2);await until(()=>document.querySelector('.song-wheel'));await sleep(300);return [g,a,at()]`);
    check('抜けて止まった後は、案内どおり白鍵で続き、2鍵で選曲へ戻る', on[0].includes('続ける') && on[1] === 'playing' && on[2].includes('DELTA'), on);
    await enter('BMSプレイ');
    await run(`await find('手元の譜面');await key(1);await find('DELTA');await key(1);await until(playing)`);
    const fhs = await run(`const a=(await saved()).fhs;await pad(8,9);await until(result);const t=performance.now();await sleep(250);const b=(await saved()).fhs;await pad();await key(1);const early=!!result();await sleep(Math.max(0,1150-(performance.now()-t)));await key(4);await until(()=>document.querySelector('.song-wheel'));return [a,b,early,at()]`);
    check('1秒の長押しで終わり、押し始めに変わった FHS は元に戻る', fhs[0] === fhs[1], fhs);
    check('リザルトの直後1秒は鍵が効かず、その後は効く', fhs[2] && fhs[3].includes('DELTA'), fhs);
    const retry = await run(`await key(1);await until(playing);await abort();await key(5);await until(()=>document.querySelector('.song-wheel'),3000);const short=at();await key(1);await until(playing);await abort();await pad(6);await until(()=>!result()&&(waiting()||playing()),3000);const long=state();await pad();await until(playing);await abort();await pad(4);await sleep(250);await pad();await until(()=>document.querySelector('.song-wheel'),3000);return [short,long,at()]`);
    check('5・7鍵の短押しは選曲へ戻り、0.5秒の長押しはやり直し', retry[0].includes('DELTA') && retry[1] && retry[2].includes('DELTA'), retry);
    const carry = await run(`await home();await pad(0);await sleep(600);const a=menuAt();await pad();await sleep(200);const b=menuAt();await pad(0);await until(()=>document.querySelector('.song-wheel'));await sleep(700);const c=page();await pad();return [a,b,c,at()]`);
    check('鍵を押したまま画面が変わっても、次の画面で勝手に決まらない', carry[0] === carry[1] && carry[2] === 'MUSIC SELECT', carry);
    const title = await run(`await home();await pad(8);await sleep(300);const a=option()??null;await pad(8);await sleep(200);const b=option()??null;await pad();await pad(8);const c=option()??null;await pad();return [a,b,c]`);
    check('タイトルの START は次へ進むだけで、離すまでオプションは出ない', title[0] === null && title[1] === null && title[2] === 'OPTION MENU', title);
  } else if (part === 'editor') {
    await enter('譜面創作');
    const begin = await run(`await find('手元の譜面');await key(1);await find('DELTA');await key(1);await until(()=>document.querySelector('.editor'));await sleep(200);return document.querySelector('.editor-side').innerText.match(/(\\d+) ノーツ/)?.[1]`);
    check('皿と白鍵で曲を選ぶと、その譜面から作り始める', begin === '16', begin);
    const count = `Number(document.querySelector('.editor-side').innerText.match(/(\\d+) ノーツ/)[1])`;
    const put = await run(`await turn(-1);await key(3);await turn(-1);await key(6);const a=${count};await key(6);const b=${count};await key(6);return [a,b,${count}]`);
    check('皿で動き、鍵盤でその鍵に置く・もう一度で消す', put.join() === '18,17,18', put);
    const box = await run(`const r=document.querySelector('.editor canvas').getBoundingClientRect();return [r.left,r.top,r.width,r.height]`);
    const mouse = (type, x, y) => app.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
    const [mx, my] = [box[0] + box[2] * 0.95, box[1] + box[3] * 0.4];
    await mouse('mousePressed', mx, my); await mouse('mouseMoved', mx, my - 60); await mouse('mouseReleased', mx, my - 60);
    await sleep(200);
    const long = await run(`return ${count}`);
    check('マウスで上へ引くと、ロングノーツが1本増える', long === 19, long);
    await shot('譜面創作');
    const save = await run(`await pad(11);await pad();for(let i=0;i<40&&!document.querySelector('.pad-focus')?.innerText.startsWith('保存する');i++)await turn(1);await key(1);await until(()=>document.querySelector('.editor-side').innerText.includes('保存しました'));await key(2);return document.querySelector('.editor-side').innerText.includes('保存してあります')`);
    check('E4 で右のボタンへ移り、皿と白鍵で保存できる', save, save);
    const test = await run(`await pad(10);await pad();await until(playing);const t=document.querySelector('.play-side').innerText.includes('自作');await pad(8,9);await until(()=>document.querySelector('.result-page'));await pad();await sleep(1200);await key(4);await until(()=>document.querySelector('.editor'));await sleep(200);return [t,${count}]`);
    check('E3 で試しに遊び、終わると続きから直せる', test[0] && test[1] === 19, test);
    const mine = await run(`await pad(11);await pad();for(let i=0;i<40&&!document.querySelector('.pad-focus')?.innerText.includes('曲を選び直す');i++)await turn(1);await key(1);await until(()=>document.querySelector('.song-wheel'));await key(2);await sleep(200);await find('自分で作った譜面');await key(1);await sleep(300);const a=at();await key(1);await until(()=>document.querySelector('.editor'));return [a,${count}]`);
    check('選曲に「自分で作った譜面」が出て、開くと続きから直せる', mine[0]?.includes('自作') && mine[1] === 19, mine);
    await app.run('setTimeout(()=>location.reload(),20)'); await sleep(900); await app.ready();
    await run(`await plug()`);
    await enter('BMSプレイ');
    const again = await run(`await find('自分で作った譜面');await key(1);await sleep(300);const a=at();await key(1);await until(playing);return a`);
    check('開き直しても残っていて、BMS モードで遊べる', again?.includes('自作'), again);
  } else {
    await enter('段位認定');
    const hit = `await until(()=>playing()&&true);for(let n=0;n<4;n++)for(let i=0;i<4;i++){await pad(n);await pad()}`;
    const list = await run(`await find('検証表');await key(1);await sleep(300);return [at(),document.querySelector('.course-card').innerText.replace(/\\s+/g,' ')]`);
    await shot('段位のコース');
    check('段位の一覧に、コースと曲と制約が出る', list[0].includes('検証 初段') && list[1].includes('ALPHA') && list[1].includes('BRAVO') && list[1].includes('正規・ミラー'), list);
    const gauge = `document.querySelector('.gauge-row').innerText.replace(/\\s+/g,' ').trim()`;
    const one = await run(`await key(1);await until(playing);const g=${gauge};await until(()=>document.querySelector('.result-page'),30000);await sleep(200);return [g,document.querySelector('.result-page').innerText.match(/初段.*曲目/)?.[0],line(document.querySelector('.result-page').innerText).match(/段位 (\\d+)%/)?.[1]]`);
    await shot('段位の1曲目の結果');
    check('段位ゲージ100%で始まり、1曲目の結果が出る', one[0].includes('段位') && one[0].includes('100%') && one[1]?.includes('1 / 2'), one);
    const two = await run(`await sleep(1100);await key(1);await until(playing);const g=${gauge};const t=document.querySelector('.play-side').innerText.includes('BRAVO');await until(()=>document.querySelector('.result-page'),30000);await sleep(1300);await key(1);await until(()=>document.querySelector('.course-verdict'));return [g,t,document.querySelector('.modal-card').innerText.replace(/\\s+/g,' ')]`);
    await shot('段位の結果');
    check('2曲目は、1曲目の終わりのゲージから始まる', two[0].includes(`${one[2]}%`) && two[1], [one[2], two[0]]);
    check('2曲とも通ると合格。コースの結果に2曲と合計が出る', two[2].includes('合格') && !two[2].includes('不合格') && two[2].includes('ALPHA') && two[2].includes('BRAVO'), two[2]);
    const closed = await run(`await key(1);await sleep(300);return [!!document.querySelector('.course-verdict'),at(),(await saved()).gaugeType]`);
    check('どの鍵でも閉じ、同じコースに合格が付く。設定のゲージは変わらない', !closed[0] && closed[1].includes('初段') && closed[1].includes('合格') && closed[2] === 'normal', closed);
    const fail = await run(`await turn(1);const n=at();await key(1);await until(playing);await pad(8,9);await until(()=>document.querySelector('.result-page'));await pad();await sleep(1200);await key(7);await until(()=>document.querySelector('.course-verdict'));const r=document.querySelector('.course-verdict').innerText;await key(2);await sleep(300);return [n,r,at()]`);
    check('途中でやめると不合格で、そこで終わる', fail[0].includes('皆伝') && fail[1].includes('不合格') && fail[2].includes('不合格'), fail);
    void hit;
  }
  check('画面で例外が起きていない', app.errors.length === 0, app.errors.slice(0, 2));
} catch (e) {
  await shot(`失敗-${part}`);
  check(`${part} が最後まで進む`, false, [String(e.message).slice(0, 300), app.errors.slice(0, 2)]);
} finally {
  await app.close();
  fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
process.exit(checks.every(Boolean) ? 0 : 1);
