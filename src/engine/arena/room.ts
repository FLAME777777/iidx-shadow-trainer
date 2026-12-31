import { computeChartHash } from '../chartHash';
import { isGaugeType, isMatchShift, isSelectGauge } from '../gaugeShift';
import { JUDGE_TIMINGS, isJudgeTiming } from '../judge';
import { randomSeed } from '../prng';
import { parseBundle } from '../runArchive';
import { replayRun } from '../replay';
import { determineClearLamp } from '../resultStats';
import type { ChartData, PlacementOption } from '../types';
import { DEFAULT_RATES, cleanRates, isStage, stageOf, weigh } from '../versus/clearRates';
import { verifyRun } from '../versus/verifyRun';
import { cleanName } from '../versus/profile';
import { chartOfSource, cleanArenaSource, placeChart, placedHash } from './chart';
import { cleanEvents } from './ghost';
import { MAX_POINT, placeOf, pointsFor } from './points';
import { ARENA_PLACEMENTS, HASH_PREFIX, DEFAULT_ROOM, LEAD_MS, MAX_HASHES, MAX_ROOM, MAX_SHARED, MAX_SONG_COUNT, MIN_ROOM, PROGRESS_MS, RESULT_WAIT_MS } from './protocol';
import type { ArenaChart, ArenaPlayer, ClientMessage, PlayerOptions, Progress, RoomChart, RoomView, ServerMessage, SongState } from './protocol';
import { SongBudget, SongRelay } from './songRelay';

interface Seat extends ArenaPlayer {
  hashes: Set<string> | null;
  /** 部屋を出た人。順位表には、次の対戦へ進むまで残す */
  left: boolean;
  send: (message: ServerMessage | Uint8Array) => void;
}

export interface RoomOptions {
  now?: () => number;
  newSeed?: () => number;
  /** 曲に使ってよいメモリ。サーバーの全部の部屋で分け合う */
  budget?: SongBudget;
}

const SONG_STATES: readonly SongState[] = ['own', 'asking', 'receiving', 'ready', 'failed', 'skipped'];

const isPlacement = (v: unknown): v is PlacementOption => ARENA_PLACEMENTS.some((p) => p === v);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** 参加者の選んだものを確かめて作り直す */
function cleanOptions(raw: unknown): PlayerOptions {
  if (!isObject(raw) || !isPlacement(raw.placement)) throw new Error('この配置は、アリーナでは選べません');
  if (!isSelectGauge(raw.gaugeType) || !isMatchShift(raw.gaugeShift)) throw new Error('ゲージの指定が読めません');
  return { placement: raw.placement, gaugeType: raw.gaugeType, gaugeShift: raw.gaugeShift };
}
const amount = (v: unknown, max: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, v)) : 0);
/** 開始と終了を記録する端末の時計のずれを、どこまで許すか */
const CLOCK_SLACK_MS = 5 * 60_000;
const CHART_GAP_MS = 500;

/** 届いた譜面の指定を、範囲を確かめて作り直す。作った譜面のハッシュが申告と違えば断る */
export function checkChart(raw: unknown, data: unknown): { chart: ArenaChart; base: ChartData } {
  if (!isObject(raw)) throw new Error('譜面の指定が読めません');
  const source = cleanArenaSource(raw.source);
  if (!isJudgeTiming(raw.judgeTiming)) throw new Error('譜面の指定が読めません');
  const base = chartOfSource(source, data);
  const chartHash = computeChartHash(placeChart(base, 'regular', 1));
  if (chartHash !== raw.chartHash) throw new Error('同じ譜面を作れませんでした。アプリの版を確かめてください');
  return { chart: { source, judgeTiming: raw.judgeTiming, chartHash }, base };
}

/**
 * 1つの部屋の進行。通信の方法も時計も知らないので、どのサーバーにも載せられ、テストもそのまま書ける。
 * 判定は各自の端末だけで行い、ここでは開始時刻を決め、途中経過を配り、最後に打鍵から採点し直す。
 */
export class ArenaRoom {
  readonly code: string;
  private readonly now: () => number;
  private seats = new Map<string, Seat>();
  private hostId = '';
  private phase: RoomView['phase'] = 'lobby';
  private readonly newSeed: () => number;
  private chart: RoomChart | null = null;
  private base: ChartData | null = null;
  /** BMS の譜面の中身。ほしいと言われたときだけ渡し、次の譜面に変わると消える */
  private data: unknown = null;
  private size = DEFAULT_ROOM;
  private points: number[] | null = null;
  private picking: { id: string; title: string; percent: number } | null = null;
  private readonly relaySong: SongRelay;
  private ratesOn = false;
  private rates = DEFAULT_RATES;
  private songs = 0;
  private songCount: number | null = null;
  /** 今の譜面が、誰の番の曲か */
  private chartFor = '';
  private hashes = new Map<PlacementOption, string>();
  private chartAt = 0;
  private durationMs = 0;
  private maxEx = 0;
  private startAt: number | null = null;
  private library: RoomView['library'] = { players: 0, count: 0, shared: [] };
  private dirty = false;
  private lastSent = 0;

