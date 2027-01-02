/** MED-005・006 の自動検証。旧い映像（mpg・wmv・avi）をその場で作り、曲フォルダで変換されるか、遊んでいる間は止まるか、次からそのまま使うかを、PC版の実物で確かめる。`node tools/verify/movies.mjs [画面写しの保存先]` */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openApp, sleep } from './app.mjs';
import { STEPS } from './steps.mjs';

const [, , shots = '', part] = process.argv;
if (!part) {
  // 互いに関係しない組に分けて、同時に流す
  const codes = await Promise.all(['soon', 'kept'].map((p) => new Promise((r) => spawn(process.execPath, [process.argv[1], shots, p], { stdio: 'inherit' }).on('exit', r))));
  process.exit(codes.every((c) => c === 0) ? 0 : 1);
}
const FFMPEG = path.resolve(import.meta.dirname, '../../desktop/app/ffmpeg/ffmpeg.exe');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'shadow-movies-'));
const songs = path.join(data, 'songs');
const checks = [];
const check = (name, ok, seen) => (checks.push(Boolean(ok)), console.log(ok ? '合格' : '不合格', name, JSON.stringify(seen ?? '')));
const song = (title, movie, measures = 6) => {
  const at = path.join(songs, title);
  fs.mkdirSync(at, { recursive: true });
  fs.writeFileSync(path.join(at, 'a.bms'), ['#PLAYER 1', `#TITLE ${title}`, '#ARTIST NONE', '#BPM 150', '#PLAYLEVEL 1', '#RANK 3', '#TOTAL 300', `#BMP01 ${movie}`, '#00104:01', ...Array.from({ length: measures }, (_, m) => `#${String(m + 1).padStart(3, '0')}${m % 2 ? 18 : 19}:${'01'.repeat(8)}`)].join('\r\n'));
  return at;
};
const make = (to, size, seconds, ...codec) => execFileSync(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=30:duration=${seconds}`, '-f', 'lavfi', '-i', `sine=duration=${seconds}`, ...codec, to]);
// 裏で変えるのに時間のかかるもの。中身を1バイトずつ変えて、別のファイルにする
const long = path.join(data, 'long.mpg');
make(long, '1280x720', 40, '-c:v', 'mpeg1video', '-b:v', '6M');
if (part === 'kept') {
  // 縦横が奇数・1080p・音つき・半角でない名前を混ぜる
  make(path.join(song('MPEG', 'movie.mpg'), 'movie.mpg'), '320x240', 12, '-c:v', 'mpeg1video', '-b:v', '2M');
  make(path.join(song('WINDOWS', '映像 1.wmv'), '映像 1.WMV'), '1920x1080', 4, '-c:v', 'wmv2', '-b:v', '4M');
  make(path.join(song('ODD', 'x.avi'), 'x.avi'), '255x255', 4, '-c:v', 'mpeg4');
  fs.writeFileSync(path.join(song('BROKEN', 'x.mpg'), 'x.mpg'), 'this is not a movie'.repeat(500));
} else {
  // 選んですぐ始める曲。よくある2分・512×512・60コマの映像と、空白の間には終わらない長い映像
  const fast = path.join(song('QUICK', 'm.mpg', 10), 'm.mpg');
  execFileSync(FFMPEG, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=512x512:rate=60:duration=120', '-c:v', 'mpeg1video', '-b:v', '2M', fast]);
  execFileSync(FFMPEG, ['-v', 'error', '-stream_loop', '19', '-i', long, '-c', 'copy', path.join(song('HUGE', 'm.mpg', 6), 'm.mpg')]);
}
for (let i = 0; i < 12; i++) fs.copyFileSync(long, path.join(song(`LONG${i}`, 'm.mpg'), 'm.mpg'));
fs.writeFileSync(path.join(data, 'song-folders.json'), JSON.stringify([{ id: 1, path: songs }]));
const listing = () => JSON.stringify(fs.readdirSync(songs, { recursive: true }).sort().map((f) => [f, fs.statSync(path.join(songs, f)).mtimeMs]));
const before = listing();
const kept = () => (fs.existsSync(path.join(data, 'movies')) ? fs.readdirSync(path.join(data, 'movies')) : []);
/** 検証の窓が起動した ffmpeg の数 */
const working = (app) => Number(execFileSync('powershell', ['-NoProfile', '-Command', `@(Get-CimInstance Win32_Process -Filter "Name='ffmpeg.exe' and ParentProcessId=${app.app.pid}").Count`]).toString());
const LIB = `${STEPS}const left=async()=>(await invoke('movies_state')).left;const list=async()=>{await open('BMSプレイ');await until(()=>document.querySelector('.song-wheel'));for(let i=0;i<4&&!all('.wheel-item').some(e=>e.innerText.includes('手元の譜面'));i++)await key(2);await find('手元の譜面');await key(1);await sleep(400)};const back=async()=>{await until(()=>document.querySelector('.result-page'),40000);await sleep(1100);await key(1);await until(()=>document.querySelector('.song-wheel'))};const shown=()=>{const v=document.querySelector('.play-media video');return [!!document.querySelector('.play-media.moving'),v&&!v.hidden?v.videoWidth+'x'+v.videoHeight:null]};`;
const session = async (work) => {
  const app = await openApp(data);
  try {
    await app.ready();
    await work(app, (code) => app.run(LIB + code));
    check('エラーが出ない', app.errors.length === 0, app.errors.slice(0, 2));
  } catch (e) {
    if (shots) fs.writeFileSync(path.join(shots, '失敗-movies.png'), Buffer.from((await app.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    check('最後まで進む', false, [String(e.message).slice(0, 300), app.errors.slice(0, 2)]);
  } finally {
    await app.close();
  }
};

if (part === 'soon') {
  await session(async (app, run) => {
    await run(`await plug();await list()`);
    // 皿を止めずに始める。映像は、まだ1つも変わっていない
    const quick = `for(let i=0;i<60&&!at()?.includes(T);i++){axis-=3/127;const {nowSec}=await invoke('clock');NATIVE({kind:'axis',axis:0,value:axis,atSec:nowSec});await sleep(60)}const had=(await invoke('song_names',{id:1,folder:T+'/'})).some(n=>n.endsWith('.mp4'));const from=performance.now();await key(1);await until(playing);const sounding=()=>Number(document.querySelector('.play-progress span').innerText.split('/')[0])>0;`;
    const soon = await run(`const T='QUICK';${quick}await until(sounding,15000);const before=performance.now()-from;await sleep(2500);return [had,shown(),Math.round(before)]`);
    if (shots) fs.writeFileSync(path.join(shots, 'すぐ始めた映像.png'), Buffer.from((await app.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    check('変換していない曲を選んですぐ始めても、空白の間に変わって、映像が出る', !soon[0] && soon[1][0] && soon[1][1] === '512x512', soon);
    await run(`await back()`);
    const late = await run(`const T='HUGE';${quick}await sleep(800);await until(sounding,15000);await sleep(2500);return [had,shown()]`);
    const during = working(app);
    check('空白の間に終わらない映像は、曲が始まると変換を止めて、絵に代える', !late[0] && !late[1][0] && during === 0, { late, during });
    await run(`await back()`);
  });
} else {
  await session(async (app, run) => {
    await run(`await plug();await list()`);
    for (const [title, size] of [['MPEG', '320x240'], ['WINDOWS', '1280x720'], ['ODD', '254x254']]) {
      await run(`await find('${title}');const end=performance.now()+9000;let n;do{n=await invoke('song_names',{id:1,folder:'${title}/'});await sleep(200)}while(!n.some(x=>x.endsWith('.mp4'))&&performance.now()<end);await sleep(300)`);
      const got = await run(`await key(1);await until(playing);await sleep(3500);return shown()`);
      if (shots) fs.writeFileSync(path.join(shots, `変換した映像-${title}.png`), Buffer.from((await app.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
      check(`${title}: 変換した映像が、プレイ画面に出る`, got[0] && got[1] === size, got);
      if (title === 'MPEG') {
        const [running, was] = [working(app), kept().length];
        await sleep(2500);
        const still = await run(`return [playing(),await left()]`);
        check('遊んでいる間は、変換が動かず、順番待ちは残っている', still[0] && still[1] > 0 && still[1] <= 15 && running === 0 && working(app) === 0 && kept().length === was, { still, running });
        const wait = await run(`const b=new Uint8Array(await (await fetch('http://songs.localhost/1/ODD/x.avi')).arrayBuffer());window.made=null;invoke('movie_convert',b).then(r=>{window.made=[String.fromCharCode(...new Uint8Array(r).slice(4,8)),performance.now()]});await sleep(1500);const early=window.made;await until(()=>document.querySelector('.result-page'),40000);await until(()=>window.made,15000);return [early,window.made[0]]`);
        check('取得した曲の映像も、遊び終わるまで待ってから変わる', wait[0] === null && wait[1] === 'ftyp', wait);
      }
      await run(`await back()`);
    }
    const resumed = await run(`const n=await left();await until(async()=>await left()<n,20000);return n`);
    check('遊び終わると、続きを変換する', resumed > 0, resumed);
    const bad = await run(`await find('BROKEN');await sleep(2500);await key(1);await until(playing);await sleep(3500);const s=shown();await back();return s`);
    check('変えられない映像は、絵に代える。次からは試さない', !bad[0] && kept().filter((n) => n.endsWith('.none')).length === 1, bad);
    const failed = await run(`return await invoke('movie_convert',new TextEncoder().encode('broken')).then(()=>'ok',e=>String(e))`);
    check('取得した曲の映像が変えられなければ、そう返す', failed.includes('変換できません'), failed);
    const text = await run(`await open('データ・設定','プレイ環境');const panel=await until(()=>document.querySelector('[data-part=licenses]'));const out=[];for(const b of panel.querySelectorAll('button')){b.click();out.push((await until(()=>panel.querySelector('pre')?.innerText)).slice(0,400));b.click();await until(()=>!panel.querySelector('pre'))}panel.querySelector('button').click();await sleep(200);panel.scrollIntoView();return [line(panel.innerText).slice(0,80),...out]`);
    if (shots) fs.writeFileSync(path.join(shots, 'ライセンス.png'), Buffer.from((await app.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    check('同梱物のライセンスを、アプリの中で読める（MED-006）', text[0].includes('FFmpeg（LGPL 3.0 以降）') && text[1].includes('separate program') && text[2].includes('LESSER GENERAL PUBLIC LICENSE') && text[3].includes('GENERAL PUBLIC LICENSE') && text.length === 6, text.map((t) => t.trim().slice(0, 40)));
  });
  check('終わると、変換のプログラムも残らない', execFileSync('powershell', ['-NoProfile', '-Command', `@(Get-CimInstance Win32_Process -Filter "Name='ffmpeg.exe'" | Where-Object { $_.CommandLine -like '*${path.basename(data)}*' }).Count`]).toString().trim() === '0');
  const done = kept().filter((n) => n.endsWith('.mp4'));
  await session(async (app, run) => {
    const got = await run(`await plug();await list();await find('MPEG');await sleep(600);await key(1);await until(playing);await sleep(3500);return shown()`);
    check('次に開いたときは、変換し直さずに、そのまま出る', got[0] && got[1] === '320x240' && done.every((n) => fs.existsSync(path.join(data, 'movies', n))), got);
  });
}
check('元のフォルダには、何も書かない', listing() === before);
fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
process.exit(checks.every(Boolean) ? 0 : 1);
