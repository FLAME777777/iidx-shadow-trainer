import { describe, expect, it } from 'vitest';
import { ArenaClient, describeChart, roomUrl } from '../arena/client';
import { ServerClock } from '../arena/clock';
import { ArenaLobby } from '../arena/lobby';
import { LEAD_MS, RESULT_WAIT_MS, versionsText } from '../arena/protocol';
import type { ArenaChart, ClientMessage, RoomView, ServerMessage } from '../arena/protocol';
import { generateChart } from '../generator';
import { buildPlayChart } from '../playChart';
import { PlaySession } from '../playSession';
import { createRng } from '../prng';
import { serializeBundle } from '../runArchive';
import type { RunBundle } from '../runTypes';
import { DEFAULT_GENERATOR_CONFIG, DEFAULT_PLAY_SETTINGS } from '../share';

const SPEC: Omit<ArenaChart, 'chartHash'> = {
  config: { ...DEFAULT_GENERATOR_CONFIG, measures: 8, seed: 4 }, placement: 'random', placementSeed: 9, gaugeType: 'normal', judgeTiming: 'normal',
};
const CHART = describeChart(SPEC);

function play(startedAt: number, skip: number, spec = SPEC): RunBundle {
  const out: RunBundle[] = [];
  const { chart } = buildPlayChart(generateChart(spec.config), spec.placement, spec.placementSeed);
  const rng = createRng(skip);
  const s = new PlaySession(() => ({ settings: DEFAULT_PLAY_SETTINGS, rate: 1, gamepadId: null, estimatedHz: 60, appVersion: 't' }), (b) => out.push(b));
  s.loadChart(chart, spec.placement, spec.placementSeed, 'normal');
  s.resume(0);
  chart.notes.forEach((n, i) => {
    if (i % skip === 0) return;
    const at = n.timeMs + (rng() - 0.5) * 20;
    s.input({ lane: n.l, kind: 'press', source: 'gamepad', chartMs: at, perfMs: at, quantMs: 1 }, true);
  });
  s.finish('end', chart.totalDurationMs, 0);
  out[0].record.startedAt = new Date(startedAt).toISOString();
  out[0].record.endedAt = new Date(startedAt + chart.totalDurationMs).toISOString();
  return out[0];
}
const resultOf = (b: RunBundle): ClientMessage => ({ type: 'result', run: JSON.parse(serializeBundle(b)) as unknown });

function setup(count = 2) {
  let now = 1_800_000_000_000;
  const lobby = new ArenaLobby(() => now);
  const join = (room: string, name: string) => {
    const got = { room: null as unknown as RoomView, errors: [] as string[], id: '' };
    const c = lobby.connect(new URLSearchParams({ room, name, versions: versionsText }), (m: ServerMessage) => {
      if (m.type === 'room') got.room = m.room;
      if (m.type === 'error') got.errors.push(m.message);
      if (m.type === 'welcome') got.id = m.id;
    });
    return { got, send: (m: ClientMessage) => c.receive(JSON.stringify(m)), close: c.close };
  };
  const host = join('', 'A');
  const others = Array.from({ length: count - 1 }, (_, i) => join(host.got.room.code, 'BCDEFGH'[i]));
  const all = [host, ...others];
  const start = () => {
    host.send({ type: 'chart', chart: CHART });
    all.forEach((p) => p.send({ type: 'ready', chartHash: CHART.chartHash }));
    host.send({ type: 'start' });
  };
  return { lobby, join, host, others, all, start, wait: (ms: number) => void (now += ms), now: () => now };
}