  constructor(code: string, options: RoomOptions = {}) {
    this.code = code;
    this.now = options.now ?? Date.now;
    this.newSeed = options.newSeed ?? randomSeed;
    this.relaySong = new SongRelay(options.budget ?? new SongBudget(), (id, m) => this.seats.get(id)?.send(m));
  }

  private get present(): Seat[] {
    return [...this.seats.values()].filter((s) => !s.left);
  }

  /** 部屋にいる人数 */
  get people(): number {
    return this.present.length;
  }

  /** 選んだ回数のいちばん少ない人のうち、先に入った人 */
  private get pickerId(): string {
    const { present } = this;
    const fewest = Math.min(...present.map((s) => s.picks));
    return present.find((s) => s.picks === fewest)?.id ?? '';
  }

  private get songTotal(): number {
    return this.songCount ?? this.totalByPeople;
  }

  /** 終わった曲と、まだ選んでいない人の数。遊んでいる曲は、選んだ人が抜けても1曲に数える */
  private get totalByPeople(): number {
    const playing = this.phase === 'playing';
    return this.songs + (playing ? 1 : 0) + this.present.filter((s) => s.picks === 0 && !(playing && s.id === this.chartFor)).length;
  }

  join(id: string, name: string, send: Seat['send']): void {
    if (this.phase !== 'lobby') throw new Error('対戦中の部屋です。終わってから入ってください');
    if (this.seats.size >= this.size) throw new Error('満員です');
    this.seats.set(id, { id, name: cleanName(name) || '名前なし', state: 'waiting', options: null, chartHash: null, rank: null, score: null, points: null, picks: 0, total: 0, place: null, progress: null, verified: null, remarks: [], lamp: null, song: null, hashes: null, left: false, send });
    if (!this.seats.has(this.hostId)) this.hostId = id;
    send({ type: 'welcome', id });
    this.updateLibrary();
    this.publish();
  }

  leave(id: string): void {
    const seat = this.seats.get(id);
    if (!seat) return;
    if (this.phase === 'lobby') {
      this.seats.delete(id);
      // 選んだ人が抜けたら、次の人が選び直す
      if (this.chart && this.chartFor === id) this.clearChart();
    }
    // 対戦中に抜けた人は、順位表に残す
    else if (seat.state !== 'finished') seat.state = 'gone';
    seat.left = true;
    this.relaySong.left(id);
    if (this.picking?.id === id) this.picking = null;
    seat.send = () => {};
    seat.hashes = null;
    if (this.hostId === id || !this.seats.has(this.hostId)) {
      this.hostId = [...this.seats.values()].find((s) => s.id !== id && !s.left)?.id ?? '';
    }
    this.updateLibrary();
    this.settle();
    this.publish();
  }

  /** 曲の小分け。選んだ人からだけ受け取る */
  receivePart(id: string, bytes: Uint8Array): void {
    this.relaySong.put(id, bytes);
  }

  /** 部屋がなくなるときに、預かった曲を手放す */
  close(): void {
    this.relaySong.close();
  }

  receive(id: string, message: ClientMessage): void {
    const seat = this.seats.get(id);
    if (!seat || !isObject(message)) return;
    try {
      this.handle(seat, message);
    } catch (e) {
      seat.send({ type: 'error', message: e instanceof Error ? e.message : '処理できませんでした' });
    }
  }

  /** 決まった間隔で呼ぶ。途中経過を配り、届かない成績を待つのをやめる */
  tick(): void {
    if (this.phase === 'playing' && this.now() > this.startAt! + this.durationMs + RESULT_WAIT_MS) {
      for (const s of this.seats.values()) if (s.state === 'playing') s.state = 'gone';
      this.settle();
      this.publish();
    }
    if (this.dirty && this.now() - this.lastSent >= PROGRESS_MS) this.publish();
  }

