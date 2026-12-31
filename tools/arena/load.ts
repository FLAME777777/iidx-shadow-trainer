// 部屋の人数ごとの、中継サーバーの通信量と負荷を測る。使い方: TS を読める環境で load.ts [人数...]
// 1曲2分・1人2,000ノーツ（離鍵も含めて毎秒約33件の打鍵）と同じ速さで、10秒間送る
import { performance } from 'node:perf_hooks';
import { WebSocket } from 'ws';
import { placedHash } from '../../src/engine/arena/chart';
import { describeChart } from '../../src/engine/arena/client';
import { PROGRESS_MS, versionsText } from '../../src/engine/arena/protocol';
import type { ClientMessage, RoomView, ServerMessage } from '../../src/engine/arena/protocol';
import { generateChart } from '../../src/engine/generator';
import { DEFAULT_GENERATOR_CONFIG } from '../../src/engine/share';
import { startArenaServer } from './server';

const SECONDS = 10;
const EVENTS = Math.round(((2000 * 2) / 120) * (PROGRESS_MS / 1000));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

for (const count of process.argv.slice(2).map(Number)) {
  const server = await startArenaServer(0, '127.0.0.1');
  let [down, messages, room] = [0, 0, null as RoomView | null];
  const lags: number[] = [];
  const open = async (code: string) => {
    const ws = new WebSocket(`ws://127.0.0.1:${server.port}/?${new URLSearchParams({ room: code, name: `P${code ? 1 : 0}`, versions: versionsText })}`);
    ws.on('message', (raw) => {
      const text = String(raw);
      down += text.length;
      messages++;
      const m = JSON.parse(text) as ServerMessage;
      if (m.type === 'room') room = m.room;
      if (m.type === 'error') console.log('error', m.message);
      if (m.type === 'pong') lags.push(performance.now() - m.at);
    });
    await new Promise((r) => ws.once('open', r));
    await wait(30);
    return { send: (m: ClientMessage) => ws.send(JSON.stringify(m)) };
  };
  const host = await open('');
  if (count > 4) host.send({ type: 'size', size: count });
  await wait(50);
  const all = [host];
  while (all.length < count) all.push(await open(room!.code));
  host.send({ type: 'chart', chart: describeChart({ source: { kind: 'generated', config: DEFAULT_GENERATOR_CONFIG }, judgeTiming: 'normal' }) });
  await wait(500);
  const hash = placedHash(generateChart(DEFAULT_GENERATOR_CONFIG), 'random', room!.chart!.placementSeed);
  for (const p of all) p.send({ type: 'ready', chartHash: hash, options: { placement: 'random', gaugeType: 'normal', gaugeShift: 'under' } });
  await wait(300);
  host.send({ type: 'start' });
  await wait(200);
  if (room!.phase !== 'playing') throw new Error('始まらない');
  [down, messages] = [0, 0];
  const cpu = process.cpuUsage();
  for (let t = 0; t < SECONDS * 1000; t += PROGRESS_MS) {
    for (const p of all) p.send({ type: 'progress', progress: { exScore: t, judged: t, combo: 9, bp: 0, gaugeType: 'normal', gauge: 55.5, dead: false, stage: 'failed' }, events: Array.from({ length: EVENTS }, (_, i) => [i % 8, i % 2, 100_000 + t + i * 15]).flat() });
    host.send({ type: 'ping', at: performance.now() });
    await wait(PROGRESS_MS);
  }
  const used = process.cpuUsage(cpu);
  lags.sort((a, b) => a - b);
  console.log(`${count}人: 1人あたり下り ${(down / count / SECONDS / 1024).toFixed(1)}KB/秒、部屋全体 ${(down / SECONDS / 1024).toFixed(0)}KB/秒・${(messages / SECONDS).toFixed(0)}通/秒、2分で ${(down / SECONDS * 120 / 1048576).toFixed(1)}MB、CPU ${((used.user + used.system) / SECONDS / 10_000).toFixed(1)}%（送る側も含む）、往復の最大 ${lags.at(-1)!.toFixed(0)}ms`);
  server.close();
}
process.exit(0);
