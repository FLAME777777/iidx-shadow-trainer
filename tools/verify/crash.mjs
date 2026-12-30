/** DATA-001 の自動検証。保存している途中で PC版を強制終了し、前の内容が残っているかを見る。`node tools/verify/crash.mjs [回数]` */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openApp, sleep } from './app.mjs';

const times = Number(process.argv[2] ?? 8);
/** 記録は、大きな1件を1つの書き込みで入れ替える。途中の姿なら、番号と中身が食い違う */
const DB = `const db=await new Promise((ok,no)=>{const q=indexedDB.open('verify-crash',1);q.onupgradeneeded=()=>q.result.createObjectStore('rows');q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error)});const write=n=>new Promise((ok,no)=>{const t=db.transaction('rows','readwrite',{durability:'strict'});for(let i=0;i<20;i++)t.objectStore('rows').put(new Array(5000).fill(n),i);t.oncomplete=ok;t.onabort=()=>no(t.error)});`;
const one = async (k) => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'shadow-crash-'));
  try {
    const first = await openApp(data);
    await first.ready();
    await first.run(`${DB}await write(1);await invoke('settings_save',{changes:{'verify:n':'1','verify:big':'1'.repeat(200000)}});(async()=>{for(let n=2;;n++)await write(n%10)})();(async()=>{for(let n=2;;n++)await invoke('settings_save',{changes:{'verify:n':String(n%10),'verify:big':String(n%10).repeat(200000)}})})();return 1`);
    await sleep(400 + k * 137);
    process.kill(first.app.pid, 'SIGKILL');
    await first.exited;
    await sleep(800);
    const again = await openApp(data);
    await again.ready();
    const found = await again.run(`${DB}const rows=await new Promise(ok=>{const q=db.transaction('rows').objectStore('rows').getAll();q.onsuccess=()=>ok(q.result)});const s=await invoke('settings_load');return {rows:rows.length,kinds:new Set(rows.flat()).size,n:s['verify:n'],same:new Set(s['verify:big']).size===1&&s['verify:big'][0]===s['verify:n'],long:s['verify:big'].length}`);
    await again.close();
    const broken = fs.existsSync(path.join(data, 'settings.broken.json'));
    return found.rows === 20 && found.kinds === 1 && found.same && found.long === 200000 && !broken ? null : JSON.stringify({ ...found, broken });
  } finally {
    fs.rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
};
const failures = [];
for (let k = 0; k < times; k += 2) failures.push(...(await Promise.all([k, k + 1].filter((n) => n < times).map(one))).filter(Boolean));
console.log(failures.length === 0 ? `${times}回の強制終了のすべてで、設定と記録がそろって残った` : failures.join('\n'));
process.exit(failures.length === 0 ? 0 : 1);
