import { GENERATOR_VERSION, JUDGE_VERSION } from '../limits';
import type { ChartSource, GaugeType, GeneratorConfig, JudgeTiming, MatchShift, PlacementOption } from '../types';

/** 話し方が変わったら上げる。サーバーとアプリで違うと、入室を断る */
export const ARENA_PROTOCOL = 3;
export const versionsText = `${ARENA_PROTOCOL}/${GENERATOR_VERSION}/${JUDGE_VERSION}`;

export const MAX_PLAYERS = 8;
/** 途中経過と打鍵を送る間隔。順位もこの間隔で配る */
export const PROGRESS_MS = 500;
/** 相手のレーンを、自分の時刻からどれだけ遅らせて見せるか。まとめて届く打鍵と、通信の遅れを待つ */
export const GHOST_DELAY_MS = 1500;
/** 開始の合図から、実際に始まるまで。譜面の準備と、通信の遅れをここで吸収する */
export const LEAD_MS = 6000;
/** 譜面が終わってから、成績が届くのを待つ時間 */
export const RESULT_WAIT_MS = 15_000;
export const MAX_MEASURES = 256;
/** 所持譜面の照合に使う、md5 の先頭の文字数。7万譜面でも偶然の一致はまず起きず、通信量は 1MB に収まる */
export const HASH_PREFIX = 12;
export const MAX_HASHES = 200_000;
export const MAX_SHARED = 500;

/**
 * アリーナで選べる配置。BMS プレイヤーでアシスト扱いになるもの（H-RANDOM、ALL-SCRATCH など）と、
 * ノーツを減らしたり、このアプリにしかなかったりするもの（皿抜き、交互MIR）は選べない。
 */
export const ARENA_PLACEMENTS: readonly PlacementOption[] = ['regular', 'mirror', 'random', 'r-random', 's-random', 's-random-pure'];

/** 対戦する譜面の出どころ。生成した譜面は設定から全員が作れる。BMS は、持っていない人にだけ中身が届く */
export type ArenaSource = { kind: 'generated'; config: GeneratorConfig } | ChartSource;

export interface ArenaChart {
  source: ArenaSource;
  judgeTiming: JudgeTiming;
  /** 配置をかける前の譜面のハッシュ */
  chartHash: string;
}

/** 部屋に決まった譜面。Seed は部屋が決めるので、誰も並びを選べない */
export interface RoomChart extends ArenaChart {
  placementSeed: number;
}

export interface Progress {
  exScore: number;
  judged: number;
  combo: number;
  bp: number;
  gauge: number;
  dead: boolean;
}

/** 曲の直前に、参加者が自分で決めるもの */
export interface PlayerOptions {
  placement: PlacementOption;
  gaugeType: GaugeType;
  gaugeShift: MatchShift;
}

export type PlayerState = 'waiting' | 'ready' | 'playing' | 'finished' | 'retired' | 'gone';

export interface ArenaPlayer {
  id: string;
  name: string;
  state: PlayerState;
  /** 準備完了のときに選んだもの */
  options: PlayerOptions | null;
  /** 選んだ配置をかけた譜面のハッシュ */
  chartHash: string | null;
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
  chart: RoomChart | null;
  /** サーバーの時計での開始時刻 */
  startAt: number | null;
  players: ArenaPlayer[];
  /** 所持譜面を知らせた人数と、その全員が持っている譜面 */
  library: { players: number; count: number; shared: string[] };
}

export type ClientMessage =
  | { type: 'ping'; at: number }
  /** data は、BMS のときの譜面の中身（曲名や音の情報は含まない） */
  | { type: 'chart'; chart: ArenaChart; data?: unknown }
  /** 譜面を持っていないので、中身がほしい */
  | { type: 'need' }
  | { type: 'ready'; chartHash: string | null; options: PlayerOptions }
  | { type: 'library'; hashes: string[] }
  | { type: 'start' }
  | { type: 'progress'; progress: Progress; events?: number[] }
  | { type: 'result'; run: unknown }
  | { type: 'retire' }
  | { type: 'lobby' };

export type ServerMessage =
  | { type: 'pong'; at: number; now: number }
  | { type: 'welcome'; id: string }
  | { type: 'room'; room: RoomView }
  | { type: 'chart-data'; chartHash: string; data: unknown }
  | { type: 'inputs'; id: string; events: number[] }
  | { type: 'error'; message: string };

