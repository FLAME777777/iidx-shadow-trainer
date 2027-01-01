import { describe, expect, it } from 'vitest';
import { ArenaClient, describeChart, roomUrl } from '../arena/client';
import { ServerClock } from '../arena/clock';
import { ArenaLobby } from '../arena/lobby';
import { LEAD_MS, RESULT_WAIT_MS, versionsText } from '../arena/protocol';
import type { ArenaChart, ClientMessage, PlayerOptions, RoomView, ServerMessage } from '../arena/protocol';
import { generateChart } from '../generator';
import { placeChart, placedHash } from '../arena/chart';
import { GhostLane, cleanEvents } from '../arena/ghost';
import { bmsToChart, packBms, readBmsChart } from '../bms/bmsChart';
import { PlaySession } from '../playSession';
import { createRng } from '../prng';
import { serializeBundle } from '../runArchive';
import type { RunBundle } from '../runTypes';
import { DEFAULT_GENERATOR_CONFIG, DEFAULT_PLAY_SETTINGS } from '../share';
import { DEFAULT_RATES } from '../versus/clearRates';
import type { Stage } from '../versus/clearRates';
import { defaultPoints, placeOf, pointsFor } from '../arena/points';
import { CHART_PATH, MAX_SONG_BYTES, PART_BYTES, checkSongList, cutSong, framePart, partCount, splitSong } from '../arena/songParts';
import type { SongList, SongPart } from '../arena/songParts';
import { SongBudget, SongRelay } from '../arena/songRelay';
import type { GaugeShift, GaugeType, MatchShift, PlacementOption, SelectGauge } from '../types';

const CONFIG = { ...DEFAULT_GENERATOR_CONFIG, measures: 8, seed: 4 };
const SPEC: Omit<ArenaChart, 'chartHash'> = { source: { kind: 'generated', config: CONFIG }, judgeTiming: 'normal' };
const optionsOf = (placement: PlacementOption, gaugeType: SelectGauge = 'normal', gaugeShift: MatchShift = 'freeze'): PlayerOptions => ({ placement, gaugeType, gaugeShift });
const CHART = describeChart(SPEC);
const BASE = generateChart(CONFIG);

/** 作り物の BMS。曲名などは送られる側にも見えるが、音のファイル名は入らない */
const BMS_TEXT = `#TITLE ひみつ\n#WAV01 kick.wav\n#BPM 150\n${Array.from({ length: 6 }, (_, m) => [1, 2, 4, 9].map((c, i) => `#00${m + 1}1${c}:${'0'.repeat(i * 2)}01${'0'.repeat(6 - i * 2)}`).join('\n')).join('\n')}`;
const BMS = readBmsChart(new TextEncoder().encode(BMS_TEXT)).data;
const BMS_SPEC: Omit<ArenaChart, 'chartHash'> = { ...SPEC, source: { kind: 'bms', md5: 'b'.repeat(32), title: 'ひみつ', artist: 'X', level: '12' } };

function play(startedAt: number, skip: number, seed: number, placement: PlacementOption = 'random', base = BASE, gaugeType: GaugeType = 'normal', gaugeShift: GaugeShift = 'freeze'): RunBundle {
  const out: RunBundle[] = [];
  const chart = placeChart(base, placement, seed);
  const rng = createRng(skip);
  const s = new PlaySession(() => ({ settings: DEFAULT_PLAY_SETTINGS, rate: 1, gamepadId: null, estimatedHz: 60, appVersion: 't' }), (b) => out.push(b));
  s.setGaugeShift(gaugeShift);
  s.loadChart(chart, placement, seed, gaugeType);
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
    const got = { room: null as unknown as RoomView, errors: [] as string[], id: '', other: [] as ServerMessage[], song: [] as ServerMessage[], parts: [] as Uint8Array[] };
    const c = lobby.connect(new URLSearchParams({ room, name, versions: versionsText }), (m) => {
      if (m instanceof Uint8Array) return void got.parts.push(m);
      if (m.type === 'room') got.room = m.room;
      if (m.type === 'error') got.errors.push(m.message);
      if (m.type === 'welcome') got.id = m.id;
      if (m.type === 'inputs' || m.type === 'chart-data') got.other.push(m);
      if (m.type.startsWith('song-')) got.song.push(m);
    });
    return { got, send: (m: ClientMessage) => c.receive(JSON.stringify(m)), put: (bytes: Uint8Array) => c.receive(bytes), close: c.close };
  };
  const host = join('', 'A');
  if (count > 4) host.send({ type: 'size', size: count });
  const others = [] as ReturnType<typeof join>[];
  for (let i = 1; i < count; i++) others.push(join(host.got.room.code, String.fromCharCode(65 + i)));
  const all = [host, ...others];
  const start = () => {
    host.send({ type: 'chart', chart: CHART });
    all.forEach((p) => p.send(ready()));
    host.send({ type: 'start' });
  };
  const ready = (placement: PlacementOption = 'random', base = BASE, options = optionsOf(placement)): ClientMessage => ({ type: 'ready', options, chartHash: placedHash(base, placement, host.got.room.chart!.placementSeed) });
  const seed = () => host.got.room.chart!.placementSeed;
  return { lobby, join, host, others, all, start, ready, seed, wait: (ms: number) => void (now += ms), now: () => now };
}

