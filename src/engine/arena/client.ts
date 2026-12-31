import { bmsToChart, packBms } from '../bms/bmsChart';
import type { BmsChartData } from '../bms/bmsChart';
import { serializeBundle } from '../runArchive';
import type { RunBundle } from '../runTypes';
import type { ChartData, ChartSource } from '../types';
import { chartOfSource, cleanArenaSource, placedHash } from './chart';
import { ServerClock } from './clock';
import { EVENT_SIZE, MAX_EVENTS } from './ghost';
import { versionsText } from './protocol';
import type { ArenaChart, ClientMessage, PlayerOptions, Progress, RoomChart, RoomView, ServerMessage, SongState } from './protocol';
import { PARTS_PER_SEC, checkSongList, cutSong, framePart, partCount, partSize, readPart, splitSong } from './songParts';
import type { SongList, SongPart } from './songParts';

export interface ArenaState {
  status: 'offline' | 'connecting' | 'online';
  myId: string;
  room: RoomView | null;
  error: string | null;
  rttMs: number | null;
  clockErrorMs: number | null;
  /** 部屋の譜面を、手元で流せる状態か。received は相手から届いた譜面 */
  chartStatus: 'none' | 'loading' | 'own' | 'received' | 'failed';
  song: SongProgress;
}

/** 今の譜面の曲を、手元に用意する進み具合 */
export interface SongProgress {
  state: SongState | 'none';
  done: number;
  total: number;
  /** 失敗した理由 */
  reason: string | null;
}
const NO_SONG: SongProgress = { state: 'none', done: 0, total: 0, reason: null };

export const OFFLINE: ArenaState = { status: 'offline', myId: '', room: null, error: null, rttMs: null, clockErrorMs: null, chartStatus: 'none', song: NO_SONG };

/** 手元の時計。performance.now() と同じ進み方で、日付の時計が直されても飛ばない */
const localNow = (): number => performance.timeOrigin + performance.now();
const PINGS = 8;
const PING_GAP_MS = 120;
const PING_EVERY_MS = 5000;
/** 一度に頼んでおく小分けの数 */
const PARTS_AHEAD = 4;
/** 小分けを頼む間隔の下限。サーバーが受け付ける数（PARTS_PER_SEC）を超えないように */
const PART_GAP_MS = 1000 / (PARTS_PER_SEC * 0.75);
/** 次の1つが届かないまま、失敗とみなすまで。初めは、選んだ人が曲をまとめるのを待つ */
const PART_WAIT_MS = 20_000;
const PACK_WAIT_MS = 60_000;
const SONG_REPORT_MS = 500;

/** 手元の BMS を md5 で探す。なければ null */
export type OwnChartLookup = (source: Pick<ChartSource, 'md5' | 'sha256'>) => Promise<BmsChartData | null>;

/** 曲の出し入れ。pack は渡す側、keep は受け取った側 */
export interface SongPorts {
  pack: (source: ChartSource) => Promise<SongPart[]>;
  keep: (source: ChartSource, parts: SongPart[]) => Promise<void>;
}
const NO_PORTS: SongPorts = { pack: () => Promise.reject(new Error('この端末からは、曲を渡せません')), keep: () => Promise.resolve() };

/** 出どころから譜面を作り、相手と照合するためのハッシュを付ける */
export function describeChart(spec: Omit<ArenaChart, 'chartHash'>, data?: unknown): ArenaChart {
  const source = cleanArenaSource(spec.source);
  return { ...spec, source, chartHash: placedHash(chartOfSource(source, data), 'regular', 1) };
}

/** 入力された住所を WebSocket の住所にする。暗号化されたページからは、暗号化された接続しか使えない */
export function roomUrl(server: string, code: string, name: string): string {
  const text = server.trim();
  const url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `ws://${text}`);
  if (url.protocol === 'http:') url.protocol = 'ws:';
  if (url.protocol === 'https:') url.protocol = 'wss:';
  if (url.protocol !== 'ws:' && url.protocol !== 'wss:') throw new Error('サーバーの住所が正しくありません');
  url.search = new URLSearchParams({ room: code.trim().toUpperCase(), name, versions: versionsText }).toString();
  return url.href;
}