describe('アリーナの部屋', () => {
  it('全員の準備がそろうと、同じ開始時刻が配られる', () => {
    const { host, others: [b], now } = setup();
    host.send({ type: 'chart', chart: CHART });
    host.send({ type: 'ready', chartHash: CHART.chartHash });
    host.send({ type: 'start' });
    expect(host.got.errors.at(-1)).toContain('準備のできていない人');
    b.send({ type: 'start' });
    expect(b.got.errors.at(-1)).toContain('部屋主だけ');
    b.send({ type: 'ready', chartHash: 'ちがう' });
    expect(b.got.errors.at(-1)).toContain('同じ譜面を作れません');
    b.send({ type: 'ready', chartHash: CHART.chartHash });
    host.send({ type: 'start' });
    expect(b.got.room).toMatchObject({ phase: 'playing', startAt: now() + LEAD_MS });
    expect(b.got.room).toEqual(host.got.room);
  });

  it('途中経過で順位が動き、最後は打鍵から採点し直した成績で決まる', () => {
    const { host, others: [b], start, wait, lobby, now } = setup();
    start();
    const startAt = host.got.room.startAt!;
    wait(LEAD_MS + 1000);
    host.send({ type: 'progress', progress: { exScore: 20, judged: 12, combo: 5, bp: 1, gauge: 30, dead: false } });
    b.send({ type: 'progress', progress: { exScore: 1e9, judged: 12, combo: 5, bp: 0, gauge: 900, dead: false } });
    lobby.tick();
    expect(b.got.room.players.map((p) => p.rank)).toEqual([2, 1]);
    // ありえない点数は、その譜面の上限までにする
    expect(b.got.room.players[1].progress!.exScore).toBeLessThanOrEqual(generateChart(SPEC.config).notes.length * 4);
    expect(b.got.room.players[1].progress!.gauge).toBe(100);

    wait(20_000);
    host.send(resultOf(play(startAt, 20)));
    expect(host.got.room.phase).toBe('playing');
    b.send(resultOf(play(startAt, 4)));
    expect(host.got.room.phase).toBe('result');
    expect(host.got.room.players).toMatchObject([{ rank: 1, verified: true, state: 'finished' }, { rank: 2, verified: true }]);
    expect(now()).toBeGreaterThan(startAt);

    host.send({ type: 'lobby' });
    expect(host.got.room).toMatchObject({ phase: 'lobby', chart: { chartHash: CHART.chartHash } });
  });

  it('書き換えた成績・別の譜面・前に遊んだ記録には、順位を付けない', () => {
    const { all, start, wait, host } = setup(4);
    start();
    const startAt = host.got.room.startAt!;
    wait(LEAD_MS + 20_000);
    const forged = play(startAt, 4);
    forged.record.digest.exScore += 100;
    all[0].send(resultOf(forged));
    all[1].send(resultOf(play(startAt, 5, { ...SPEC, placementSeed: 10 })));
    all[2].send(resultOf(play(startAt - 3_600_000, 5)));
    all[3].send(resultOf(play(startAt, 3)));
    const { players } = host.got.room;
    expect(players.map((p) => p.rank)).toEqual([null, null, null, 1]);
    expect(players.map((p) => p.verified)).toEqual([false, false, false, true]);
    expect(players[1].remarks.join()).toContain('この対戦の譜面ではありません');
    expect(players[2].remarks.join()).toContain('時間のプレイではありません');
  });

  it('抜けた人や、成績の届かない人がいても、対戦は終わる', () => {
    const { host, others: [b, c], start, wait, lobby } = setup(3);
    start();
    const startAt = host.got.room.startAt!;
    wait(LEAD_MS);
    host.close();
    expect(b.got.room.hostId).toBe(b.got.id);
    wait(20_000);
    b.send(resultOf(play(startAt, 6)));
    expect(c.got.room.phase).toBe('playing');
    wait(RESULT_WAIT_MS + 60_000);
    lobby.tick();
    expect(c.got.room).toMatchObject({ phase: 'result', players: [{ state: 'gone' }, { rank: 1 }, { state: 'gone' }] });
  });

  it('全員が知らせた所持譜面のうち、共通のものだけを候補にする', () => {
    const { host, others: [b] } = setup();
    const h = (n: number) => n.toString(16).padStart(12, '0');
    host.send({ type: 'library', hashes: [h(1), h(2), h(3), '<script>'] });
    expect(host.got.room.library).toMatchObject({ players: 1, count: 0 });
    b.send({ type: 'library', hashes: [h(2), h(3), h(4), '<script>'] });
    expect(host.got.room.library).toEqual({ players: 2, count: 2, shared: [h(2), h(3)] });
    b.close();
    expect(host.got.room.library.count).toBe(0);
  });

  it('版の違う人、ない部屋、エンドレスの譜面を断り、空いた部屋は消す', () => {
    const { lobby, host, others: [b], join } = setup();
    expect(() => lobby.connect(new URLSearchParams({ versions: 'x' }), () => {})).toThrow(/版が違います/);
    expect(() => join('NOROOM', 'X')).toThrow(/ありません/);
    host.send({ type: 'chart', chart: { ...CHART, config: { ...CHART.config, infinite: true } } });
    expect(host.got.errors.at(-1)).toContain('エンドレス');
    host.send(null as unknown as ClientMessage);
    host.close();
    b.close();
    expect(lobby.roomCount).toBe(0);
  });
});