describe('アリーナの部屋', () => {
  it('全員の準備がそろうと、同じ開始時刻が配られる', () => {
    const { host, others: [b], now, ready } = setup();
    host.send({ type: 'chart', chart: CHART });
    host.send(ready());
    host.send({ type: 'start' });
    expect(host.got.errors.at(-1)).toContain('準備のできていない人');
    b.send({ type: 'start' });
    expect(b.got.errors.at(-1)).toContain('部屋主だけ');
    b.send({ type: 'ready', chartHash: 'ちがう', options: optionsOf('random') });
    expect(b.got.errors.at(-1)).toContain('同じ譜面を作れません');
    b.send(ready('mirror'));
    host.send({ type: 'start' });
    expect(b.got.room).toMatchObject({ phase: 'playing', startAt: now() + LEAD_MS });
    expect(b.got.room).toEqual(host.got.room);
  });

  it('途中経過で順位が動き、最後は打鍵から採点し直した成績で決まる', () => {
    const { host, others: [b], start, wait, lobby, now, seed } = setup();
    start();
    const startAt = host.got.room.startAt!;
    wait(LEAD_MS + 1000);
    host.send({ type: 'progress', progress: { exScore: 20, judged: 12, combo: 5, bp: 1, gaugeType: 'normal', gauge: 30, dead: false, stage: 'failed' } });
    b.send({ type: 'progress', progress: { exScore: 1e9, judged: 12, combo: 5, bp: 0, gaugeType: 'normal', gauge: 900, dead: false, stage: 'failed' } });
    lobby.tick();
    expect(b.got.room.players.map((p) => p.rank)).toEqual([2, 1]);
    // ありえない点数は、その譜面の上限までにする
    expect(b.got.room.players[1].progress!.exScore).toBeLessThanOrEqual(BASE.notes.length * 4);
    expect(b.got.room.players[1].progress!.gauge).toBe(100);

    wait(20_000);
    host.send(resultOf(play(startAt, 20, seed())));
    expect(host.got.room.phase).toBe('playing');
    b.send(resultOf(play(startAt, 4, seed())));
    expect(host.got.room.phase).toBe('result');
    expect(host.got.room.players).toMatchObject([{ rank: 1, verified: true, state: 'finished' }, { rank: 2, verified: true }]);
    expect(now()).toBeGreaterThan(startAt);

    host.send({ type: 'lobby' });
    expect(host.got.room).toMatchObject({ phase: 'lobby', chart: null, songs: 1, pickerId: b.got.id });
  });

  it('書き換えた成績・別の譜面・前に遊んだ記録には、順位を付けない', () => {
    const { all, start, wait, host, seed } = setup(4);
    start();
    const startAt = host.got.room.startAt!;
    wait(LEAD_MS + 20_000);
    const forged = play(startAt, 4, seed());
    forged.record.digest.exScore += 100;
    all[0].send(resultOf(forged));
    all[1].send(resultOf(play(startAt, 5, seed() + 1)));
    all[2].send(resultOf(play(startAt - 3_600_000, 5, seed())));
    all[3].send(resultOf(play(startAt, 3, seed())));
    const { players } = host.got.room;
    expect(players.map((p) => p.rank)).toEqual([null, null, null, 1]);
    expect(players.map((p) => p.verified)).toEqual([false, false, false, true]);
    expect(players[1].remarks.join()).toContain('この対戦の譜面ではありません');
    expect(players[2].remarks.join()).toContain('時間のプレイではありません');
  });

  it('抜けた人や、成績の届かない人がいても、対戦は終わる', () => {
    const { host, others: [b, c], start, wait, lobby, seed } = setup(3);
    start();
    const startAt = host.got.room.startAt!;
    wait(LEAD_MS);
    host.close();
    expect(b.got.room.hostId).toBe(b.got.id);
    wait(20_000);
    b.send(resultOf(play(startAt, 6, seed())));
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
    host.send({ type: 'chart', chart: { ...CHART, source: { kind: 'generated', config: { ...CONFIG, infinite: true } } } });
    expect(host.got.errors.at(-1)).toContain('エンドレス');
    host.send(null as unknown as ClientMessage);
    host.close();
    b.close();
    expect(lobby.roomCount).toBe(0);
  });
});

