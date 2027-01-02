/** MED-005 の自動検証。映像の付いた曲がとても多いフォルダで、変換が選曲と開始を重くしないか、控えの上限と空きの扱いが決まりどおりかを、PC版の実物で確かめる。測るので、ほかの検証と同時に流さない。`node tools/verify/library.mjs [load|slow|room]` */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openApp, sleep } from './app.mjs';
import { STEPS } from './steps.mjs';

const only = process.argv[2];
const SONGS = 3000;
const FFMPEG = path.resolve(import.meta.dirname, '../../desktop/app/ffmpeg/ffmpeg.exe');
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'shadow-library-'));
const checks = [];
const check = (name, ok, seen) => (checks.push(Boolean(ok)), console.log(ok ? '合格' : '不合格', name, JSON.stringify(seen ?? '')));
const movie = path.join(base, 'movie.mpg');
execFileSync(FFMPEG, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=512x512:rate=60:duration=30', '-c:v', 'mpeg1video', '-b:v', '3M', movie]);
/** 映像は、中身を1つだけ置いて、名前だけを増やす（ハードリンク）。場所が違えば、別の映像として扱われる */
const library = (name, count) => {
  const data = path.join(base, name);
  const songs = path.join(data, 'songs');
  for (let i = 0; i < count; i++) {
    const title = `S${String(i).padStart(4, '0')}`;
    const at = path.join(songs, title);
    fs.mkdirSync(at, { recursive: true });
    fs.writeFileSync(path.join(at, 'a.bms'), ['#PLAYER 1', `#TITLE ${title}`, '#ARTIST NONE', '#BPM 150', '#PLAYLEVEL 1', '#RANK 3', '#TOTAL 300', '#BMP01 m.mpg', '#00104:01', ...Array.from({ length: 5 }, (_, m) => `#00${m + 1}${m % 2 ? 18 : 19}:${'01'.repeat(8)}`)].join('\r\n'));
    // 1つの中身に付けられる名前は、NTFS では1,023まで
    if (i % 1000 === 0) fs.copyFileSync(movie, path.join(at, 'm.mpg'));
    else fs.linkSync(path.join(songs, `S${String(i - (i % 1000)).padStart(4, '0')}`, 'm.mpg'), path.join(at, 'm.mpg'));
  }
  fs.writeFileSync(path.join(data, 'song-folders.json'), JSON.stringify([{ id: 1, path: songs }]));
  return data;
};
const LIB = `${STEPS}const movies=()=>invoke('movies_state');const list=async()=>{await open('BMSプレイ');await until(()=>document.querySelector('.song-wheel'));for(let i=0;i<4&&!all('.wheel-item').some(e=>e.innerText.includes('手元の譜面'));i++)await key(2);await find('手元の譜面');await key(1);await sleep(400)};const back=async()=>{await until(()=>document.querySelector('.result-page'),40000);await sleep(1100);await key(1);await until(()=>document.querySelector('.song-wheel'))};const gapsOf=async(work)=>{const gaps=[];let last=0,stop=false;const tick=t=>{if(last)gaps.push(t-last);last=t;if(!stop)requestAnimationFrame(tick)};requestAnimationFrame(tick);await work();stop=true;gaps.sort((a,b)=>a-b);return {n:gaps.length,p50:+gaps[gaps.length>>1].toFixed(1),p99:+gaps[Math.floor(gaps.length*.99)].toFixed(1),max:+gaps.at(-1).toFixed(1),late:gaps.filter(g=>g>25).length}};const moving=()=>!!document.querySelector('.play-media.moving');`;
const settings = (bga) => `let s;const k=await until(async()=>{s=await invoke('settings_load');return Object.keys(s).find(k=>k.endsWith('play-settings-v1'))});await invoke('settings_save',{changes:{[k]:JSON.stringify({...JSON.parse(s[k]),bga:'${bga}'})}});setTimeout(()=>location.reload(),20)`;
const session = async (data, env, work) => {
  Object.assign(process.env, env);
  const app = await openApp(data);
  for (const k of Object.keys(env)) delete process.env[k];
  try {
    await app.ready();
    await work(app, (code) => app.run(LIB + code));
    check('エラーが出ない', app.errors.length === 0, app.errors.slice(0, 2));
  } catch (e) {
    check('最後まで進む', false, [String(e.message).slice(0, 300), app.errors.slice(0, 2)]);
  } finally {
    await app.close();
  }
};
const kept = (data) => fs.readdirSync(path.join(data, 'movies')).filter((n) => n.endsWith('.mp4')).map((n) => fs.statSync(path.join(data, 'movies', n)));
const mb = (data) => kept(data).reduce((n, s) => n + s.size, 0) / 1024 ** 2;
/** アプリと、その画面・変換のプログラムを、CPU 2本だけで動かす。低性能の PC の代わりの模擬 */
const twoCores = (pid) => execFileSync('powershell', ['-NoProfile', '-Command', `$all=Get-CimInstance Win32_Process;function Set-Tree($id){(Get-Process -Id $id).ProcessorAffinity=3;$all|Where-Object{$_.ParentProcessId -eq $id}|ForEach-Object{Set-Tree $_.ProcessId}};Set-Tree ${pid}`]);

/** 曲数の多いフォルダを、変換しながら選曲し、始める。変換しない設定の同じ操作と比べる */
const load = async (slow) => {
  const data = library(slow ? 'slow' : 'load', SONGS);
  const name = slow ? '（CPU 2本・画面は1/4）' : '';
  await session(data, {}, async (app, run) => {
    await app.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
    const seen = {};
    for (const bga of ['images', 'all']) {
      await run(settings(bga));
      await sleep(1500);
      await app.ready();
      if (bga === 'images') {
        // 初めての読み込みと難しさの解析は、変換とは別の仕事なので、終わるまで待ってから比べる
        const read = await run(`await plug();await list();const t=performance.now();let was=-1;await until(async()=>{const n=all('.wheel-item').length;const ok=n>0&&n===was;was=n;await sleep(300);return ok},60000);return (await movies()).left`);
        check(`${SONGS}曲の映像が、すべて順番に並ぶ${name}`, read === SONGS, read);
        if (slow) twoCores(app.app.pid);
        await sleep(slow ? 12_000 : 8000);
      } else await run(`await plug();await list()`);
      if (slow) await app.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      const from = await run(`return (await movies()).done`);
      // 皿を続けて回し、ときどき止める
      const wheel = await run(`return await gapsOf(async()=>{for(let i=0;i<6;i++){await turn(5);await sleep(700)}})`);
      // 皿を1本分動かしてから、画面の帯が変わるまで
      const answer = await run(`const ms=[];for(let i=0;i<12;i++){await sleep(120);const was=at();const t=performance.now();for(let k=0;k<3;k++){axis-=1/127;const {nowSec}=await invoke('clock');NATIVE({kind:'axis',axis:0,value:axis,atSec:nowSec})}await until(()=>at()!==was);ms.push(performance.now()-t)}ms.sort((a,b)=>a-b);return {mid:Math.round(ms[6]),worst:Math.round(ms[11])}`);
      const done = (await run(`return (await movies()).done`)) - from;
      const start = await run(`const t=performance.now();await key(1);await until(waiting);const a=performance.now()-t;await until(playing);return [Math.round(a),Math.round(performance.now()-t)]`);
      await run(`await until(()=>Number(document.querySelector('.play-progress span').innerText.split('/')[0])>0,15000)`);
      const at = await run(`return (await movies()).done`);
      const play = await run(`return {...await gapsOf(()=>sleep(4000)),moving:moving()}`);
      const during = (await run(`return (await movies()).done`)) - at;
      await app.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      await run(`await back()`);
      seen[bga] = { wheel, answer, start, play, done, during };
      console.log(`  ${bga === 'all' ? '変換あり' : '変換なし'}${name}`, JSON.stringify(seen[bga]));
    }
    const { images: off, all: on } = seen;
    check(`選曲の間に、変換が進んでいる（変換しない設定では進まない）${name}`, on.done > 0 && off.done === 0, [on.done, off.done]);
    check(`選曲: コマ落ちが、変換しないときより、100コマあたり3コマを超えて増えない${name}`, (on.wheel.late / on.wheel.n - off.wheel.late / off.wheel.n) * 100 <= 3, [off.wheel, on.wheel]);
    check(`選曲: 皿を動かしてから帯が変わるまでの真ん中の値が、2コマ（33ms）を超えて遅れない${name}`, on.answer.mid - off.answer.mid <= 33, [off.answer, on.answer]);
    check(`開始: 決めてから空白に入るまで、空白の終わりまでが、0.2秒を超えて遅れない${name}`, on.start.every((v, i) => v - off.start[i] <= 200), [off.start, on.start]);
    check(`プレイ中: 変換が1本も進まず、コマ落ちが4秒で3コマを超えて増えない${name}`, on.during === 0 && on.play.late <= off.play.late + 3, [off.play, on.play]);
    check(`プレイ中: 選んだ曲の映像が出る${name}`, on.play.moving, on.play.moving);
  });
};
/** 控えの上限と、機器の空き。本物の 20GB・5GB の代わりに、小さな値で確かめる */
const room = async () => {
  const data = library('room', 60);
  // 1本の大きさを知る
  await session(data, { SHADOW_TRAINER_MOVIES_MB: '100000,0' }, async (app, run) => {
    await run(`await until(async()=>(await movies()).done>=3,30000)`);
  });
  const one = mb(data) / kept(data).length;
  const limit = Math.ceil(one * 10);
  await session(data, { SHADOW_TRAINER_MOVIES_MB: `${limit},0` }, async (app, run) => {
    await run(`await plug();await until(async()=>(await movies()).left===0,60000)`);
    const behind = mb(data);
    check('裏の変換は、上限の95%に届いたところで止まる（はみ出しは1本分まで）', behind >= limit * 0.95 && behind <= limit * 0.95 + one * 1.05, { limit, behind: +behind.toFixed(1), one: +one.toFixed(1) });
    await run(`await list();await find('S0050');await until(async()=>(await invoke('song_names',{id:1,folder:'S0050/'})).some(n=>n.endsWith('.mp4')),15000)`);
    // 上限に届くまで、選び続ける
    for (const i of [51, 52, 53, 54]) await run(`await find('S00${i}');await until(async()=>(await invoke('song_names',{id:1,folder:'S00${i}/'})).some(n=>n.endsWith('.mp4')),15000)`);
    const all = mb(data);
    const still = await run(`return Promise.all([50,51,52,53,54].map(async i=>(await invoke('song_names',{id:1,folder:'S00'+i+'/'})).some(n=>n.endsWith('.mp4'))))`);
    check('選んだ曲は、古い控えを消して変える。合計は、上限＋1本分を超えない', all <= limit + one * 1.05 && still.every(Boolean), { limit, all: +all.toFixed(1), still });
    const count = kept(data).length;
    await sleep(3000);
    check('空いた場所を、裏の変換が埋め直さない', kept(data).length === count, [count, kept(data).length]);
  });
  await session(data, { SHADOW_TRAINER_MOVIES_MB: `${limit * 10},999999999` }, async (app, run) => {
    const was = kept(data).length;
    const got = await run(`await plug();await list();await find('S0040');await sleep(1500);const note=document.querySelector('.song-card').innerText.includes('変換しています');await key(1);await until(playing);await until(()=>Number(document.querySelector('.play-progress span').innerText.split('/')[0])>0,15000);await sleep(1000);return [note,moving(),document.querySelector('.playfield-canvas')!==null]`);
    check('機器の空きが足りなければ、変えず、待たせる案内も出さず、絵で遊べる', !got[0] && !got[1] && got[2] && kept(data).length === was, [got, was, kept(data).length]);
    await run(`await back()`);
  });
};
try {
  if (!only || only === 'load') await load(false);
  if (!only || only === 'slow') await load(true);
  if (!only || only === 'room') await room();
} finally {
  await sleep(1000);
  fs.rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
process.exit(checks.every(Boolean) ? 0 : 1);