  private handle(seat: Seat, message: ClientMessage): void {
    switch (message.type) {
      case 'ping':
        return seat.send({ type: 'pong', at: amount(message.at, Number.MAX_SAFE_INTEGER), now: this.now() });
      case 'chart': {
        this.requireLobby();
        // 部屋主は、選べない人の代わりに選べる
        if (seat.id !== this.pickerId && seat.id !== this.hostId) throw new Error('曲を選ぶ番ではありません');
        // 譜面作りは重いので、続けて頼まれても間を空ける
        if (this.now() - this.chartAt < CHART_GAP_MS) throw new Error('少し待ってから、もう一度選んでください');
        this.chartAt = this.now();
        const checked = checkChart(message.chart, message.data);
        this.base = checked.base;
        this.data = checked.chart.source.kind === 'bms' ? message.data : null;
        this.durationMs = checked.base.totalDurationMs;
        this.maxEx = checked.base.notes.length * 4;
        this.chart = { ...checked.chart, placementSeed: 0 };
        this.chartFor = this.pickerId;
        this.picking = null;
        for (const s of this.seats.values()) s.song = null;
        if (checked.chart.source.kind === 'bms') this.relaySong.open(seat.id);
        else this.relaySong.close();
        this.shuffle();
        return this.publish();
      }
      case 'need':
        if (this.data !== null && this.chart) seat.send({ type: 'chart-data', chartHash: this.chart.chartHash, data: this.data });
        return;
      case 'ready':
        this.requireLobby();
        if (message.chartHash === null) seat.state = 'waiting';
        else {
          const options = cleanOptions(message.options);
          if (message.chartHash !== this.hashFor(options.placement)) throw new Error('同じ譜面を作れませんでした。アプリの版を確かめてください');
          Object.assign(seat, { state: 'ready', options, chartHash: message.chartHash });
        }
        return this.publish();
      case 'library': {
        if (!Array.isArray(message.hashes) || message.hashes.length > MAX_HASHES) throw new Error('所持譜面を読めません');
        const valid = new RegExp(`^[0-9a-f]{${HASH_PREFIX}}$`);
        seat.hashes = new Set(message.hashes.filter((h) => typeof h === 'string' && valid.test(h)));
        this.updateLibrary();
        return this.publish();
      }
      case 'rates': {
        this.requireHost(seat);
        this.requireLobby();
        const next = cleanRates(message.rates);
        const on = message.on === true;
        if (on === this.ratesOn && JSON.stringify(next) === JSON.stringify(this.rates)) return;
        this.rates = next;
        this.ratesOn = on;
        // 決まりが変わったので、ゲージを選び直せるようにする
        this.unready();
        return this.publish();
      }
      case 'size': {
        this.requireHost(seat);
        this.requireLobby();
        const { size } = message;
        if (!Number.isInteger(size) || size < MIN_ROOM || size > MAX_ROOM) throw new Error('部屋の人数が読めません');
        if (size < this.people) throw new Error('今いる人数より少なくはできません');
        this.size = size;
        return this.publish();
      }
      case 'points': {
        this.requireHost(seat);
        this.requireLobby();
        const { points } = message;
        const fine = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_POINT;
        if (points !== null && !(Array.isArray(points) && points.length > 0 && points.length <= MAX_ROOM && points.every(fine))) throw new Error('得点が読めません');
        if (JSON.stringify(points) === JSON.stringify(this.points)) return;
        this.points = points;
        this.unready();
        return this.publish();
      }
      case 'song-need':
        if (this.phase === 'lobby') this.relaySong.need(seat.id);
        return;
      case 'song-offer':
        return this.relaySong.offer(seat.id, message.transfer, message.files);
      case 'song-refuse':
        return this.relaySong.refuseFrom(seat.id, message.transfer, message.reason);
      case 'song-get':
        return this.relaySong.get(seat.id, message.transfer, message.index);
      case 'song-state': {
        const state = SONG_STATES.find((s) => s === message.state);
        if (!state || !this.chart) return;
        seat.song = { state, percent: Math.floor(amount(message.percent, 100)) };
        this.dirty = true;
        return;
      }
      case 'picking': {
        const { title } = message;
        if (this.phase !== 'lobby' || (seat.id !== this.pickerId && seat.id !== this.hostId)) return;
        const mine = this.picking === null || this.picking.id === seat.id;
        if (typeof title === 'string') this.picking = { id: seat.id, title: title.slice(0, 100), percent: Math.floor(amount(message.percent, 100)) };
        else if (mine) this.picking = null;
        this.dirty = true;
        return;
      }
      case 'song-count': {
        this.requireHost(seat);
        this.requireLobby();
        const { count } = message;
        if (count !== null && !(Number.isInteger(count) && count >= 1 && count <= MAX_SONG_COUNT)) throw new Error('曲数が読めません');
        if ((count ?? this.totalByPeople) <= this.songs) throw new Error('もう終わった曲数より多くしてください');
        this.songCount = count;
        return this.publish();
      }
      case 'restart':
        this.requireHost(seat);
        this.requireLobby();
        this.restart();
        this.clearChart();
        return this.publish();
      case 'start': {
        this.requireHost(seat);
        this.requireLobby();
        if (!this.chart) throw new Error('先に譜面を決めてください');
        if ([...this.seats.values()].some((s) => s.state !== 'ready')) throw new Error('まだ準備のできていない人がいます');
        // まだ選んでいない人が抜けて、残りがみな選び終えていた
        if (this.songs >= this.songTotal) this.restart();
        this.phase = 'playing';
        this.startAt = this.now() + LEAD_MS;
        for (const s of this.seats.values()) Object.assign(s, { state: 'playing', progress: null, rank: null, points: null, verified: null, remarks: [], lamp: null });
        return this.publish();
      }
      case 'progress':
        if (this.phase !== 'playing' || seat.state !== 'playing' || !isObject(message.progress)) return;
        seat.progress = this.cleanProgress(seat, message.progress);
        this.dirty = true;
        this.relay(seat, message.events);
        return;
      case 'result':
        if (this.phase !== 'playing' || seat.state !== 'playing') return;
        this.finish(seat, message.run);
        this.settle();
        return this.publish();
      case 'retire':
        if (this.phase !== 'playing' || seat.state !== 'playing') return;
        seat.state = 'retired';
        this.settle();
        return this.publish();
      case 'lobby':
        this.requireHost(seat);
        if (this.phase !== 'result') return;
        this.phase = 'lobby';
        this.startAt = null;
        for (const s of [...this.seats.values()]) {
          if (s.left) this.seats.delete(s.id);
        }
        // 全曲終わったか、残る人がみな選び終えていれば、次の試合になる
        if (this.songs >= this.songTotal) this.restart();
        this.clearChart();
        return this.publish();
    }
  }