describe('配置とアシスト', () => {
  it('同じ配置を選んだ人は同じ譜面になり、部屋が決めた Seed は対戦のたびに変わる', () => {
    const { host, others: [b, c], all, ready, seed, wait } = setup(3);
    host.send({ type: 'chart', chart: CHART });
    const first = seed();
    host.send(ready('s-random'));
    b.send(ready('s-random'));
    c.send(ready('regular'));
    const hashes = host.got.room.players.map((p) => p.chartHash);
    expect(hashes[0]).toBe(hashes[1]);
    expect(hashes[2]).not.toBe(hashes[0]);
    host.send({ type: 'start' });
    all.forEach((p) => p.send({ type: 'retire' }));
    host.send({ type: 'lobby' });
    wait(1000);
    b.send({ type: 'chart', chart: CHART });
    expect(seed()).not.toBe(first);
    expect(host.got.room.players.every((p) => p.options === null && p.state === 'waiting')).toBe(true);
    wait(1);
  });

  it('自分の選んだ配置と違う譜面の成績は、認めない', () => {
    const { host, others: [b], ready, seed, wait } = setup();
    host.send({ type: 'chart', chart: CHART });
    host.send(ready('regular'));
    b.send(ready('mirror'));
    host.send({ type: 'start' });
    const startAt = host.got.room.startAt!;
    wait(LEAD_MS + 20_000);
    host.send(resultOf(play(startAt, 4, seed(), 'mirror')));
    b.send(resultOf(play(startAt, 9, seed(), 'mirror')));
    expect(host.got.room.players.map((p) => p.verified)).toEqual([false, true]);
  });

  it('ゲージとなくなったときの扱いは各自が選ぶ。準備完了のときと違う成績は認めない', () => {
    const { host, others: [b, c, d], all, ready, seed, wait } = setup(4);
    host.send({ type: 'chart', chart: CHART });
    host.send(ready('random', BASE, optionsOf('random', 'ex-hard')));
    b.send(ready('random', BASE, optionsOf('random', 'ex-hard', 'under')));
    c.send(ready('random', BASE, optionsOf('random', 'hard')));
    d.send(ready('random', BASE, optionsOf('random', 'ex-hard')));
    expect(host.got.room.players.map((p) => p.options?.gaugeType)).toEqual(['ex-hard', 'ex-hard', 'hard', 'ex-hard']);
    host.send({ type: 'start' });
    const startAt = host.got.room.startAt!;
    wait(LEAD_MS + 20_000);
    const run = (gaugeType: GaugeType, shift: GaugeShift) => resultOf(play(startAt, 4, seed(), 'random', BASE, gaugeType, shift));
    host.send(run('ex-hard', 'freeze'));
    b.send(run('ex-hard', 'under'));
    c.send(run('ex-hard', 'freeze'));
    d.send(run('ex-hard', 'continue'));
    const { players } = host.got.room;
    expect(players.map((p) => p.verified)).toEqual([true, true, false, false]);
    // 反応しなくなった人は、そこから点数が増えない
    expect(players.map((p) => p.rank)).toEqual([2, 1, null, null]);
    expect(players[0].progress!.exScore).toBeLessThan(players[1].progress!.exScore);
    expect(all).toHaveLength(4);
  });

  it('アリーナで選べない扱いでは準備できない', () => {
    const { host, ready } = setup();
    host.send({ type: 'chart', chart: CHART });
    host.send(ready('random', BASE, { ...optionsOf('random', 'hard'), gaugeShift: 'continue' as MatchShift }));
    expect(host.got.errors.at(-1)).toContain('ゲージの指定');
    expect(host.got.room.players[0].state).toBe('waiting');
  });

  it.each(['h-random', 'all-scratch', 'no-scratch', 'alt-mirror'] as const)('アシスト扱いの配置（%s）では準備できない', (placement) => {
    const { host, ready } = setup();
    host.send({ type: 'chart', chart: CHART });
    host.send(ready(placement));
    expect(host.got.errors.at(-1)).toContain('アリーナでは選べません');
    expect(host.got.room.players[0].state).toBe('waiting');
  });

  it('ノーツを減らす設定の譜面では対戦できない', () => {
    const { host } = setup();
    host.send({ type: 'chart', chart: { ...CHART, source: { kind: 'generated', config: { ...CONFIG, arrange: { thin: 1 } } } } });
    expect(host.got.errors.at(-1)).toContain('アリーナでは使えません');
  });
});

