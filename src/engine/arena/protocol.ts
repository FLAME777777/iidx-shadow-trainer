import { GENERATOR_VERSION, JUDGE_VERSION } from '../limits';
import type { ChartSource, GaugeType, GeneratorConfig, JudgeTiming, MatchShift, PlacementOption, SelectGauge } from '../types';
import type { ClearRates, Stage } from '../versus/clearRates';

/** 話し方が変わったら上げる。サーバーとアプリで違うと、入室を断る */
export const ARENA_PROTOCOL = 6;
export const versionsText = `${ARENA_PROTOCOL}/${GENERATOR_VERSION}/${JUDGE_VERSION}`;

/** 部屋に入れる人数の上限。部屋主が 2〜16人で決める（MATCH-004） */
export const MIN_ROOM = 2;
export const MAX_ROOM = 16;
export const DEFAULT_ROOM = 4;
/** 1試合の曲数を自分で決めるときの上限 */
export const MAX_SONG_COUNT = 32;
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
/** 部屋番号に使う文字。読み間違えやすい I・L・O・0・1 は除く */
export const ROOM_CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;
export const HASH_PREFIX = 12;
export const MAX_HASHES = 200_000;
export const MAX_SHARED = 500;

/**
 * アリーナで選べる配置。BMS プレイヤーでアシスト扱いになるもの（H-RANDOM、ALL-SCRATCH など）と、
 * ノーツを減らしたり、このアプリにしかなかったりするもの（皿抜き、交互MIR）は選べない。
 */
export const ARENA_PLACEMENTS: readonly PlacementOption[] = ['regular', 'mirror', 'random', 'r-random', 's-random', 's-random-pure'];

/** 対戦する譜面の出どころ。生成した譜面は設定から全員が作れる。BMS は、持っていない人にだけ中身と曲が届く */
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
  /** 今使っているゲージ */
  gaugeType: GaugeType;
  gauge: number;
  dead: boolean;
  /** 今の時点で達成している段階 */
  stage: Stage;
}

/** 曲の直前に、参加者が自分で決めるもの */
export interface PlayerOptions {
  placement: PlacementOption;
  gaugeType: SelectGauge;
  gaugeShift: MatchShift;
}

/** 曲（音のファイル）の用意。own は手元にある、skipped は音なしで遊ぶことにした */
export type SongState = 'own' | 'asking' | 'receiving' | 'ready' | 'failed' | 'skipped';

export type PlayerState = 'waiting' | 'ready' | 'playing' | 'finished' | 'retired' | 'gone';

export interface ArenaPlayer {
  id: string;
  name: string;
  state: PlayerState;
  /** 準備完了のときに選んだもの */
  options: PlayerOptions | null;
  /** 選んだ配置をかけた譜面のハッシュ */
  chartHash: string | null;
  /** この曲の順位 */
  rank: number | null;
  /** 順位に使う点数。EX スコアに倍率を掛けたものの1000倍 */
  score: number | null;
  /** この曲で取った点。曲が終わるまでは null */
  points: number | null;
  /** この試合で、自分の選んだ曲を遊んだ回数 */
  picks: number;
  /** この試合での合計点と、その順位。1曲も終わっていなければ順位はない */
  total: number;
  place: number | null;
  progress: Progress | null;
  /** 打鍵から採点し直して確かめた成績。確かめるまでは null */
  verified: boolean | null;
  /** 確かめられなかった理由や、気になる点 */
  remarks: string[];
  lamp: string | null;
  /** 今の譜面の曲を、どこまで用意できたか。percent は受け取り中だけ意味を持つ */
  song: { state: SongState; percent: number } | null;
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
  size: number;
  /** 選ぶ人が取得している曲。前の版のサーバーからは届かない */
  picking?: { name: string; title: string; percent: number } | null;
  /** 部屋主が決めた、1位からの得点。null なら人数に合わせる（MATCH-004） */
  points: number[] | null;
  /** 部屋主が決めた、段階ごとの倍率。ratesOn が false なら使わない */
  ratesOn: boolean;
  rates: ClearRates;
  /** この試合で終わった曲数と、予定の曲数。songCount が null なら、全員が1曲ずつ選ぶまで続く（MATCH-005） */
  songs: number;
  songTotal: number;
  songCount: number | null;
  /** 次の（対戦中なら、今の）曲を選ぶ人 */
  pickerId: string;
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
  /** 部屋主が、始める前に倍率を決める。変えると、全員の準備完了を取り消す */
  | { type: 'rates'; on: boolean; rates: ClearRates }
  | { type: 'size'; size: number }
  | { type: 'points'; points: number[] | null }
  | { type: 'song-count'; count: number | null }
  /** 部屋主が、試合を途中でやめて最初から始める */
  | { type: 'restart' }
  | { type: 'start' }
  | { type: 'progress'; progress: Progress; events?: number[] }
  | { type: 'result'; run: unknown }
  | { type: 'retire' }
  | { type: 'lobby' }
  /** 曲を持っていないので、受け取りたい */
  | { type: 'song-need' }
  /** 選んだ人が、渡す曲の一覧を知らせる。中身は、頼まれた分だけをバイナリで送る */
  | { type: 'song-offer'; transfer: number; files: [string, number][] }
  | { type: 'song-refuse'; transfer: number; reason: string }
  | { type: 'song-get'; transfer: number; index: number }
  /** 番の人が、難易度表から曲を取得している。title が null なら、やめたか終わった */
  | { type: 'picking'; title: string | null; percent: number }
  | { type: 'song-state'; state: SongState; percent: number };

export type ServerMessage =
  | { type: 'pong'; at: number; now: number }
  | { type: 'welcome'; id: string }
  | { type: 'room'; room: RoomView }
  | { type: 'chart-data'; chartHash: string; data: unknown }
  | { type: 'inputs'; id: string; events: number[] }
  | { type: 'error'; message: string }
  /** 選んだ人へ。曲を渡す用意をしてほしい */
  | { type: 'song-ask'; transfer: number }
  | { type: 'song-want'; transfer: number; index: number }
  | { type: 'song-info'; transfer: number; files: [string, number][] }
  | { type: 'song-refused'; transfer: number; reason: string };