describe('時計合わせ', () => {
  it('往復の遅れがばらついても、開始のずれは最短の往復の半分に収まる', () => {
    const rng = createRng(1);
    for (const trueOffset of [-3_600_000, 0, 1234]) {
      const clock = new ServerClock();
      for (let i = 0; i < 8; i++) {
        // 行きと帰りの遅れは別々で、ときどき大きく遅れる
        const [up, down] = [10 + rng() * 40 + (rng() < 0.3 ? 200 : 0), 10 + rng() * 40];
        const sent = i * 120;
        clock.add(sent, sent + up + trueOffset, sent + up + down);
      }
      expect(Math.abs(clock.toLocal(1e6 + trueOffset) - 1e6)).toBeLessThanOrEqual(clock.errorMs!);
      expect(clock.errorMs!).toBeLessThan(50);
    }
  });

  it('サーバーの住所を、部屋と版の付いた WebSocket の住所にする', () => {
    expect(roomUrl('localhost:8787', 'abc', '名 前')).toMatch(/^ws:\/\/localhost:8787\/\?room=ABC&name=/);
    expect(roomUrl('https://example.test', '', 'x')).toMatch(/^wss:\/\/example\.test\//);
    expect(() => roomUrl('ftp://example.test', '', 'x')).toThrow();
  });
});

describe('中継サーバーとの通信', () => {
  it('2人がつながり、譜面を決めて、同じ時刻に始まる', async () => {
    const path = '../../../tools/arena/server';
    const { startArenaServer } = (await import(/* @vite-ignore */ path)) as { startArenaServer: (port: number, host: string) => Promise<{ port: number; close: () => void }> };
    const server = await startArenaServer(0, '127.0.0.1');
    const [a, b] = [new ArenaClient(), new ArenaClient()];
    const until = async (test: () => boolean) => {
      for (let i = 0; i < 300 && !test(); i++) await new Promise((r) => setTimeout(r, 10));
      expect(test()).toBe(true);
    };
    try {
      const address = `127.0.0.1:${server.port}`;
      a.connect(address, '', 'A');
      await until(() => a.getState().room !== null);
      b.connect(address, a.getState().room!.code, 'B');
      await until(() => a.getState().room!.players.length === 2 && b.getState().rttMs !== null && a.getState().rttMs !== null);
      a.proposeChart(SPEC);
      await until(() => b.getState().room!.chart !== null);
      a.ready(true);
      b.ready(true);
      await until(() => a.getState().room!.players.every((p) => p.state === 'ready'));
      a.send({ type: 'start' });
      await until(() => b.getState().room!.phase === 'playing' && a.getState().room!.phase === 'playing');
      expect(Math.abs(a.msUntilStart() - b.msUntilStart())).toBeLessThan(20);
      expect(a.msUntilStart()).toBeGreaterThan(LEAD_MS - 1000);

      const c = new ArenaClient();
      c.connect(address, 'NOROOM', 'C');
      await until(() => c.getState().error !== null);
      expect(c.getState().error).toContain('その部屋はありません');
    } finally {
      a.disconnect();
      b.disconnect();
      server.close();
    }
  });
});