describe('試合の得点・選曲の順番・倍率', () => {
  const progressOf = (exScore: number, bp = 0, stage: Stage = 'failed') => ({ type: 'progress' as const, progress: { exScore, judged: 1, combo: 0, bp, gaugeType: 'normal' as const, gauge: 50, dead: false, stage } });
  const table = (room: RoomView) => room.players.map((p) => [p.rank, p.points, p.total, p.place]);
  /** 選ぶ番の人が選ぶ */
  const pick = (s: ReturnType<typeof setup>) => {
    s.wait(1000);
    s.all.find((p) => p.got.id === s.host.got.room.pickerId)!.send({ type: 'chart', chart: CHART });
  };
  /** 全員が、決めた間引き方で1曲遊ぶ。null は棄権 */
  const song = (s: ReturnType<typeof setup>, skips: (number | null)[], shift: MatchShift = 'freeze', gauge: SelectGauge = 'normal') => {
    if (!s.host.got.room.chart) pick(s);
    s.all.forEach((p) => p.send(s.ready('random', BASE, optionsOf('random', gauge, shift))));
    s.host.send({ type: 'start' });
    const startAt = s.host.got.room.startAt!;
    s.wait(LEAD_MS + 20_000);
    skips.forEach((skip, i) => s.all[i].send(skip === null ? { type: 'retire' } : resultOf(play(startAt, skip, s.seed(), 'random', BASE, gauge, shift))));
  };

  it('部屋に入れる人数は2〜16人で、部屋主が決める', () => {
    const { join, host } = setup(4);
    expect(host.got.room.size).toBe(4);
    for (const size of [1, 17, 4.5]) {
      host.send({ type: 'size', size });
      expect(host.got.errors.at(-1)).toContain('人数が読めません');
    }
    host.send({ type: 'size', size: 3 });
    expect(host.got.errors.at(-1)).toContain('今いる人数より少なく');
    host.send({ type: 'size', size: 5 });
    join(host.got.room.code, 'E').close();
    host.send({ type: 'size', size: 4 });
    expect(() => join(host.got.room.code, 'E')).toThrow(/満員/);
  });

  it('1位2点、2位1点、3位と4位は0点。同じ順位なら同じ点で、合計点が次の曲へ続く', () => {
    const s = setup(4);
    s.host.send({ type: 'chart', chart: CHART });
    expect(table(s.host.got.room)[0]).toEqual([null, null, 0, null]);
    song(s, [20, 9, 5, 3]);
    expect(table(s.host.got.room)).toEqual([[1, 2, 2, 1], [2, 1, 1, 2], [3, 0, 0, 3], [4, 0, 0, 3]]);
    s.host.send({ type: 'lobby' });
    expect(s.host.got.room).toMatchObject({ songs: 1, players: [{ total: 2 }, { total: 1 }, { total: 0 }, { total: 0 }] });
    // 同じ打鍵の2人が1位。次の人は3位で0点。棄権した人には順位も点もない
    song(s, [5, 20, 20, null]);
    expect(table(s.host.got.room)).toEqual([[3, 0, 2, 2], [1, 2, 3, 1], [1, 2, 2, 2], [null, 0, 0, 4]]);
    s.host.send({ type: 'lobby' });
    s.others[0].send({ type: 'restart' });
    expect(s.others[0].got.errors.at(-1)).toContain('部屋主だけ');
    s.host.send({ type: 'restart' });
    expect(s.host.got.room).toMatchObject({ songs: 0, songTotal: 4, chart: null, pickerId: s.host.got.id });
    expect(table(s.host.got.room).map((r) => r.slice(2))).toEqual(Array(4).fill([0, null]));
  });

  it('初めは人数分の曲数で、1人1曲ずつ順番に選ぶ。全曲終わると、次は新しい試合になる', () => {
    const s = setup(3);
    const [b, c] = s.others;
    expect(s.host.got.room).toMatchObject({ songs: 0, songTotal: 3, songCount: null, pickerId: s.host.got.id });
    b.send({ type: 'chart', chart: CHART });
    expect(b.got.errors.at(-1)).toContain('選ぶ番ではありません');
    const pickers: string[] = [];
    for (let i = 0; i < 3; i++) {
      pickers.push(s.host.got.room.pickerId);
      song(s, [20, 9, 5]);
      expect(s.host.got.room).toMatchObject({ phase: 'result', songs: i + 1, songTotal: 3 });
      if (i < 2) s.host.send({ type: 'lobby' });
    }
    expect(pickers).toEqual([s.host, b, c].map((p) => p.got.id));
    expect(table(s.host.got.room).map((r) => r.slice(2))).toEqual([[6, 1], [3, 2], [0, 3]]);
    s.host.send({ type: 'lobby' });
    expect(s.host.got.room).toMatchObject({ songs: 0, songTotal: 3, pickerId: s.host.got.id, players: [{ total: 0, picks: 0 }, { total: 0 }, { total: 0 }] });
  });

  it('選ぶ番の人の代わりに、部屋主が選べる。その人の番は終わる', () => {
    const s = setup();
    song(s, [20, 9]);
    s.host.send({ type: 'lobby' });
    expect(s.host.got.room.pickerId).toBe(s.others[0].got.id);
    s.wait(1000);
    s.host.send({ type: 'chart', chart: CHART });
    song(s, [20, 9]);
    expect(s.host.got.room).toMatchObject({ songs: 2, songTotal: 2, players: [{ picks: 1 }, { picks: 1 }] });
  });

  it('選ぶ番の人が抜けると、選んだ譜面は消えて次の人の番になり、曲数も減る', () => {
    const s = setup(3);
    const [b, c] = s.others;
    song(s, [20, 9, 5]);
    s.host.send({ type: 'lobby' });
    pick(s);
    expect(s.host.got.room.chart).not.toBeNull();
    b.close();
    expect(s.host.got.room).toMatchObject({ chart: null, pickerId: c.got.id, songs: 1, songTotal: 2 });
    // 最後の1人も抜けると、合計点は残り、次に始めたときに新しい試合になる
    c.close();
    const d = s.join(s.host.got.room.code, 'D');
    expect(s.host.got.room).toMatchObject({ songs: 1, songTotal: 2, pickerId: d.got.id });
    d.close();
    expect(s.host.got.room).toMatchObject({ songs: 1, songTotal: 1, players: [{ total: 2 }] });
    s.wait(1000);
    s.host.send({ type: 'chart', chart: CHART });
    s.host.send(s.ready());
    s.host.send({ type: 'start' });
    expect(s.host.got.room).toMatchObject({ phase: 'playing', songs: 0, songTotal: 1, players: [{ total: 0 }] });
  });

  it('遊んでいる間に選んだ人が抜けても、その曲は1曲に数える', () => {
    const s = setup(3);
    s.start();
    s.others[0].send({ type: 'retire' });
    s.host.close();
    const [b, c] = s.others;
    expect(b.got.room).toMatchObject({ phase: 'playing', songs: 0, songTotal: 3 });
    c.send({ type: 'retire' });
    expect(b.got.room).toMatchObject({ phase: 'result', songs: 1, songTotal: 3 });
  });

  it('曲数は部屋主が決められ、人数より多ければ2周目に入る', () => {
    const s = setup();
    s.others[0].send({ type: 'song-count', count: 3 });
    expect(s.others[0].got.errors.at(-1)).toContain('部屋主だけ');
    s.host.send({ type: 'song-count', count: 33 });
    expect(s.host.got.errors.at(-1)).toContain('曲数が読めません');
    s.host.send({ type: 'song-count', count: 3 });
    for (let i = 0; i < 2; i++) {
      song(s, [20, 9]);
      s.host.send({ type: 'lobby' });
    }
    expect(s.host.got.room).toMatchObject({ songs: 2, songTotal: 3, pickerId: s.host.got.id });
    s.host.send({ type: 'song-count', count: 2 });
    expect(s.host.got.errors.at(-1)).toContain('終わった曲数より多く');
  });

  it('得点は、始めたときの人数に合わせて決まる', () => {
    for (const [people, want] of [[2, [1, 0]], [3, [2, 1, 0]], [5, [3, 2, 1, 0, 0]], [8, [4, 3, 2, 1, 0, 0, 0, 0]]] as const) {
      const s = setup(people);
      song(s, [40, 24, 16, 12, 9, 6, 4, 3].slice(0, people));
      expect(s.host.got.room.players.map((p) => p.points), `${people}人`).toEqual(want);
    }
  });

  it('16人で対戦できる。8位まで点が入る', () => {
    const s = setup(16);
    expect(() => s.join(s.host.got.room.code, 'Z')).toThrow(/満員/);
    s.host.send({ type: 'size', size: 8 });
    expect(s.host.got.errors.at(-1)).toContain('今いる人数より少なく');
    expect(s.host.got.room.songTotal).toBe(16);
    song(s, [40, 20, ...Array.from({ length: 14 }, () => 4)]);
    // 3位が14人。全員に3位の点が入る
    expect(s.host.got.room.players.map((p) => p.points)).toEqual([8, 7, ...Array(14).fill(6)]);
    expect(s.host.got.room.players.every((p) => p.verified)).toBe(true);
  });

  it('途中で切断しても、始めた人数の得点のまま。次の曲は残った人数で決まる', () => {
    const s = setup(5);
    s.start();
    const startAt = s.host.got.room.startAt!;
    s.others[3].close();
    s.wait(LEAD_MS + 20_000);
    [40, 20, 9, 5].forEach((skip, i) => s.all[i].send(resultOf(play(startAt, skip, s.seed()))));
    s.lobby.tick();
    expect(s.host.got.room.phase).toBe('result');
    expect(s.host.got.room.players.map((p) => p.points)).toEqual([3, 2, 1, 0, 0]);
    s.host.send({ type: 'lobby' });
    s.all.pop();
    song(s, [40, 20, 9, 5]);
    expect(s.host.got.room.players.map((p) => p.points)).toEqual([2, 1, 0, 0]);
  });

  it('順位ごとの得点は部屋主が始める前に決められ、変えると準備を取り消す', () => {
    const s = setup(4);
    s.host.send({ type: 'chart', chart: CHART });
    s.host.send(s.ready());
    expect(s.host.got.room).toMatchObject({ points: null, players: [{ state: 'ready' }, {}, {}, {}] });
    s.others[0].send({ type: 'points', points: [9] });
    expect(s.others[0].got.errors.at(-1)).toContain('部屋主だけ');
    for (const points of [[], [-1], [100], [1.5], Array(17).fill(1), 'x' as unknown as number[]]) {
      s.host.send({ type: 'points', points });
      expect(s.host.got.errors.at(-1)).toContain('得点が読めません');
    }
    s.host.send({ type: 'points', points: [10, 5, 3] });
    expect(s.host.got.room).toMatchObject({ points: [10, 5, 3], players: [{ state: 'waiting' }, {}, {}, {}] });
    // 2位が2人。次は4位で、書いていない順位なので0点
    song(s, [40, 9, 9, 4]);
    expect(table(s.host.got.room).map((r) => r.slice(0, 2))).toEqual([[1, 10], [2, 5], [2, 5], [4, 0]]);
    s.host.send({ type: 'points', points: null });
    expect(s.host.got.errors.at(-1)).toContain('対戦中はできません');
  });

  it('同点なら、BP が違っても同じ順位', () => {
    const { host, others: [b], start, wait, lobby } = setup();
    start();
    wait(LEAD_MS + 1000);
    host.send(progressOf(20, 0));
    b.send(progressOf(20, 9));
    lobby.tick();
    expect(host.got.room.players.map((p) => p.rank)).toEqual([1, 1]);
  });

  it('倍率は部屋主が始める前に決め、変えると準備を取り消す。ON のときだけ、段階の倍率を掛けた点数で順位が決まる', () => {
    const { host, others: [b], ready, wait, lobby } = setup();
    const rates = { ...DEFAULT_RATES, 'ex-hard': 1100, failed: 900, normal: 1000 };
    expect(host.got.room).toMatchObject({ ratesOn: false, rates: DEFAULT_RATES });
    host.send({ type: 'chart', chart: CHART });
    b.send(ready());
    b.send({ type: 'rates', on: true, rates });
    expect(b.got.errors.at(-1)).toContain('部屋主だけ');
    host.send({ type: 'rates', on: true, rates: { ...rates, hard: 2001 } });
    expect(host.got.errors.at(-1)).toContain('倍率が読めません');
    expect(host.got.room.players[1].state).toBe('ready');
    host.send({ type: 'rates', on: true, rates });
    expect(b.got.room).toMatchObject({ ratesOn: true, rates });
    expect(host.got.room.players[1].state).toBe('waiting');
    b.send(ready());
    host.send({ type: 'rates', on: true, rates });
    expect(host.got.room.players[1].state).toBe('ready');
    host.send(ready());
    host.send({ type: 'start' });
    host.send({ type: 'rates', on: false, rates });
    expect(host.got.errors.at(-1)).toContain('対戦中');
    wait(LEAD_MS + 1000);
    host.send(progressOf(20, 0, 'ex-hard'));
    b.send(progressOf(21, 0, 'normal'));
    lobby.tick();
    expect(host.got.room.players).toMatchObject([{ rank: 1, score: 22000 }, { rank: 2, score: 21000 }]);
    host.send(progressOf(20));
    wait(1000);
    lobby.tick();
    expect(host.got.room.players).toMatchObject([{ rank: 2, score: 18000 }, { rank: 1 }]);
  });

  it('FAILED にも倍率を掛ける。段階は、送られた値ではなく打鍵から求め直す', () => {
    const s = setup();
    s.host.send({ type: 'rates', on: true, rates: { ...DEFAULT_RATES, 'ex-hard': 2000 } });
    song(s, [3, 3], 'under', 'ex-hard');
    for (const p of s.host.got.room.players) {
      expect(p).toMatchObject({ verified: true, rank: 1, points: 1 });
      expect(['failed', 'assist-easy', 'easy']).toContain(p.progress!.stage);
      expect(p.score).toBe(p.progress!.exScore * DEFAULT_RATES[p.progress!.stage]);
    }
  });

  it('結果を出してから抜けた人は、次の対戦の準備を待たせない', () => {
    const s = setup(3);
    s.host.send({ type: 'chart', chart: CHART });
    song(s, [20, 9, 5]);
    s.host.close();
    const [b, c] = s.others;
    expect(b.got.room.hostId).toBe(b.got.id);
    b.send({ type: 'lobby' });
    expect(b.got.room.players.map((p) => p.name)).toEqual(['B', 'C']);
    expect(c.got.room.players.map((p) => p.total)).toEqual([1, 0]);
  });
});

