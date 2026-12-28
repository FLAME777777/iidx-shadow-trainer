import { GENERATOR_VERSION, JUDGE_VERSION } from '../limits';
import type { GaugeType, GeneratorConfig, JudgeTiming, PlacementOption } from '../types';

/** 話し方が変わったら上げる。サーバーとアプリで違うと、入室を断る */
export const ARENA_PROTOCOL = 1;
export const versionsText = `${ARENA_PROTOCOL}/${GENERATOR_VERSION}/${JUDGE_VERSION}`;

export const MAX_PLAYERS = 8;
/** 途中経過を送る間隔。順位もこの間隔で配る */
export const PROGRESS_MS = 500;
/** 開始の合図から、実際に始まるまで。譜面の準備と、通信の遅れをここで吸収する */
export const LEAD_MS = 6000;
/** 譜面が終わってから、成績が届くのを待つ時間 */
export const RESULT_WAIT_MS = 15_000;
export const MAX_MEASURES = 256;
/** 所持譜面の照合に使う、md5 の先頭の文字数。7万譜面でも偶然の一致はまず起きず、通信量は 1MB に収まる */
export const HASH_PREFIX = 12;
export const MAX_HASHES = 200_000;
export const MAX_SHARED = 500;

/** これだけ送れば、全員がまったく同じ譜面を手元で作れる */
export interface ArenaChart {
  config: GeneratorConfig;
  placement: PlacementOption;
  placementSeed: number;
  gaugeType: GaugeType;
  judgeTiming: JudgeTiming;
  chartHash: string;
}

export interface Progress {
  exScore: number;
  judged: number;
  combo: number;
  bp: number;
  gauge: number;
  dead: boolean;
}

export type PlayerState = 'waiting' | 'ready' | 'playing' | 'finished' | 'retired' | 'gone';

export interface ArenaPlayer {
  id: string;
  name: string;
  state: PlayerState;
  rank: number | null;
  progress: Progress | null;
  /** 打鍵から採点し直して確かめた成績。確かめるまでは null */
  verified: boolean | null;
  /** 確かめられなかった理由や、気になる点 */
  remarks: string[];
  lamp: string | null;
}

export type RoomPhase = 'lobby' | 'playing' | 'result';

export interface RoomView {
  code: string;
  phase: RoomPhase;
  hostId: string;
  chart: ArenaChart | null;
  /** サーバーの時計での開始時刻 */
  startAt: number | null;
  players: ArenaPlayer[];
  /** 所持譜面を知らせた人数と、その全員が持っている譜面 */
  library: { players: number; count: number; shared: string[] };
}

export type ClientMessage =
  | { type: 'ping'; at: number }
  | { type: 'chart'; chart: ArenaChart }
  | { type: 'ready'; chartHash: string | null }
  | { type: 'library'; hashes: string[] }
  | { type: 'start' }
  | { type: 'progress'; progress: Progress }
  | { type: 'result'; run: unknown }
  | { type: 'retire' }
  | { type: 'lobby' };

export type ServerMessage =
  | { type: 'pong'; at: number; now: number }
  | { type: 'welcome'; id: string }
  | { type: 'room'; room: RoomView }
  | { type: 'error'; message: string };