/** 部屋との通信。画面は subscribe / getState で読む */
export class ArenaClient {
  private state: ArenaState = OFFLINE;
  private listeners = new Set<() => void>();
  private socket: WebSocket | null = null;
  private clock = new ServerClock();
  private timers: ReturnType<typeof setInterval>[] = [];
  private lastProgress = '';
  private readonly findOwn: OwnChartLookup;
  private readonly ports: SongPorts;
  /** 渡すためにまとめた曲 */
  private packed: { transfer: number; parts: SongPart[] } | null = null;
  private incoming: { transfer: number; list: SongList; whole: Uint8Array<ArrayBuffer>; got: boolean[]; next: number; left: number; askAt: number } | null = null;
  private songTimer: ReturnType<typeof setTimeout> | undefined;
  private songReportedAt = 0;
  /** 部屋の譜面（配置をかける前）。届いた BMS はここに置く。遊べば、配置をかけた譜面がリプレイ用に自分の記録へ残る */
  private base: { chartHash: string; chart: ChartData } | null = null;
  private wantedHash = '';
  private outbox: number[] = [];
  /** 相手ごとの、今の対戦で届いた打鍵 */
  readonly inputs = new Map<string, number[]>();

  constructor(findOwn: OwnChartLookup = () => Promise.resolve(null), ports: SongPorts = NO_PORTS) {
    this.findOwn = findOwn;
    this.ports = ports;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getState = (): ArenaState => this.state;

  private set(patch: Partial<ArenaState>): void {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  /** code が空なら、新しい部屋を作る */
  connect(server: string, code: string, name: string): void {
    this.disconnect();
    let socket: WebSocket;
    try {
      socket = new WebSocket(roomUrl(server, code, name));
    } catch {
      this.set({ error: 'サーバーの住所が正しくないか、このページからは接続できません（https のページからは wss のサーバーだけ）' });
      return;
    }
    this.socket = socket;
    socket.binaryType = 'arraybuffer';
    this.clock = new ServerClock();
    this.set({ ...OFFLINE, status: 'connecting' });
    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.set({ status: 'online' });
      for (let i = 0; i < PINGS; i++) setTimeout(() => this.ping(), i * PING_GAP_MS);
      this.timers.push(setInterval(() => this.ping(), PING_EVERY_MS));
    };
    socket.onmessage = (e) => {
      if (this.socket !== socket) return;
      if (e.data instanceof ArrayBuffer) this.takePart(new Uint8Array(e.data));
      else this.receive(JSON.parse(String(e.data)) as ServerMessage);
    };
    socket.onclose = (e) => {
      if (this.socket !== socket) return;
      const wasOnline = this.state.status === 'online';
      this.stop();
      this.set({ ...OFFLINE, error: e.reason || (wasOnline ? '接続が切れました' : 'サーバーにつながりません') });
    };
  }

  disconnect(): void {
    const { socket } = this;
    this.stop();
    socket?.close();
    this.set(OFFLINE);
  }

  private stop(): void {
    this.timers.forEach(clearInterval);
    this.timers = [];
    this.socket = null;
    this.base = null;
    this.wantedHash = '';
    this.outbox = [];
    this.packed = null;
    this.dropSong();
    this.inputs.clear();
  }

  send(message: ClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private ping(): void {
    this.send({ type: 'ping', at: localNow() });
  }

  private receive(message: ServerMessage): void {
    if (message.type === 'pong') {
      this.clock.add(message.at, message.now, localNow());
      this.set({ rttMs: this.clock.rttMs, clockErrorMs: this.clock.errorMs });
    } else if (message.type === 'welcome') this.set({ myId: message.id });
    else if (message.type === 'error') this.set({ error: message.message });
    else if (message.type === 'inputs') this.inputs.set(message.id, [...(this.inputs.get(message.id) ?? []), ...message.events]);
    else if (message.type === 'chart-data') this.takeChart(message.chartHash, message.data);
    else if (message.type === 'song-ask') void this.packSong(message.transfer);
    else if (message.type === 'song-want') this.sendPart(message.transfer, message.index);
    else if (message.type === 'song-info') this.beginSong(message.transfer, message.files);
    else if (message.type === 'song-refused') this.failSong(message.reason);
    else {
      if (message.room.startAt !== this.state.room?.startAt) {
        this.inputs.clear();
        this.outbox = [];
      }
      this.set({ room: message.room, error: null });
      if (message.room.chart) void this.prepareChart(message.room.chart);
      else if (this.wantedHash !== '') {
        // 次の人が選ぶまで、前の曲を手放す
        this.wantedHash = '';
        this.base = null;
        this.packed = null;
        this.dropSong();
        this.set({ chartStatus: 'none', song: NO_SONG });
      }
    }
  }

  /** 部屋の譜面を手元に用意する。BMS は手元を先に探し、なければ部屋にもらう */
  private async prepareChart({ chartHash, source }: RoomChart): Promise<void> {
    if (this.wantedHash === chartHash) return;
    this.wantedHash = chartHash;
    this.base = null;
    this.packed = null;
    this.dropSong();
    this.set({ chartStatus: 'loading', song: NO_SONG });
    let chart: ChartData | null = null;
    try {
      if (source.kind === 'generated') chart = chartOfSource(source);
      else {
        const own = await this.findOwn(source);
        chart = own && bmsToChart(own, source);
      }
    } catch {
      // 手元のものを読めなければ、もらいに行く
    }
    if (this.wantedHash !== chartHash) return;
    if (chart && placedHash(chart, 'regular', 1) === chartHash) {
      this.base = { chartHash, chart };
      this.set({ chartStatus: 'own' });
      if (source.kind === 'bms') this.setSong({ ...NO_SONG, state: 'own' });
    } else if (source.kind === 'bms') {
      this.send({ type: 'need' });
      this.requestSong();
    }
    else this.set({ chartStatus: 'failed' });
  }

  private takeChart(chartHash: string, data: unknown): void {
    const source = this.state.room?.chart?.source;
    if (this.wantedHash !== chartHash || source?.kind !== 'bms' || this.base) return;
    try {
      const chart = chartOfSource(source, data);
      if (placedHash(chart, 'regular', 1) !== chartHash) throw new Error('ハッシュが違います');
      this.base = { chartHash, chart };
      this.set({ chartStatus: 'received' });
    } catch {
      this.set({ chartStatus: 'failed' });
    }
  }

  private setSong(song: SongProgress): void {
    const { state } = this.state.song;
    this.set({ song });
    const now = Date.now();
    if (song.state === 'none' || (song.state === state && now - this.songReportedAt < SONG_REPORT_MS)) return;
    this.songReportedAt = now;
    this.send({ type: 'song-state', state: song.state, percent: song.total > 0 ? (song.done / song.total) * 100 : 0 });
  }

  private waitSong(ms: number, reason: string): void {
    clearTimeout(this.songTimer);
    this.songTimer = setTimeout(() => this.failSong(reason), ms);
  }

  private dropSong(): void {
    clearTimeout(this.songTimer);
    this.incoming = null;
  }

  private failSong(reason: string): void {
    const { song } = this.state;
    if (song.state !== 'asking' && song.state !== 'receiving') return;
    clearTimeout(this.songTimer);
    this.setSong({ ...song, state: 'failed', reason });
  }

  /** 曲を受け取り始める。失敗した後なら、届いていない分だけをもらう */
  requestSong(): void {
    const { state, done, total } = this.state.song;
    if (state === 'asking' || state === 'receiving' || state === 'own' || state === 'ready') return;
    this.setSong({ state: 'asking', done, total, reason: null });
    this.waitSong(PACK_WAIT_MS, '選んだ人から返事がありません');
    this.send({ type: 'song-need' });
  }

  /** 曲を待たず、手拍子と皿の音で遊ぶ */
  skipSong(): void {
    this.dropSong();
    this.setSong({ ...NO_SONG, state: 'skipped' });
  }

  /** 手元の曲が増えたので、探し直す */
  lookAgain(): void {
    const chart = this.state.room?.chart;
    if (!chart || this.state.room?.phase !== 'lobby' || this.state.chartStatus === 'own') return;
    void this.findOwn(chart.source as ChartSource).then((own) => {
      if (!own || this.wantedHash !== chart.chartHash) return;
      this.wantedHash = '';
      void this.prepareChart(chart);
    }, () => {});
  }

  private beginSong(transfer: number, files: unknown): void {
    if (this.state.song.state !== 'asking') return;
    try {
      const { list, bytes } = checkSongList(files);
      if (this.incoming?.transfer !== transfer) {
        this.incoming = { transfer, list, whole: new Uint8Array(bytes), got: Array.from({ length: partCount(bytes) }, () => false), next: 0, left: partCount(bytes), askAt: 0 };
      }
      const { whole, got } = this.incoming;
      const done = got.reduce((n, g, i) => n + (g ? partSize(whole.length, i) : 0), 0);
      this.incoming.next = 0;
      this.setSong({ state: 'receiving', done, total: whole.length, reason: null });
      this.waitSong(PART_WAIT_MS, '曲が届かなくなりました');
      for (let i = 0; i < PARTS_AHEAD; i++) this.askPart();
    } catch (e) {
      this.failSong(e instanceof Error ? e.message : '曲を受け取れません');
    }
  }

  private askPart(): void {
    const { incoming } = this;
    if (!incoming || this.state.song.state !== 'receiving') return;
    const now = performance.now();
    if (incoming.askAt > now) {
      setTimeout(() => this.askPart(), incoming.askAt - now);
      return;
    }
    incoming.askAt = now + PART_GAP_MS;
    while (incoming.got[incoming.next]) incoming.next++;
    if (incoming.next < incoming.got.length) this.send({ type: 'song-get', transfer: incoming.transfer, index: incoming.next++ });
  }

  private takePart(raw: Uint8Array): void {
    const part = readPart(raw);
    const { incoming } = this;
    if (!part || !incoming || this.state.song.state !== 'receiving' || part.transfer !== incoming.transfer) return;
    const { index, bytes } = part;
    if (incoming.got[index] !== false || bytes.length !== partSize(incoming.whole.length, index)) return;
    incoming.whole.set(bytes, index * partSize(Infinity, 0));
    incoming.got[index] = true;
    incoming.left--;
    this.setSong({ ...this.state.song, done: this.state.song.done + bytes.length });
    this.waitSong(PART_WAIT_MS, '曲が届かなくなりました');
    if (incoming.left > 0) this.askPart();
    else void this.finishSong(incoming.list, incoming.whole);
  }

  private async finishSong(list: SongList, whole: Uint8Array<ArrayBuffer>): Promise<void> {
    clearTimeout(this.songTimer);
    const hash = this.wantedHash;
    const source = this.state.room?.chart?.source;
    try {
      if (source?.kind === 'bms') await this.ports.keep(source, splitSong(list, whole));
      if (this.wantedHash !== hash || this.state.song.state !== 'receiving') return;
      this.incoming = null;
      this.setSong({ ...this.state.song, state: 'ready' });
    } catch (e) {
      if (this.wantedHash !== hash) return;
      this.incoming = null;
      this.failSong(e instanceof Error ? e.message : '曲を開けませんでした');
    }
  }

  /** 自分が選んだ曲を、ほしい人のためにまとめる */
  private async packSong(transfer: number): Promise<void> {
    const source = this.state.room?.chart?.source;
    try {
      if (source?.kind !== 'bms') throw new Error('渡す曲がありません');
      const parts = await this.ports.pack(source);
      const files = parts.map((p): [string, number] => [p.path, p.bytes.length]);
      checkSongList(files);
      this.packed = { transfer, parts };
      this.send({ type: 'song-offer', transfer, files });
    } catch (e) {
      this.send({ type: 'song-refuse', transfer, reason: e instanceof Error ? e.message : '曲をまとめられませんでした' });
    }
  }

  private sendPart(transfer: number, index: number): void {
    const { packed, socket } = this;
    if (packed?.transfer !== transfer || socket?.readyState !== WebSocket.OPEN) return;
    socket.send(framePart(transfer, index, cutSong(packed.parts, index)));
  }

  /** 部屋の譜面。まだ用意できていなければ null */
  baseChart(): ChartData | null {
    return this.base?.chartHash === this.state.room?.chart?.chartHash ? (this.base?.chart ?? null) : null;
  }

  /** 開始時刻まであと何 ms か（手元の時計で） */
  msUntilStart(): number {
    const startAt = this.state.room?.startAt;
    return startAt == null ? 0 : this.clock.toLocal(startAt) - localNow();
  }

  /** 部屋主が譜面を決める。BMS なら、譜面の中身を一緒に預ける */
  proposeChart(spec: Omit<ArenaChart, 'chartHash'>, own?: BmsChartData): void {
    const data = own && packBms(own);
    this.send({ type: 'chart', chart: describeChart(spec, data), ...(data ? { data } : {}) });
  }

  /** 手元でも同じ譜面を作れることを確かめてから、準備完了を知らせる */
  ready(on: boolean, options: PlayerOptions): void {
    const chart = this.state.room?.chart;
    const base = this.baseChart();
    if (!chart || (on && !base)) return;
    this.send({ type: 'ready', options, chartHash: on ? placedHash(base!, options.placement, chart.placementSeed) : null });
  }

  /** 自分の打鍵。次の途中経過と一緒に送る */
  input(lane: number, press: boolean, chartMs: number): void {
    this.outbox.push(lane, press ? 0 : 1, Math.round(chartMs * 10) / 10);
  }

  /** 前から変わっていなければ送らない */
  progress(progress: Progress): void {
    const events = this.outbox.splice(0, MAX_EVENTS * EVENT_SIZE);
    const text = JSON.stringify(progress);
    if (text === this.lastProgress && events.length === 0) return;
    this.lastProgress = text;
    this.send({ type: 'progress', progress, ...(events.length > 0 ? { events } : {}) });
  }

  result(bundle: RunBundle): void {
    this.send({ type: 'result', run: JSON.parse(serializeBundle(bundle)) });
  }
}

