import { computeChartHash } from '../chartHash';
import { generateChart } from '../generator';
import { buildPlayChart } from '../playChart';
import { serializeBundle } from '../runArchive';
import type { RunBundle } from '../runTypes';
import { sanitizeGeneratorConfig } from '../share';
import type { GeneratorConfig } from '../types';
import { ServerClock } from './clock';
import { versionsText } from './protocol';
import type { ArenaChart, ClientMessage, Progress, RoomView, ServerMessage } from './protocol';

export interface ArenaState {
  status: 'offline' | 'connecting' | 'online';
  myId: string;
  room: RoomView | null;
  error: string | null;
  rttMs: number | null;
  clockErrorMs: number | null;
}

export const OFFLINE: ArenaState = { status: 'offline', myId: '', room: null, error: null, rttMs: null, clockErrorMs: null };

/** 手元の時計。performance.now() と同じ進み方で、日付の時計が直されても飛ばない */
const localNow = (): number => performance.timeOrigin + performance.now();
const PINGS = 8;
const PING_GAP_MS = 120;
const PING_EVERY_MS = 5000;

/** 設定から譜面を作り、相手と照合するためのハッシュを付ける */
export function describeChart(spec: Omit<ArenaChart, 'chartHash'>): ArenaChart {
  const config: GeneratorConfig = sanitizeGeneratorConfig(spec.config);
  const { chart } = buildPlayChart(generateChart(config), spec.placement, spec.placementSeed);
  return { ...spec, config, chartHash: computeChartHash(chart) };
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
    else this.set({ room: message.room, error: null });
  }

  /** 開始時刻まであと何 ms か（手元の時計で） */
  msUntilStart(): number {
    const startAt = this.state.room?.startAt;
    return startAt == null ? 0 : this.clock.toLocal(startAt) - localNow();
  }

  proposeChart(spec: Omit<ArenaChart, 'chartHash'>): void {
    this.send({ type: 'chart', chart: describeChart(spec) });
  }

  /** 手元でも同じ譜面を作れることを確かめてから、準備完了を知らせる */
  ready(on: boolean): void {
    const chart = this.state.room?.chart;
    if (chart) this.send({ type: 'ready', chartHash: on ? describeChart(chart).chartHash : null });
  }

  /** 変わっていなければ送らない */
  progress(progress: Progress): void {
    const text = JSON.stringify(progress);
    if (text === this.lastProgress) return;
    this.lastProgress = text;
    this.send({ type: 'progress', progress });
  }

  result(bundle: RunBundle): void {
    this.send({ type: 'result', run: JSON.parse(serializeBundle(bundle)) });
  }
}