  /** 合計点と選んだ回数を0に戻し、次の試合を始める */
  private restart(): void {
    this.songs = 0;
    for (const s of this.seats.values()) Object.assign(s, { total: 0, picks: 0 });
  }

  /** 次の人が選ぶまで、譜面のない状態にする */
  private clearChart(): void {
    this.relaySong.close();
    for (const s of this.seats.values()) s.song = null;
    this.chart = null;
    this.base = null;
    this.data = null;
    this.shuffle();
  }

  /** 配置の Seed を引き直す。前の対戦で覚えた並びは使えない */
  private shuffle(): void {
    if (this.chart) this.chart = { ...this.chart, placementSeed: this.newSeed() };
    this.hashes.clear();
    this.unready();
  }

  private unready(): void {
    for (const s of this.seats.values()) Object.assign(s, { state: 'waiting', options: null, chartHash: null });
  }

  private hashFor(placement: PlacementOption): string | null {
    if (!this.base || !this.chart) return null;
    const known = this.hashes.get(placement) ?? placedHash(this.base, placement, this.chart.placementSeed);
    this.hashes.set(placement, known);
    return known;
  }

  /** 相手のレーンを見せるための打鍵。順位には使わないので、形だけ確かめて配る */
  private relay(from: Seat, raw: unknown): void {
    const events = cleanEvents(raw);
    if (!events) return;
    for (const s of this.seats.values()) if (s !== from) s.send({ type: 'inputs', id: from.id, events });
  }

  private requireHost(seat: Seat): void {
    if (seat.id !== this.hostId) throw new Error('部屋主だけができる操作です');
  }

  private requireLobby(): void {
    if (this.phase !== 'lobby') throw new Error('対戦中はできません');
  }

  private cleanProgress(seat: Seat, raw: Record<string, unknown> | Progress): Progress {
    const p = raw as Record<string, unknown>;
    const whole = (v: unknown, max: number) => Math.floor(amount(v, max));
    return { exScore: whole(p.exScore, this.maxEx), judged: whole(p.judged, this.maxEx), combo: whole(p.combo, this.maxEx), bp: whole(p.bp, 1e6), gaugeType: isGaugeType(p.gaugeType) ? p.gaugeType : seat.options!.gaugeType, gauge: amount(p.gauge, 100), dead: p.dead === true, stage: isStage(p.stage) ? p.stage : 'failed' };
  }

