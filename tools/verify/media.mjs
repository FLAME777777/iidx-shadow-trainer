/** MED の自動検証。絵の続く曲と映像のある曲を、その場で作って流し、映像なしの曲と、画面の間隔・判定のずれを比べる。測るので、ほかの検証と同時に流さない。`node tools/verify/media.mjs [画面写しの保存先]` */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openApp, sleep } from './app.mjs';
import { STEPS } from './steps.mjs';

const shots = process.argv[2] ?? '';
const FFMPEG = path.resolve(import.meta.dirname, '../../desktop/app/ffmpeg/ffmpeg.exe');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'shadow-media-'));
const songs = path.join(data, 'songs');
fs.mkdirSync(songs);
fs.writeFileSync(path.join(data, 'song-folders.json'), JSON.stringify([{ id: 1, path: songs }]));
const checks = [];
const check = (name, ok, seen) => (checks.push(Boolean(ok)), console.log(ok ? '合格' : '不合格', name, JSON.stringify(seen ?? '')));
const MEASURES = 5;
const IMAGES = 32;
const id = (n) => (n + 36).toString(36).toUpperCase().padStart(2, '0');
const song = (title, head, body) => fs.writeFileSync(path.join(songs, `${title}.bms`), ['#PLAYER 1', `#TITLE ${title}`, '#ARTIST NONE', '#BPM 150', '#PLAYLEVEL 1', '#RANK 3', '#TOTAL 300', ...head, ...Array.from({ length: MEASURES }, (_, m) => `#00${m + 1}${m % 2 ? 18 : 19}:${'01'.repeat(16)}`), ...body].join('\r\n'));
// 絵と映像も、この場で描く。映像は 640×480・30fps
const maker = await openApp(data);
await maker.ready();
const made = await maker.run(`const c=document.createElement('canvas');c.width=640;c.height=480;const x=c.getContext('2d');const draw=i=>{const g=x.createLinearGradient(0,0,640,480);g.addColorStop(0,'hsl('+i*11+',80%,40%)');g.addColorStop(1,'hsl('+i*11+',80%,10%)');x.fillStyle=g;x.fillRect(0,0,640,480);x.fillStyle='#fff';x.font='200px sans-serif';x.fillText(i,200,300)};
const b64=async b=>{const u=new Uint8Array(await b.arrayBuffer());let s='';for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode(...u.subarray(i,i+32768));return btoa(s)};
const images=[];for(let i=0;i<${IMAGES};i++){draw(i);images.push(await b64(await new Promise(r=>c.toBlob(r,'image/png'))))}
const rec=new MediaRecorder(c.captureStream(30),{mimeType:'video/webm;codecs=vp9',videoBitsPerSecond:2e6});const parts=[];rec.ondataavailable=e=>parts.push(e.data);const end=new Promise(r=>rec.onstop=r);rec.start();for(let i=0;i<270;i++){draw(i);await sleep(33)}rec.stop();await end;return {images,video:await b64(new Blob(parts))}`);
await maker.close();
made.images.forEach((b, i) => fs.writeFileSync(path.join(songs, `img${i}.png`), Buffer.from(b, 'base64')));
fs.writeFileSync(path.join(songs, 'bga.webm'), Buffer.from(made.video, 'base64'));
song('PLAIN', [], []);
song('IMAGES', made.images.map((_, i) => `#BMP${id(i)} img${i}.png`), Array.from({ length: MEASURES }, (_, m) => `#00${m + 1}04:${Array.from({ length: 32 }, (_, k) => id((m * 32 + k) % IMAGES)).join('')}`));
song('VIDEO', ['#BMP01 bga.webm'], ['#00104:01']);
// 旧い映像。アプリが mp4 に変えたものを流す（MED-005）
execFileSync(FFMPEG, ['-v', 'error', '-i', path.join(songs, 'bga.webm'), '-c:v', 'mpeg1video', '-b:v', '4M', '-r', '30', path.join(songs, 'old.mpg')]);
song('OLD', ['#BMP01 old.mpg'], ['#00104:01']);

