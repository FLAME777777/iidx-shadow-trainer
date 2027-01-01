/** PC版に同梱する ffmpeg を、決まった版で用意する（MED-005）。中身が1つでも違えば止まる。版を変えるときは、public/licenses/FFmpeg-NOTICE.txt も直す */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// 月末の版は、配布元に2年残る。GPL の部品を含まない lgpl の版だけを使う
const NAME = 'ffmpeg-n9.1-70-g8012bd6348-win64-lgpl-shared-9.1';
const URL_ = `https://github.com/BtbN/FFmpeg-Builds/releases/download/autobuild-2026-12-31-12-43/${NAME}.zip`;
const SHA256 = 'c673ee8c24b61fcbbd7dba23e7f18a30dd4087f995c728b647ad2e4f2faab6bb';

const root = path.resolve(import.meta.dirname, '..');
const to = path.join(root, 'desktop', 'app', 'ffmpeg');
const mark = path.join(to, 'VERSION.txt');
const notices = () => {
  for (const f of ['FFmpeg-NOTICE.txt', 'LGPL-3.0.txt', 'GPL-3.0.txt']) fs.copyFileSync(path.join(root, 'public', 'licenses', f), path.join(to, f));
};
if (fs.existsSync(mark) && fs.readFileSync(mark, 'utf8').includes(SHA256)) {
  notices();
  process.exit(0);
}
console.log(`ffmpeg を取得しています: ${URL_}`);
const response = await fetch(URL_);
if (!response.ok) throw new Error(`HTTP ${response.status}`);
const bytes = Buffer.from(await response.arrayBuffer());
const got = createHash('sha256').update(bytes).digest('hex');
if (got !== SHA256) throw new Error(`中身が違います: ${got}`);

fs.rmSync(to, { recursive: true, force: true });
const work = `${to}.new`;
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
const zip = path.join(work, 'ffmpeg.zip');
fs.writeFileSync(zip, bytes);
// Windows に付属の tar は zip も開ける
execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', zip, '-C', work]);
fs.mkdirSync(to);
const bin = path.join(work, NAME, 'bin');
for (const f of fs.readdirSync(bin).filter((n) => n === 'ffmpeg.exe' || n.endsWith('.dll'))) fs.renameSync(path.join(bin, f), path.join(to, f));
fs.rmSync(work, { recursive: true, force: true });
notices();
fs.writeFileSync(mark, `${NAME}\r\n${URL_}\r\nsha256 ${SHA256}\r\n`);