describe('BMS での対戦', () => {
  const data = packBms(BMS);
  const chart = describeChart(BMS_SPEC, data);
  const base = bmsToChart(BMS, BMS_SPEC.source as never);

  it('譜面の中身は、ほしいと言った人にだけ届く。音のファイル名は含まれない', () => {
    const { host, others: [b, c] } = setup(3);
    host.send({ type: 'chart', chart, data });
    expect(host.got.room.chart).toMatchObject({ chartHash: chart.chartHash, source: { title: 'ひみつ' } });
    b.send({ type: 'need' });
    expect(b.got.other).toMatchObject([{ type: 'chart-data', chartHash: chart.chartHash }]);
    expect(c.got.other).toEqual([]);
    expect(JSON.stringify(b.got.other)).not.toContain('kick');
    // 次の譜面に変わると、前の中身は渡せない
    const { host: h2, others: [b2], wait } = setup();
    h2.send({ type: 'chart', chart, data });
    wait(1000);
    h2.send({ type: 'chart', chart: CHART });
    b2.send({ type: 'need' });
    expect(b2.got.other).toEqual([]);
  });

  it('申告と中身の違う譜面を断る', () => {
    const { host } = setup();
    host.send({ type: 'chart', chart, data: { ...data, n: data.n.slice(1) } });
    expect(host.got.errors.at(-1)).toContain('同じ譜面を作れません');
  });

  it('持っていない人も、受け取った譜面で遊んだ成績が認められる', () => {
    const { host, others: [b], ready, seed, wait } = setup();
    host.send({ type: 'chart', chart, data });
    host.send(ready('random', base));
    b.send(ready('random', base));
    host.send({ type: 'start' });
    const startAt = host.got.room.startAt!;
    wait(LEAD_MS + 20_000);
    host.send(resultOf(play(startAt, 5, seed(), 'random', base)));
    b.send(resultOf(play(startAt, 9, seed(), 'random', base)));
    expect(host.got.room.players).toMatchObject([{ verified: true, rank: 2, remarks: [] }, { verified: true, rank: 1 }]);
  });
});

