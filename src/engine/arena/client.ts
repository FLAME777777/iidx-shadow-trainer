import { bmsToChart, packBms } from '../bms/bmsChart';
import type { BmsChartData } from '../bms/bmsChart';
import { serializeBundle } from '../runArchive';
import type { RunBundle } from '../runTypes';
import type { ChartData, ChartSource, PlacementOption } from '../types';
import { chartOfSource, cleanArenaSource, placedHash } from './chart';
import { ServerClock } from './clock';
import { EVENT_SIZE, MAX_EVENTS } from './ghost';
import { versionsText } from './protocol';
import type { ArenaChart, ClientMessage, Progress, RoomChart, RoomView, ServerMessage } from './protocol';

export interface ArenaState {
  status: 'offline' | 'connecting' | 'online';
  myId: string;
  room: RoomView | null;
  error: string | null;
  rttMs: number | null;
  clockErrorMs: number | null;
  /** 部屋の譜面を、手元で流せる状態か。received は相手から届いた譜面 */
  chartStatus: 'none' | 'loading' | 'own' | 'received' | 'failed';
}

export const OFFLINE: ArenaState = { status: 'offline', myId: '', room: null, error: null, rttMs: null, clockErrorMs: null, chartStatus: 'none' };

/** 手元の時計。performance.now() と同じ進み方で、日付の時計が直されても飛ばない */
const localNow = (): number => performance.timeOrigin + performance.now();
const PINGS = 8;
const PING_GAP_MS = 120;
const PING_EVERY_MS = 5000;

/** 手元の BMS を md5 で探す。なければ null */
export type OwnChartLookup = (source: Pick<ChartSource, 'md5' | 'sha256'>) => Promise<BmsChartData | null>;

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
  /** 部屋の譜面（配置をかける前）。届いた BMS はここに置く。遊べば、配置をかけた譜面がリプレイ用に自分の記録へ残る */
  private base: { chartHash: string; chart: ChartData } | null = null;
  private wantedHash = '';
  private outbox: number[] = [];
  /** 相手ごとの、今の対戦で届いた打鍵 */
  readonly inputs = new Map<string, number[]>();

  constructor(findOwn: OwnChartLookup = () => Promise.resolve(null)) {
    this.findOwn = findOwn;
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
    this.clock = new ServerClock();
    this.set({ ...OFFLINE, status: 'connecting' });
    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.set({ status: 'online' });
      for (let i = 0; i < PINGS; i++) setTimeout(() => this.ping(), i * PING_GAP_MS);
      this.timers.push(setInterval(() => this.ping(), PING_EVERY_MS));
    };
    socket.onmessage = (e) => {
      if (this.socket === socket) this.receive(JSON.parse(String(e.data)) as ServerMessage);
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
    else {
      if (message.room.startAt !== this.state.room?.startAt) {
        this.inputs.clear();
        this.outbox = [];
      }
      this.set({ room: message.room, error: null });
      if (message.room.chart) void this.prepareChart(message.room.chart);
    }
  }

  /** 部屋の譜面を手元に用意する。BMS は手元を先に探し、なければ部屋にもらう */
  private async prepareChart({ chartHash, source }: RoomChart): Promise<void> {
    if (this.wantedHash === chartHash) return;
    this.wantedHash = chartHash;
    this.base = null;
    this.set({ chartStatus: 'loading' });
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
    } else if (source.kind === 'bms') this.send({ type: 'need' });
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
  ready(on: boolean, placement: PlacementOption): void {
    const chart = this.state.room?.chart;
    const base = this.baseChart();
    if (!chart || (on && !base)) return;
    this.send({ type: 'ready', placement, chartHash: on ? placedHash(base!, placement, chart.placementSeed) : null });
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

