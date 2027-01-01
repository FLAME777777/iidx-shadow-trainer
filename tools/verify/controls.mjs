/** NAV・OPT・SEL・DAN の自動検証。ホームから段位の結果まで、コントローラーの入力だけで動かす。`node tools/verify/controls.mjs [画面写しの保存先] [組]` */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openApp, sleep } from './app.mjs';

const PARTS = ['option', 'select', 'dan', 'editor', 'sizes'];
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
const LIB = `const all=q=>[...document.querySelectorAll(q)];const until=async(f,ms=15000)=>{const end=performance.now()+ms;while(performance.now()<end){const v=await f();if(v)return v;await sleep(30)}throw new Error('こない: '+f)};
window.held??={};window.axis??=0;const pad=async(...on)=>{const {nowSec}=await invoke('clock');for(let button=0;button<12;button++)if(on.includes(button)!==!!held[button]){held[button]=on.includes(button);NATIVE({kind:'button',button,down:held[button],atSec:nowSec})}await sleep(90)};
/* 鍵盤は 1〜7 で数える。with は START・SELECT など、押したままのボタン */const key=async(n,...withs)=>{await pad(...withs,n-1);await pad(...withs)};
/* 下へ n 本。1本は3目盛り */const turn=async(n,...withs)=>{for(let i=0;i<Math.abs(n);i++){for(let k=0;k<3;k++){axis-=Math.sign(n)/127;const {nowSec}=await invoke('clock');NATIVE({kind:'axis',axis:0,value:axis,atSec:nowSec});await sleep(25)}}await sleep(120)};
const at=()=>document.querySelector('.wheel-item.current')?.innerText.replace(/\\s+/g,' ').trim();const saved=async()=>{const s=await invoke('settings_load');return JSON.parse(s[Object.keys(s).find(k=>k.endsWith('play-settings-v1'))])};
const waiting=()=>all('button').some(b=>b.innerText.startsWith('開始を取りやめる'));const playing=()=>all('button').some(b=>/^(一時停止|曲を終わらせる)/.test(b.innerText));const option=()=>document.querySelector('.option-menu .option-title')?.innerText;const on=()=>all('.option-box li.on,.option-wheel li.on').map(e=>e.innerText);
/* 見えている帯まで回す */const find=async(t)=>{for(let i=0;i<40&&!at()?.includes(t);i++)await turn(1);return at()};`;
const app = await openApp(data, { port: 9880 + PARTS.indexOf(part) });
await app.ready();
const run = (code) => app.run(LIB + code);
const shot = async (name) => shots && fs.writeFileSync(path.join(shots, `${name}.png`), Buffer.from((await app.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
try {
  await app.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await run(`await new Promise((ok,no)=>{const q=indexedDB.open('iidx-shadow-trainer-bms-v1');q.onerror=no;q.onsuccess=()=>{const t=q.result.transaction(['tables','meta'],'readwrite');t.objectStore('tables').put(${JSON.stringify(table)});t.objectStore('meta').put([],'tableChoice');t.oncomplete=()=>{q.result.close();ok()}}});const k=await until(async()=>Object.keys(await invoke('settings_load')).find(k=>k.endsWith('play-settings-v1')));const s=await invoke('settings_load');await invoke('settings_save',{changes:{[k]:JSON.stringify({...JSON.parse(s[k]),gaugeType:'normal',placement:'regular',suddenEnabled:false,startDelaySec:1})}});setTimeout(()=>location.reload(),20)`);
  await sleep(900);
  await app.ready();
  await run(`NATIVE({kind:'pad',name:'PHOENIXWAN 検証',buttons:12,axes:1,atSec:0});NATIVE({kind:'axis',axis:0,value:0,atSec:0});await sleep(200)`);
  /** ホームで、モードの札まで皿を回して白鍵で入る */
  const enter = (title) => run(`for(let i=0;i<30;i++){await turn(1);if(document.querySelector('.hub-card.pad-focus')?.innerText.includes(${JSON.stringify(title)}))break}const s=document.querySelector('.pad-focus')?.innerText.split('\\n').join(' ');await key(1);await until(()=>document.querySelector('.song-wheel'));await sleep(300);return s`);

  if (part === 'option') {
    await enter('BMSモード');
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
    const keys = await run(`await pad();const k=(type,code)=>window.dispatchEvent(new KeyboardEvent(type,{code,key:code,bubbles:true}));k('keydown','Tab');await sleep(100);const a=option();k('keyup','Tab');await sleep(100);return [a,option()??null]`);
    check('キーボードの Tab でも出る', keys[0] === 'OPTION MENU' && keys[1] === null, keys);
  } else if (part === 'select') {
    const into = await enter('BMSモード');
    check('ホームのモードを、皿と白鍵で選べる', into?.includes('BMSモード'), into);
    const top = await run(`await until(()=>all('.wheel-item').some(e=>e.innerText.includes('検証表')));const list=all('.wheel-item').map(e=>e.innerText.replace(/\\s+/g,' '));return list`);
    await shot('選曲のいちばん上');
    check('いちばん上は、手元の譜面・自動フォルダ・難易度表', ['手元の譜面', '自動フォルダ', '検証表'].every((t) => top.some((x) => x.includes(t))), top);
    const level = await run(`await find('検証表');await key(1);const a=all('.wheel-item').map(e=>e.innerText.replace(/\\s+/g,' '));await find('▼2');await key(1);await sleep(300);return [a,all('.wheel-item').map(e=>e.innerText.replace(/\\s+/g,' '))]`);
    check('表を開くと段位コースとレベル、レベルを開くと譜面', level[0].some((x) => x.includes('段位コース')) && level[1].some((x) => x.includes('CHARLIE')) && level[1].some((x) => x.includes('未取得')), level);
    const link = await run(`await find('MISSING');await key(5);await key(7);await sleep(300);const a=document.querySelector('.bms-left a[href*="/song"]');a.click();await sleep(400);return at()`);
    const urls = fs.existsSync(opened) ? fs.readFileSync(opened, 'utf8').trim().split(/\r?\n/) : [];
    await shot('持っていない譜面');
    check('配布ページが、5鍵・7鍵・クリックのどれでもブラウザで開く', urls.length === 3 && urls[0].endsWith('/song') && urls[1].endsWith('/diff') && urls[2].endsWith('/song'), [link, urls]);
    const fail = await run(`await key(1);await until(()=>all('.wheel-item').some(e=>e.innerText.includes('やり直す')));const list=all('.wheel-item').map(e=>e.innerText);await key(2);await sleep(200);return [list,at()]`);
    check('取得できなかったときの答えも、同じ輪で選べて、2鍵で閉じる', fail[0].some((x) => x.includes('検索する')) && fail[1].includes('MISSING'), fail);
    const begin = await run(`await find('CHARLIE');const t=performance.now();await key(1);await until(waiting);const a=Math.round(performance.now()-t);await until(playing);return [a,!!document.querySelector('.settings-overlay')]`);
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
    const up = await run(`await key(2);await sleep(200);const a=at();await key(2);await sleep(200);const b=at();await find('追加する');await key(1);await sleep(200);const m=!!document.querySelector('[data-pad-scope]');await turn(3);const f=document.querySelector('.pad-focus')?.tagName;await key(2);return [a,b,m,f,at()]`);
    check('2鍵で1つずつ上へ戻り、元のフォルダが選ばれている。管理の画面も皿で動く', up[0].includes('▼2') && up[1].includes('検証表') && up[2] && up[3] && up[4].includes('追加する'), up);
  } else if (part === 'sizes') {
    await enter('BMSモード');
    await run(`await find('検証表');await key(1);await find('すべて');await key(1);await sleep(300)`);
    for (const [width, height] of [[1280, 720], [1920, 1080], [2560, 1440], [2560, 1080]]) {
      await app.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await sleep(400);
      const box = `(e)=>{const r=e.getBoundingClientRect();return [r.left,r.top,r.right,r.bottom].map(Math.round)}`;
      const wheel = await run(`await turn(1);await sleep(300);const box=${box};const w=box(document.querySelector('.song-wheel')),c=box(document.querySelector('.wheel-item.current'));const s=document.scrollingElement,h=document.querySelector('.home-container');return {bars:all('.wheel-item').length,off:Math.abs((w[1]+w[3])/2-(c[1]+c[3])/2),inside:w[1]>=0&&w[3]<=innerHeight&&w[2]<=innerWidth,scroll:[s.scrollHeight-s.clientHeight,h.scrollHeight-h.clientHeight]}`);
      await shot(`選曲-${width}x${height}`);
      check(`${width}×${height}: 選んだ帯が輪の真ん中にあり、全体が画面に収まる`, wheel.off <= 1 && wheel.inside && wheel.scroll.every((v) => v <= 1), wheel);
      const menu = await run(`const out=[];for(const on of [[8],[9],[8,9]]){await pad(...on);const m=document.querySelector('.option-menu');const bad=[m,...all('.option-menu *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.left<-1||r.top<-1||r.right>innerWidth+1||r.bottom>innerHeight+1)}).length;const cut=all('.option-box,.option-wheel').filter(e=>e.scrollHeight>e.clientHeight+1).length;out.push([bad,cut])}await pad();return out`);
      check(`${width}×${height}: オプションの3画面が、どれも切れずに収まる`, menu.flat().every((v) => v === 0), menu);
    }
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
    const test = await run(`await pad(10);await pad();await until(playing);const t=document.querySelector('.control-section').innerText.includes('自作');await pad(8,9);await until(()=>document.querySelector('.result-page'));await pad();await sleep(1200);await key(4);await until(()=>document.querySelector('.editor'));await sleep(200);return [t,${count}]`);
    check('E3 で試しに遊び、終わると続きから直せる', test[0] && test[1] === 19, test);
    const mine = await run(`await pad(11);await pad();for(let i=0;i<40&&!document.querySelector('.pad-focus')?.innerText.includes('曲を選び直す');i++)await turn(1);await key(1);await until(()=>document.querySelector('.song-wheel'));await key(2);await sleep(200);await find('自分で作った譜面');await key(1);await sleep(300);const a=at();await key(1);await until(()=>document.querySelector('.editor'));return [a,${count}]`);
    check('選曲に「自分で作った譜面」が出て、開くと続きから直せる', mine[0]?.includes('自作') && mine[1] === 19, mine);
    await app.run('setTimeout(()=>location.reload(),20)'); await sleep(900); await app.ready();
    await run(`NATIVE({kind:'pad',name:'PHOENIXWAN 検証',buttons:12,axes:1,atSec:0});NATIVE({kind:'axis',axis:0,value:0,atSec:0});await sleep(300)`);
    await enter('BMSモード');
    const again = await run(`await find('自分で作った譜面');await key(1);await sleep(300);const a=at();await key(1);await until(playing);return a`);
    check('開き直しても残っていて、BMS モードで遊べる', again?.includes('自作'), again);
  } else {
    await enter('段位認定');
    const hit = `await until(()=>playing()&&document.querySelector('.hud-column').innerText.match(/MEASURE\\s+1/));for(let n=0;n<4;n++)for(let i=0;i<4;i++){await pad(n);await pad()}`;
    const list = await run(`await find('検証表');await key(1);await sleep(300);return [at(),document.querySelector('.bms-left').innerText.replace(/\\s+/g,' ')]`);
    await shot('段位のコース');
    check('段位の一覧に、コースと曲と制約が出る', list[0].includes('検証 初段') && list[1].includes('ALPHA') && list[1].includes('BRAVO') && list[1].includes('正規・ミラー'), list);
    const gauge = `document.querySelector('.gauge-row').innerText.replace(/\\s+/g,' ').trim()`;
    const one = await run(`await key(1);await until(playing);const g=${gauge};await until(()=>document.querySelector('.result-page'),30000);await sleep(200);return [g,document.querySelector('.result-page').innerText.match(/初段.*曲目/)?.[0],document.querySelector('.result-page').innerText.match(/（段位：(\\d+)%/)?.[1]]`);
    await shot('段位の1曲目の結果');
    check('段位ゲージ100%で始まり、1曲目の結果が出る', one[0].includes('段位') && one[0].includes('100%') && one[1]?.includes('1 / 2'), one);
    const two = await run(`await sleep(1100);await key(1);await until(playing);const g=${gauge};const t=document.querySelector('.control-section').innerText.includes('BRAVO');await until(()=>document.querySelector('.result-page'),30000);await sleep(1300);await key(1);await until(()=>document.querySelector('.course-verdict'));return [g,t,document.querySelector('.modal-card').innerText.replace(/\\s+/g,' ')]`);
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