const app = await openApp(data);
await app.ready();
const run = (code) => app.run(STEPS + code);
try {
  await app.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await run(`await plug();await open('BMSプレイ');await until(()=>document.querySelector('.song-wheel'));for(let i=0;i<4&&!all('.wheel-item').some(e=>e.innerText.includes('手元の譜面'));i++)await key(2);await find('手元の譜面');await key(1);await sleep(400)`);
  const seen = {};
  for (let i = 0; i < 100 && !fs.readdirSync(path.join(data, 'movies')).some((n) => n.endsWith('.mp4')); i++) await sleep(100);
  for (const slow of [1, 4]) {
    await app.send('Emulation.setCPUThrottlingRate', { rate: slow });
    for (const title of ['PLAIN', 'IMAGES', 'VIDEO', 'OLD']) {
      await run(`await find('${title}');await key(1);await until(playing)`);
      const halfway = sleep(4500).then(() => shots && slow === 1 && app.send('Page.captureScreenshot', { format: 'png' }).then((r) => fs.writeFileSync(path.join(shots, `映像-${title}.png`), Buffer.from(r.data, 'base64'))));
      await halfway;
      // 画面の間隔は、写真を撮った後の 3秒だけを測る
      const got = await run(`const gaps=[];let last=0,stop=false;const tick=t=>{if(last)gaps.push(t-last);last=t;if(!stop)requestAnimationFrame(tick)};requestAnimationFrame(tick);let drift=[];const v=document.querySelector('.play-media video');for(let i=0;i<30;i++){await sleep(100);if(v&&!v.hidden)drift.push([v.currentTime,performance.now()/1000])}stop=true;gaps.sort((a,b)=>a-b);const shown=!!document.querySelector('.play-media.moving');const rate=drift.length>5?(drift.at(-1)[0]-drift[0][0])/(drift.at(-1)[1]-drift[0][1]):null;await until(()=>document.querySelector('.result-page'),30000);await sleep(1100);await key(1);await until(()=>document.querySelector('.song-wheel'));return {n:gaps.length,p50:+gaps[gaps.length>>1].toFixed(1),p99:+gaps[Math.floor(gaps.length*.99)].toFixed(1),late:gaps.filter(g=>g>25).length,shown,rate}`);
      seen[`${title}×${slow}`] = got;
      console.log(`  ${title} CPU 1/${slow}`, JSON.stringify(got));
    }
  }
  await app.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  check('絵の続く曲と、映像のある曲が、映像の場所に出る', seen['IMAGES×1'].shown && seen['VIDEO×1'].shown && seen['OLD×1'].shown && !seen['PLAIN×1'].shown);
  check('映像は、曲と同じ速さで進む', Math.abs(seen['VIDEO×1'].rate - 1) < 0.05 && Math.abs(seen['VIDEO×4'].rate - 1) < 0.1, [seen['VIDEO×1'].rate, seen['VIDEO×4'].rate]);
  for (const slow of [1, 4]) for (const title of ['IMAGES', 'VIDEO', 'OLD']) check(`${title}（CPU 1/${slow}）: コマ落ちが、映像なしより3秒で3コマを超えて増えない`, seen[`${title}×${slow}`].late <= seen[`PLAIN×${slow}`].late + 3, [seen[`PLAIN×${slow}`].late, seen[`${title}×${slow}`].late]);
  check('エラーが出ない', app.errors.length === 0, app.errors.slice(0, 2));
} catch (e) {
  if (shots) fs.writeFileSync(path.join(shots, '失敗-media.png'), Buffer.from((await app.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  check('最後まで進む', false, [String(e.message).slice(0, 300), app.errors.slice(0, 2)]);
} finally {
  await app.close();
  fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
process.exit(checks.every(Boolean) ? 0 : 1);
