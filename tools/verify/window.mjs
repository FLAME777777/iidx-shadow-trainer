/** WIN-001 の自動検証。初回の全画面・F11・大きさと場所の記憶。画面の前面に窓を出すので、PC を使っていないときに流す */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openApp, sleep } from './app.mjs';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'shadow-window-'));
const checks = [];
const check = (name, ok, seen) => (checks.push(ok), console.log(ok ? '合格' : '不合格', name, ok ? '' : JSON.stringify(seen)));
const file = path.join(data, 'window.json');
const session = async (work) => {
  const app = await openApp(data, { aside: false });
  await app.ready();
  await sleep(500);
  const look = () => app.run(`return {full:innerWidth*devicePixelRatio>=screen.width*devicePixelRatio-1&&innerHeight>=screen.height-1,w:Math.round(innerWidth*devicePixelRatio),h:Math.round(innerHeight*devicePixelRatio),x:screenX,y:screenY}`);
  const f11 = async () => {
    await app.run(`window.dispatchEvent(new KeyboardEvent('keydown',{code:'F11',bubbles:true,cancelable:true}))`);
    await sleep(700);
  };
  await work(look, f11);
  // 書き終わった大きさと場所を残して閉じる
  void app.run(`await invoke('window_quit')`);
  await Promise.race([app.exited, sleep(3000)]);
  app.app.kill();
  await sleep(500);
};
try {
  let small;
  await session(async (look, f11) => {
    const first = await look();
    check('初めては全画面', first.full, first);
    await f11();
    small = await look();
    check('F11 で窓に戻る', !small.full && small.w === 1280 && small.h === 720, small);
  });
  await session(async (look, f11) => {
    const again = await look();
    check('前と同じ大きさと場所で開く', JSON.stringify(again) === JSON.stringify(small), { again, small });
    await f11();
    const full = await look();
    check('F11 で全画面になる', full.full, full);
  });
  await session(async (look, f11) => {
    const full = await look();
    check('全画面で閉じたら、全画面で開く', full.full, full);
    await f11();
    const back = await look();
    check('戻すと、元の大きさと場所', JSON.stringify(back) === JSON.stringify(small), { back, small });
  });
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), x: 30_000, y: 30_000, width: 1000, height: 600 }));
  await session(async (look) => {
    const at = await look();
    const inside = at.x >= 0 && at.y >= 0 && at.x < 8000 && at.y < 5000;
    check('前の画面がなければ、主な画面に出す', inside && at.w === 1000 && at.h === 600, at);
  });
} finally {
  fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
process.exit(checks.every(Boolean) ? 0 : 1);
