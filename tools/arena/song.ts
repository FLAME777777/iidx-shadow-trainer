/**
 * 1人が選んだ曲を、残りの全員が受け取るまでを測る。同じ PC の中だけで動かす。
 * npx rolldown tools/arena/song.ts --format esm --platform node -o node_modules/.song.mjs --external ws && node node_modules/.song.mjs 2 4 16
 */
import { ArenaClient } from '../../src/engine/arena/client';
import { CHART_PATH } from '../../src/engine/arena/songParts';
import type { SongPart } from '../../src/engine/arena/songParts';
import { readBmsChart } from '../../src/engine/bms/bmsChart';
import { startArenaServer } from './server';

const MB = 1024 * 1024;
const SIZES = [17, 38, 150];
const text = `#TITLE T\n#BPM 150\n${Array.from({ length: 4 }, (_, m) => `#00${m + 1}18:01010101`).join('\n')}`;
const data = readBmsChart(new TextEncoder().encode(text)).data;
const wait = async (test: () => boolean) => {
  for (let i = 0; i < 6000 && !test(); i++) await new Promise((r) => setTimeout(r, 5));
  if (!test()) throw new Error(`終わらない: ${String(test)}`);
};

for (const people of process.argv.slice(2).map(Number)) {
  for (const size of SIZES) {
    const server = await startArenaServer(0, '127.0.0.1');
    const song: SongPart[] = [{ path: CHART_PATH, bytes: new TextEncoder().encode(text) }, { path: 'a/b/c/d/x.ogg', bytes: new Uint8Array(size * MB).fill(7) }];
    let done = 0;
    let packs = 0;
    const host = new ArenaClient(() => Promise.resolve(data), { pack: () => (packs++, Promise.resolve(song)), keep: () => Promise.resolve() });
    host.connect(`127.0.0.1:${server.port}`, '', 'P0');
    await wait(() => host.getState().room !== null);
    const others = Array.from({ length: people - 1 }, () => new ArenaClient(undefined, { pack: () => Promise.reject(new Error()), keep: (_, parts) => Promise.resolve(void (done += parts[1].bytes.length === size * MB ? 1 : 0)) }));
    others.forEach((c, i) => c.connect(`127.0.0.1:${server.port}`, host.getState().room!.code, `P${i + 1}`));
    await wait(() => host.getState().room!.players.length === people);
    const from = performance.now();
    host.proposeChart({ judgeTiming: 'normal', source: { kind: 'bms', md5: 'b'.repeat(32), title: 'T', artist: '', level: '1' } }, data);
    await wait(() => done === people - 1);
    const sec = (performance.now() - from) / 1000;
    console.log(`${people}人・${size}MB: 全員が受け取るまで ${sec.toFixed(2)}秒（合わせて毎秒 ${((size * (people - 1)) / sec).toFixed(0)}MB）、まとめた回数 ${packs}`);
    [host, ...others].forEach((c) => c.disconnect());
    server.close();
  }
}
process.exit(0);