  /** 送られてきた点数は使わず、打鍵から採点し直した結果を成績にする */
  private finish(seat: Seat, run: unknown): void {
    seat.state = 'finished';
    try {
      const bundle = parseBundle(run);
      const { record } = bundle;
      const check = verifyRun(bundle);
      const problems = [...check.problems];
      const chart = this.chart!;
      if (record.chartHash !== seat.chartHash) problems.push('この対戦の譜面ではありません');
      if (record.initialRate !== 1) problems.push('速度を変えています');
      if (record.initialGaugeType !== seat.options?.gaugeType) problems.push('ゲージが、準備完了のときと違います');
      if (record.gaugeShift !== seat.options?.gaugeShift) problems.push('ゲージがなくなったときの扱いが、準備完了のときと違います');
      if (record.gaugeShift === 'under' && record.gaugeFloor !== 'assist-easy') problems.push('ゲージの移り方が違います');
      if (JSON.stringify(record.judgeTiming?.windows) !== JSON.stringify(JUDGE_TIMINGS[chart.judgeTiming])) problems.push('判定幅が違います');
      if (record.controls.some((c) => c.type === 'pause')) problems.push('途中で止めています');
      if (Math.abs(Date.parse(record.startedAt) - this.startAt!) > CLOCK_SLACK_MS) problems.push('この対戦の時間のプレイではありません');
      const d = record.digest;
      const end = replayRun(bundle).getSnapshot();
      seat.progress = { exScore: d.exScore, judged: d.judgedCount, combo: d.maxCombo, bp: d.counts.BAD + d.counts.POOR, gaugeType: end.gaugeType, gauge: d.gauge, dead: d.gaugeDeadAtMs !== null, stage: stageOf(end, record.outcome === 'full') };
      seat.lamp = determineClearLamp(end, record.outcome === 'full');
      seat.verified = problems.length === 0;
      seat.remarks = [...problems, ...check.notes];
    } catch (e) {
      seat.verified = false;
      seat.remarks = [e instanceof Error ? e.message : '成績を読めません'];
    }
  }

  private settle(): void {
    const seats = [...this.seats.values()];
    if (this.phase !== 'playing' || seats.some((s) => s.state === 'playing')) return;
    this.phase = 'result';
    this.rank();
    this.songs++;
    const picker = this.seats.get(this.chartFor);
    if (picker) picker.picks++;
    for (const s of seats) {
      s.points = pointsFor(s.rank, seats.length, this.points);
      s.total += s.points;
    }
  }

  /** 途中は届いた点数の順。結果では、確かめられた成績だけに順位を付ける。同点なら BP などは見ず、同じ順位にする（MATCH-003） */
  private rank(): void {
    const seats = [...this.seats.values()];
    const totals = seats.map((s) => s.total);
    for (const s of seats) Object.assign(s, { rank: null, score: s.progress && weigh(s.progress.exScore, s.progress.stage, this.ratesOn ? this.rates : null), place: this.songs > 0 ? placeOf(s.total, totals) : null });
    if (this.phase === 'lobby') return;
    const counted = seats.filter((s) => (s.state === 'playing' ? s.progress !== null : s.state === 'finished' && s.verified === true));
    const scores = counted.map((s) => s.score!);
    for (const s of counted) s.rank = placeOf(s.score!, scores);
  }

  private updateLibrary(): void {
    const sets = [...this.seats.values()].flatMap((s) => (s.hashes ? [s.hashes] : [])).sort((a, b) => a.size - b.size);
    const shared = sets.length < 2 ? [] : [...sets[0]].filter((h) => sets.every((o) => o.has(h)));
    this.library = { players: sets.length, count: shared.length, shared: shared.slice(0, MAX_SHARED) };
  }

  view(): RoomView {
    this.rank();
    return {
      code: this.code,
      phase: this.phase,
      hostId: this.hostId,
      chart: this.chart,
      startAt: this.startAt,
      players: [...this.seats.values()].map(({ hashes: _hashes, left: _left, send: _send, ...player }) => player),
      size: this.size,
      points: this.points,
      picking: this.picking && { name: this.seats.get(this.picking.id)?.name ?? '', title: this.picking.title, percent: this.picking.percent },
      ratesOn: this.ratesOn,
      rates: this.rates,
      songs: this.songs,
      songTotal: this.songTotal,
      songCount: this.songCount,
      pickerId: this.phase === 'lobby' ? this.pickerId : this.chartFor,
      // 対戦中は毎秒2回配るので、使わない一覧は省く
      library: this.phase === 'lobby' ? this.library : { ...this.library, shared: [] },
    };
  }

  private publish(): void {
    this.dirty = false;
    this.lastSent = this.now();
    const room = this.view();
    for (const s of this.seats.values()) s.send({ type: 'room', room });
  }
}