describe('相手のレーン', () => {
  it('打鍵は対戦相手にだけ配られ、おかしな値は捨てる', () => {
    const { host, others: [b], start, wait } = setup();
    start();
    wait(LEAD_MS + 1000);
    const progress = { exScore: 0, judged: 0, combo: 0, bp: 0, gaugeType: 'normal', gauge: 22, dead: false, stage: 'failed' } as const;
    host.send({ type: 'progress', progress, events: [1, 0, 1200, 1, 1, 1250] });
    host.send({ type: 'progress', progress, events: [9, 0, 1200] });
    expect(b.got.other).toEqual([{ type: 'inputs', id: host.got.id, events: [1, 0, 1200, 1, 1, 1250] }]);
    expect(host.got.other).toEqual([]);
    expect(cleanEvents([1, 0])).toBeNull();
    expect(cleanEvents([1, 0, Number.NaN])).toBeNull();
  });

  it.each(['normal', 'ex-hard'] as const)('遅れて届いた打鍵から、相手の成績を再現する（%s）', (gaugeType) => {
    const run = play(0, 5, 9, 'random', BASE, gaugeType);
    expect(run.record.digest.gaugeDeadAtMs !== null).toBe(gaugeType === 'ex-hard');
    const { inputs, record } = run;
    const events = Array.from({ length: inputs.count }, (_, i) => [inputs.lane[i], inputs.kind[i], inputs.chartMs[i]]).flat();
    const ghost = new GhostLane(placeChart(BASE, 'random', 9), { gaugeType, gaugeShift: 'freeze' }, 'normal');
    const received: number[] = [];
    for (let ms = 0; ms < BASE.totalDurationMs + 2000; ms += 500) {
      while (events.length > 0 && events[2] <= ms) received.push(...events.splice(0, 3));
      for (let t = ms - 500; t < ms; t += 33) ghost.advance(received, t, t);
    }
    expect(ghost.judge.getSnapshot().exScore).toBe(record.digest.exScore);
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

describe('順位と得点', () => {
  const round = (scores: number[], own: number[] | null = null) => scores.map((s) => placeOf(s, scores)).map((rank) => [rank, pointsFor(rank, scores.length, own)]);
  it('同じ順位の次は、人数分とぶ', () => {
    expect(round([9, 9, 5, 3])).toEqual([[1, 2], [1, 2], [3, 0], [4, 0]]);
    expect(round([9, 9, 9, 3])).toEqual([[1, 2], [1, 2], [1, 2], [4, 0]]);
    expect(round([9, 5, 5, 3])).toEqual([[1, 2], [2, 1], [2, 1], [4, 0]]);
    expect(round([9, 9, 9, 9])).toEqual([[1, 2], [1, 2], [1, 2], [1, 2]]);
    expect(round([9, 8, 7, 7, 7, 1])).toEqual([[1, 3], [2, 2], [3, 1], [3, 1], [3, 1], [6, 0]]);
    expect(round([9, 9, 5, 3], [10, 6, 3, 1])).toEqual([[1, 10], [1, 10], [3, 3], [4, 1]]);
  });
  it('初めの得点は、2〜16人のどれでも、上の約半分にだけ入る', () => {
    expect(Array.from({ length: 15 }, (_, i) => defaultPoints(i + 2)[0])).toEqual([1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8]);
    for (let n = 2; n <= 16; n++) expect(defaultPoints(n).filter((p) => p > 0)).toHaveLength(Math.ceil(n / 2));
    expect(defaultPoints(4)).toEqual([2, 1, 0, 0]);
    expect(pointsFor(null, 4, null)).toBe(0);
  });
});

describe('曲の受け渡し', () => {
  const list: SongList = [[CHART_PATH, 100], ['a/b/c/d/kick.ogg', PART_BYTES]];
  const bytes = new Uint8Array(100 + PART_BYTES).map((_, i) => i % 251);
  const asked = (p: ReturnType<ReturnType<typeof setup>['join']>, type: string) => p.got.song.filter((m) => m.type === type);
  const open = () => {
    const s = setup(3);
    s.host.send({ type: 'chart', chart: describeChart(BMS_SPEC, packBms(BMS)), data: packBms(BMS) });
    const [b, c] = s.others;
    b.send({ type: 'song-need' });
    const { transfer } = asked(s.host, 'song-ask')[0] as { transfer: number };
    const part = (index: number) => framePart(transfer, index, bytes.subarray(index * PART_BYTES, (index + 1) * PART_BYTES));
    return { ...s, b, c, transfer, part };
  };

  it('選んだ人は1回だけ送り、ほしい人だけに届く。後から来た人には預かった分を渡す', () => {
    const { host, b, c, transfer, part } = open();
    expect(asked(c, 'song-ask')).toEqual([]);
    host.send({ type: 'song-offer', transfer, files: list });
    expect(asked(b, 'song-info')).toEqual([{ type: 'song-info', transfer, files: list }]);
    expect(asked(c, 'song-info')).toEqual([]);
    // 受け取ると言っていない人・選んだ人でない人・頼んでいない分は、受け付けない
    c.send({ type: 'song-get', transfer, index: 0 });
    c.put(part(0));
    host.put(part(0));
    expect(asked(host, 'song-want')).toEqual([]);
    b.send({ type: 'song-get', transfer, index: 0 });
    b.send({ type: 'song-get', transfer, index: 1 });
    c.send({ type: 'song-need' });
    c.send({ type: 'song-get', transfer, index: 0 });
    expect(asked(host, 'song-want')).toHaveLength(2);
    host.put(part(0).subarray(0, 50));
    expect(b.got.parts).toEqual([]);
    host.put(part(0));
    host.put(part(1));
    c.send({ type: 'song-get', transfer, index: 1 });
    expect(asked(host, 'song-want')).toHaveLength(2);
    for (const p of [b, c]) expect(p.got.parts).toEqual([part(0), part(1)]);
    expect(host.got.parts).toEqual([]);
  });

  it('断られた理由が届き、やり直すと、もう一度頼む', () => {
    const { host, b, transfer } = open();
    host.send({ type: 'song-refuse', transfer, reason: '読めません' });
    expect(asked(b, 'song-refused')).toMatchObject([{ reason: '読めません' }]);
    b.send({ type: 'song-need' });
    const again = asked(host, 'song-ask').at(-1) as { transfer: number };
    expect(again.transfer).not.toBe(transfer);
    // 前の番号の返事は、使わない
    host.send({ type: 'song-offer', transfer, files: list });
    expect(asked(b, 'song-info')).toEqual([]);
    host.send({ type: 'song-offer', transfer: again.transfer, files: [[CHART_PATH, 1], ['../../x.wav', 1]] });
    expect(asked(b, 'song-refused')).toHaveLength(2);
  });

  it('選んだ人が抜けると止まり、譜面が変わると前の曲は届かない', () => {
    const one = open();
    one.host.send({ type: 'song-offer', transfer: one.transfer, files: list });
    one.others[1].send({ type: 'song-state', state: 'receiving', percent: 41.8 });
    one.wait(1000);
    one.lobby.tick();
    expect(one.b.got.room.players.map((p) => p.song)).toEqual([null, null, { state: 'receiving', percent: 41 }]);
    one.host.send({ type: 'chart', chart: CHART });
    one.wait(1000);
    one.lobby.tick();
    expect(one.b.got.room.players.map((p) => p.song)).toEqual([null, null, null]);
    one.b.send({ type: 'song-get', transfer: one.transfer, index: 0 });
    expect(asked(one.host, 'song-want')).toEqual([]);

    const two = open();
    two.host.send({ type: 'song-offer', transfer: two.transfer, files: list });
    two.host.close();
    expect(asked(two.b, 'song-refused').length + (two.b.got.room.chart === null ? 1 : 0)).toBeGreaterThan(0);
  });

  it('サーバー全体で預かる量に上限があり、手放すと空く', () => {
    const budget = new SongBudget(1000);
    const sent: [string, unknown][] = [];
    const relay = () => new SongRelay(budget, (id, m) => sent.push([id, m]));
    const [a, b] = [relay(), relay()];
    for (const r of [a, b]) {
      r.open('p');
      r.need('q');
    }
    a.offer('p', 1, [[CHART_PATH, 700]]);
    expect(sent.at(-1)).toMatchObject(['q', { type: 'song-info' }]);
    b.offer('p', 1, [[CHART_PATH, 700]]);
    expect(sent.at(-1)).toMatchObject(['q', { type: 'song-refused', reason: '中継サーバーの空きが足りません' }]);
    a.close();
    b.need('q');
    b.offer('p', 2, [[CHART_PATH, 700]]);
    expect(sent.at(-1)).toMatchObject(['q', { type: 'song-info' }]);
  });

  it('一覧は、譜面1つと音だけ。外を指す場所・ほかの種類・大きすぎる曲は断る', () => {
    expect(checkSongList(list).bytes).toBe(100 + PART_BYTES);
    const chart: [string, number] = [CHART_PATH, 1];
    for (const bad of [null, [], [['a.wav', 1]], [chart, chart], [chart, ['../a.wav', 1]], [chart, ['/a.wav', 1]], [chart, ['c:/a.wav', 1]], [chart, ['a\\b.wav', 1]], [chart, ['a.exe', 1]], [chart, ['a.png', 1]], [chart, ['a.wav', 0]], [chart, ['a.wav', -5]]]) {
      expect(() => checkSongList(bad), JSON.stringify(bad)).toThrow('曲の一覧を読めません');
    }
    expect(() => checkSongList([chart, ['a.wav', MAX_SONG_BYTES]])).toThrow('大きすぎて');
  });

  it('分けて送ったものをつなぐと、元に戻る', () => {
    const parts = [100, PART_BYTES * 2 + 7, 1].map((n, i) => ({ path: `f${i}`, bytes: new Uint8Array(n).map((_, k) => (k * 7 + i) % 256) }));
    const total = parts.reduce((n, p) => n + p.bytes.length, 0);
    const whole = new Uint8Array(total);
    for (let i = 0; i < partCount(total); i++) whole.set(cutSong(parts, i), i * PART_BYTES);
    expect(splitSong(parts.map((p) => [p.path, p.bytes.length]), whole)).toEqual(parts);
  });
});

describe('中継サーバーとの通信', () => {
  it('2人がつながり、譜面を決めて、同じ時刻に始まる', async () => {
    const path = '../../../tools/arena/server';
    const { startArenaServer } = (await import(/* @vite-ignore */ path)) as { startArenaServer: (port: number, host: string) => Promise<{ port: number; close: () => void }> };
    const server = await startArenaServer(0, '127.0.0.1');
    let packs = 0;
    const kept: SongPart[][] = [];
    const SONG: SongPart[] = [{ path: CHART_PATH, bytes: new TextEncoder().encode(BMS_TEXT) }, { path: 'a/b/c/d/kick.ogg', bytes: new Uint8Array(3_000_000).map((_, i) => (i * 31) % 256) }];
    const SONG_BYTES = SONG.reduce((n, p) => n + p.bytes.length, 0);
    const [a, b] = [new ArenaClient(({ md5 }) => Promise.resolve(md5 === 'b'.repeat(32) ? BMS : null), { pack: () => (packs++ === 0 ? Promise.reject(new Error('読めません')) : Promise.resolve(SONG)), keep: () => Promise.resolve() }), new ArenaClient(undefined, { pack: () => Promise.reject(new Error()), keep: (_, parts) => Promise.resolve(void kept.push(parts)) })];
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
      a.proposeChart(BMS_SPEC, BMS);
      // 持っている人は手元のものを使い、持っていない人は受け取る
      await until(() => a.getState().chartStatus === 'own' && b.getState().chartStatus === 'received');
      // 1回目は断られる。やり直すと届く
      await until(() => b.getState().song.state === 'failed');
      expect(b.getState().song.reason).toBe('読めません');
      b.requestSong();
      await until(() => b.getState().song.state === 'ready');
      a.ready(true, optionsOf('s-random'));
      b.ready(true, optionsOf('s-random'));
      await until(() => a.getState().room!.players.every((p) => p.state === 'ready'));
      a.send({ type: 'start' });
      await until(() => b.getState().room!.phase === 'playing' && a.getState().room!.phase === 'playing');
      expect(Math.abs(a.msUntilStart() - b.msUntilStart())).toBeLessThan(20);
      expect(a.msUntilStart()).toBeGreaterThan(LEAD_MS - 1000);
      a.input(3, true, 100.04);
      a.progress({ exScore: 2, judged: 1, combo: 1, bp: 0, gaugeType: 'normal', gauge: 22, dead: false, stage: 'failed' });
      await until(() => b.inputs.size > 0);
      expect(b.inputs.get(a.getState().myId)).toEqual([3, 0, 100]);

      // 曲も、その端末にしまわれる
      expect(kept).toHaveLength(1);
      expect(kept[0]).toEqual(SONG);
      expect(b.getState().song).toMatchObject({ state: 'ready', done: SONG_BYTES, total: SONG_BYTES });
      expect(a.getState().song.state).toBe('own');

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
