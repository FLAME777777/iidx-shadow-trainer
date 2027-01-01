import { cleanArenaSource, placedHash, placeChart } from '../arena/chart';
import { ARENA_PLACEMENTS } from '../arena/protocol';
import { hash64Hex } from '../chartHash';
import { isGaugeType, isMatchShift, isSelectGauge } from '../gaugeShift';
import { STORAGE_NAMESPACE } from '../identity';
import { isJudgeTiming } from '../judge';
import { GENERATOR_VERSION } from '../limits';
import { parseBundle, serializeBundle } from '../runArchive';
import { replayRun } from '../replay';
import { determineClearLamp } from '../resultStats';
import type { RunBundle, RunRecord } from '../runTypes';
import type { ChartData, ChartSource, GaugeType, JudgeTiming, PlacementOption, SelectGauge } from '../types';
import { drawNumber, isDrawn } from './draws';
import { cleanRates, isStage, stageOf, weigh } from './clearRates';
import type { ClearRates, Stage } from './clearRates';
import { cleanGaugeRates } from './gaugeRates';
import type { GaugeRates } from './gaugeRates';
import { cleanName, isPlayerId } from './profile';
import type { PlayerProfile } from './profile';
import { verifyRun } from './verifyRun';

const FORMAT = `${STORAGE_NAMESPACE}/tournament`;
const ENTRY_FORMAT = `${STORAGE_NAMESPACE}/tournament-entry`;
const VERSION = 1;
export const MAX_SONGS = 4;
export const PERIOD_DAYS = [1, 3, 7, 14] as const;
export const DEFAULT_DAYS = 7;
const DAY_MS = 86_400_000;
const MAX_DATE = 8.64e15;
const ID_LENGTH = 10;

/** 課題曲は BMS だけ。生成した譜面は大会の対象にしない（F の決定、2026-12-31） */
export interface TournamentSong {
  source: ChartSource;
  /** 配置をかける前の譜面のハッシュ */
  chartHash: string;
}

export interface TournamentRules {
  /** 主催者がゲージを決めていた、前の版の大会だけにある。今は、参加者が曲の直前に決める（AID-010） */
  gaugeType?: SelectGauge;
  /** 達成した段階ごとの倍率。倍率が OFF の大会にはない（MATCH-002） */
  clearRates?: ClearRates;
  /** 前の版（PR #95）で開いた大会だけにある、終わったときのゲージの倍率 */
  gaugeRates?: GaugeRates;
  judgeTiming: JudgeTiming;
  /** 使ってよい配置。アシスト扱いのものは、開催者も選べない */
  placements: PlacementOption[];
  /**
   * 配置の並びを自分で決めてよいか（Random Trainer）。当たり配置で粘れてしまうので、ふだんは認めない。
   * この決まりができる前に開いた大会には値がなく、制限しない。
   */
  freeOrder?: boolean;
}

export interface TournamentSpec {
  title: string;
  host: PlayerProfile;
  startsAt: number;
  endsAt: number;
  rules: TournamentRules;
  songs: TournamentSong[];
  /** 開いたときの生成の版。大会IDの計算に入っているので残す */
  generator: string;
}

/** id は中身から決まる。課題曲や期間を書き換えると、別の大会になる */
export interface Tournament extends TournamentSpec {
  id: string;
}

export interface SongResult {
  exScore: number;
  bp: number;
  lamp: string;
  /** 達成した段階。前の版で受け取った記録にはない */
  stage?: Stage;
  /** 曲が終わったときのゲージ。前の版で受け取った記録にはない */
  gauge?: GaugeType;
  placement: PlacementOption;
  playedAt: number;
  /** 打鍵から採点し直して確かめたか。譜面が手元になければ確かめられない */
  verified: boolean;
  notes: string[];
  /** 何回目に引いた配置か。正規・ミラーや、並びを決めてよい大会ではなし */
  draw?: number;
}

export interface TournamentEntry {
  player: PlayerProfile;
  /** 課題曲と同じ順。まだ遊んでいなければ null */
  results: (SongResult | null)[];
}

/** 課題曲の配置前の譜面。BMS が手元になければ null */
export type BaseOf = (song: TournamentSong) => Promise<ChartData | null>;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isTime = (v: unknown): v is number => typeof v === 'number' && v > 0 && v < MAX_DATE;

function idOf(spec: TournamentSpec): string {
  const { title, host, startsAt, endsAt, rules, songs, generator } = spec;
  return hash64Hex(JSON.stringify([title, host.id, host.name, startsAt, endsAt, rules.gaugeType, rules.judgeTiming, rules.placements, songs.map((s) => [s.chartHash, s.source]), generator, ...(rules.freeOrder === undefined ? [] : [rules.freeOrder]), ...(rules.gaugeRates ? [rules.gaugeRates] : []), ...(rules.clearRates ? ['clear', rules.clearRates] : [])]))
    .slice(0, ID_LENGTH)
    .toUpperCase();
}

/** 中身を確かめて作り直す。画面からも、届いたファイルからも、必ずここを通す */
function cleanSpec(raw: Record<string, unknown>): TournamentSpec {
  const { host, rules, songs, startsAt, endsAt } = raw;
  if (!isObject(host) || !isPlayerId(host.id) || !isObject(rules) || !Array.isArray(songs)) throw new Error('大会の内容が読めません');
  const title = cleanName(raw.title);
  if (title === '') throw new Error('大会の名前を決めてください');
  if (songs.length < 1 || songs.length > MAX_SONGS) throw new Error(`課題曲は1〜${MAX_SONGS}曲にしてください`);
  if (!isTime(startsAt) || !isTime(endsAt) || endsAt <= startsAt) throw new Error('開催期間が読めません');
  const { gaugeType, gaugeRates, clearRates, judgeTiming, placements, freeOrder } = rules;
  if (gaugeType !== undefined && !isSelectGauge(gaugeType)) throw new Error('ゲージの指定が読めません');
  if (!isJudgeTiming(judgeTiming)) throw new Error('判定幅の指定が読めません');
  const allowed = ARENA_PLACEMENTS.filter((p) => Array.isArray(placements) && placements.includes(p));
  if (allowed.length === 0) throw new Error('使ってよい配置を1つ以上選んでください');
  const cleaned = songs.map((s: unknown): TournamentSong => {
    if (!isObject(s) || typeof s.chartHash !== 'string' || !/^[0-9a-f]{16}$/.test(s.chartHash)) throw new Error('課題曲が読めません');
    const source = cleanArenaSource(s.source);
    if (source.kind !== 'bms') throw new Error('生成した譜面が課題曲に入っています。大会の課題曲は BMS だけです');
    return { source, chartHash: s.chartHash };
  });
  if (new Set(cleaned.map((s) => s.chartHash)).size !== cleaned.length) throw new Error('同じ譜面が2回入っています');
  return {
    title, host: { id: host.id, name: cleanName(host.name) || '名前なし' }, startsAt, endsAt,
    rules: { ...(gaugeType === undefined ? {} : { gaugeType }), ...(gaugeRates === undefined ? {} : { gaugeRates: cleanGaugeRates(gaugeRates) }), ...(clearRates === undefined ? {} : { clearRates: cleanRates(clearRates) }), judgeTiming, placements: allowed, ...(typeof freeOrder === 'boolean' ? { freeOrder } : {}) }, songs: cleaned, generator: typeof raw.generator === 'string' ? raw.generator.slice(0, 20) : '',
  };
}

/** 譜面から課題曲を作る */
export const songOf = (source: ChartSource, base: ChartData): TournamentSong => ({ source, chartHash: placedHash(base, 'regular', 1) });

export function createTournament(spec: Omit<TournamentSpec, 'endsAt' | 'generator'> & { days: number }): Tournament {
  const { days, ...rest } = spec;
  const cleaned = cleanSpec({ ...rest, rules: { ...rest.rules, freeOrder: rest.rules.freeOrder === true }, endsAt: rest.startsAt + days * DAY_MS, generator: GENERATOR_VERSION });
  return { ...cleaned, id: idOf(cleaned) };
}

export const serializeTournament = (t: Tournament): string => JSON.stringify({ format: FORMAT, version: VERSION, ...t });

function parseFile(text: string, format: string, name: string): Record<string, unknown> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    raw = null;
  }
  if (!isObject(raw) || raw.format !== format) throw new Error(`${name}ではありません`);
  if (raw.version !== VERSION) throw new Error(`新しい版の${name}です。アプリを更新してください`);
  return raw;
}

export function parseTournament(text: string): Tournament {
  const raw = parseFile(text, FORMAT, '大会ファイル');
  const spec = cleanSpec(raw);
  const id = idOf(spec);
  if (raw.id !== id) throw new Error('大会ファイルの中身が、大会IDと合いません');
  return { ...spec, id };
}

/** 前の版で開いた、生成した譜面を課題曲にした大会か。今は遊べない */
export const hasGenerated = ({ songs }: Tournament): boolean => songs.some((s) => (s.source.kind as string) !== 'bms');

/** 課題曲を手元から探す。中身が違えば使わない */
export async function songBase({ source, chartHash }: TournamentSong, findOwn: (source: ChartSource) => Promise<ChartData | null>): Promise<ChartData | null> {
  const base = await findOwn(source);
  return base && placedHash(base, 'regular', 1) === chartHash ? base : null;
}

const bpOf = (r: RunRecord): number => r.digest.counts.BAD + r.digest.counts.POOR;

/** この大会で、引いた配置を使う決まりか */
export const needsDraw = ({ rules }: Tournament, placement: PlacementOption): boolean => rules.freeOrder === false && isDrawn(placement);

/** 何回目に引いた配置か。引く決まりなのに、引いた配置でなければ例外 */
function drawOf(t: Tournament, song: TournamentSong, playerId: string, r: RunRecord): { draw?: number } {
  if (!needsDraw(t, r.placement)) return {};
  const draw = drawNumber(t.id, song.chartHash, playerId, r.placementSeed);
  if (draw === null) throw new Error('この大会で引いた配置ではありません（並びの指定や、前の配置の使い回しは認めていません）');
  return { draw };
}

/** 規約に合わない点。空なら大会の記録として使える。譜面と配置の引き方は別に確かめる */
export function ruleProblems({ rules, startsAt, endsAt }: Tournament, r: RunRecord): string[] {
  const out: string[] = [];
  const [from, to] = [Date.parse(r.startedAt), Date.parse(r.endedAt)];
  if (!(from >= startsAt && to <= endsAt)) out.push('開催期間の外のプレイです');
  if (r.outcome !== 'full') out.push('最後まで通していません');
  if (r.initialRate !== 1) out.push('等倍ではありません');
  if (r.controls.length > 0) out.push('途中で止めたり、設定を変えたりしています');
  if (rules.gaugeType !== undefined) {
    if (r.initialGaugeType !== rules.gaugeType) out.push('ゲージが違います');
    if (r.gaugeShift !== undefined) out.push('ゲージの自動の切り替えを使っています');
  } else if (!isSelectGauge(r.initialGaugeType) || ((rules.gaugeRates || rules.clearRates) && r.gaugeShift === 'under' && r.gaugeFloor !== 'assist-easy')) {
    out.push('ゲージが、大会で選べるものではありません');
  } else if (r.gaugeShift === undefined ? r.digest.gaugeDeadAtMs !== null : !isMatchShift(r.gaugeShift)) {
    // ゲージがなくならなかった記録は、どの扱いでも同じ点数になる
    out.push('ゲージがなくなったときの扱いが、大会で選べるものではありません');
  }
  if ((r.judgeTiming?.id ?? 'normal') !== rules.judgeTiming) out.push('判定幅が違います');
  if (!rules.placements.includes(r.placement)) out.push('使えない配置です');
  return out;
}

/** 同じ配置を2回以上通したら、最初の1回だけを残す */
function firstOfEachDraw(t: Tournament, song: TournamentSong, playerId: string, runs: readonly RunRecord[]): RunRecord[] {
  const seen = new Set<string>();
  return [...runs].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt)).filter((r) => {
    if (!needsDraw(t, r.placement)) return true;
    const key = `${r.placement}/${r.placementSeed}`;
    if (seen.has(key) || drawNumber(t.id, song.chartHash, playerId, r.placementSeed) === null) return false;
    seen.add(key);
    return true;
  });
}

type RateRules = Pick<TournamentRules, 'gaugeRates' | 'clearRates'>;

/** 順位に使う点数の1000倍 */
const scoreOf = ({ exScore, gauge, stage }: SongResult, { gaugeRates, clearRates }: RateRules): number =>
  gaugeRates ? exScore * gaugeRates[gauge === undefined || gauge === 'class' ? 'normal' : gauge] * 10 : weigh(exScore, stage ?? 'failed', clearRates ?? null);

/** 課題曲ごとの、自分のいちばん良い記録 */
export function bestRuns(t: Tournament, runs: readonly RunRecord[], playerId: string): (RunRecord | null)[] {
  const legal = runs.filter((r) => ruleProblems(t, r).length === 0);
  return t.songs.map((song) => {
    const same = legal.filter((r) => r.source?.md5 === song.source.md5);
    const mine = firstOfEachDraw(t, song, playerId, same);
    const score = (r: RunRecord) => scoreOf(resultOf(r, true, []), t.rules);
    return mine.sort((a, b) => score(b) - score(a) || bpOf(a) - bpOf(b) || Date.parse(a.startedAt) - Date.parse(b.startedAt))[0] ?? null;
  });
}

const resultOf = (r: RunRecord, verified: boolean, notes: string[]): SongResult => ({
  exScore: r.digest.exScore, bp: bpOf(r), lamp: r.entry.clearLamp, ...(isStage(r.stage) ? { stage: r.stage } : {}), ...(isGaugeType(r.entry.gaugeType) ? { gauge: r.entry.gaugeType } : {}), placement: r.placement, playedAt: Date.parse(r.startedAt), verified, notes,
});

export const ownEntry = (player: PlayerProfile, best: readonly (RunRecord | null)[]): TournamentEntry => ({ player, results: best.map((r) => r && resultOf(r, true, [])) });

/**
 * 参加ファイル。課題曲ごとのベストを、打鍵ごと入れる。
 * 譜面は入れない。BMS の譜面をファイルで配ることになるため。
 */
export async function serializeEntry(t: Tournament, player: PlayerProfile, best: readonly (RunRecord | null)[], load: (r: RunRecord) => Promise<RunBundle | null>, baseOf: BaseOf): Promise<string> {
  const runs = await Promise.all(best.map(async (r, i) => {
    if (!r) return null;
    const bundle = await load(r);
    if (!bundle) throw new Error('打鍵の記録が残っていません');
    const base = await baseOf(t.songs[i]);
    if (base && placedHash(base, r.placement, r.placementSeed) !== r.chartHash) throw new Error('記録の譜面が、課題曲と違います');
    const { chart: _chart, ...rest } = JSON.parse(serializeBundle(bundle)) as Record<string, unknown>;
    return rest;
  }));
  if (runs.every((r) => r === null)) throw new Error('この大会の記録が、まだありません');
  return JSON.stringify({ format: ENTRY_FORMAT, version: VERSION, tournament: t.id, player, runs });
}

/** 届いた記録1つを、課題曲の譜面で採点し直す。認められなければ例外 */
export function checkRun(t: Tournament, song: TournamentSong, playerId: string, raw: unknown, base: ChartData): SongResult {
  const record = isObject(raw) && isObject(raw.record) ? (raw.record as unknown as RunRecord) : null;
  if (!record || !t.rules.placements.includes(record.placement) || !Number.isInteger(record.placementSeed)) throw new Error('記録が読めません');
  const { leadInBeats, bpmTimeline, notes, barLines } = placeChart(base, record.placement, record.placementSeed);
  const hash = placedHash(base, record.placement, record.placementSeed);
  const bundle = parseBundle({ ...(raw as object), chart: { hash, leadInBeats, bpmTimeline, notes, ...(barLines ? { barLines } : {}) } });
  const check = verifyRun(bundle);
  const problems = [...ruleProblems(t, bundle.record), ...check.problems];
  if (check.offSpeed) problems.push('譜面の進む速さが、等倍と合いません');
  if (bundle.inputs.judged.some((j) => j === 0)) problems.push('判定を切って叩いた打鍵があります');
  if (problems.length > 0) throw new Error(problems.join('、'));
  const end = replayRun(bundle).getSnapshot();
  return { ...resultOf(bundle.record, true, check.notes), lamp: determineClearLamp(end, true), stage: stageOf(end, true), gauge: end.gaugeType, ...drawOf(t, song, playerId, bundle.record) };
}

const count = (v: unknown): number => {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 1e6) throw new Error('記録が読めません');
  return v;
};

/** 譜面が手元にないときは、書かれた点数をそのまま読み、確かめていないと印を付ける */
function declared(t: Tournament, song: TournamentSong, playerId: string, raw: unknown): SongResult {
  const r = isObject(raw) && isObject(raw.record) ? (raw.record as unknown as RunRecord) : null;
  try {
    if (!r || ruleProblems(t, r).length > 0) throw new Error();
    const lamp = String(r.entry.clearLamp).slice(0, 20);
    return { ...resultOf(r, false, []), exScore: count(r.digest.exScore), bp: count(bpOf(r)), lamp, ...drawOf(t, song, playerId, r) };
  } catch {
    throw new Error('記録が読めないか、大会のルールに合いません');
  }
}

export async function parseEntry(text: string, t: Tournament, baseOf: BaseOf): Promise<TournamentEntry> {
  const raw = parseFile(text, ENTRY_FORMAT, '参加ファイル');
  if (raw.tournament !== t.id) throw new Error('別の大会の参加ファイルです');
  const { player, runs } = raw;
  if (!isObject(player) || !isPlayerId(player.id) || !Array.isArray(runs) || runs.length !== t.songs.length) throw new Error('参加ファイルが壊れています');
  const results: (SongResult | null)[] = [];
  for (const [i, run] of runs.entries()) {
    if (run === null) results.push(null);
    else {
      const base = await baseOf(t.songs[i]);
      try {
        results.push(base ? checkRun(t, t.songs[i], player.id, run, base) : declared(t, t.songs[i], player.id, run));
      } catch (e) {
        throw new Error(`${i + 1}曲目の記録を認められません（${e instanceof Error ? e.message : String(e)}）`, { cause: e });
      }
    }
  }
  return { player: { id: player.id, name: cleanName(player.name) || '名前なし' }, results };
}

const better = (a: SongResult, b: SongResult, rules: RateRules): SongResult => {
  const gap = scoreOf(a, rules) - scoreOf(b, rules) || b.bp - a.bp;
  return gap === 0 ? (a.verified ? a : b) : gap > 0 ? a : b;
};

/** 同じ人の記録は、曲ごとに良い方を残す。確かめた記録があれば、確かめていないものは使わない */
export function mergeEntry(entries: readonly TournamentEntry[], next: TournamentEntry, rules: RateRules = {}): TournamentEntry[] {
  const prev = entries.find((e) => e.player.id === next.player.id);
  if (!prev) return [...entries, next];
  const results = next.results.map((r, i) => {
    const old = prev.results[i];
    if (!r || !old) return r ?? old;
    if (r.verified !== old.verified) return r.verified ? r : old;
    return better(r, old, rules);
  });
  return entries.map((e) => (e === prev ? { player: next.player, results } : e));
}

export interface Standing extends TournamentEntry {
  rank: number;
  /** 順位に使う点数の1000倍。倍率のない大会では、合計 EX の1000倍 */
  score: number;
  exScore: number;
  bp: number;
  verified: boolean;
}

/** 順位は、倍率を掛けた EX スコアの合計だけで決める。同点なら、BP や遊んだ曲数は見ず、同じ順位にする（MATCH-003） */
export function standings(entries: readonly TournamentEntry[], rules: RateRules = {}): Standing[] {
  const sum = (e: TournamentEntry, key: 'exScore' | 'bp') => e.results.reduce((s, r) => s + (r?.[key] ?? 0), 0);
  const score = (e: TournamentEntry) => e.results.reduce((s, r) => s + (r ? scoreOf(r, rules) : 0), 0);
  const sorted = entries.filter((e) => e.results.some(Boolean)).sort((a, b) => score(b) - score(a));
  return sorted.map((e) => ({
    ...e,
    rank: sorted.findIndex((o) => score(o) === score(e)) + 1,
    score: score(e),
    exScore: sum(e, 'exScore'),
    bp: sum(e, 'bp'),
    verified: e.results.every((r) => r === null || r.verified),
  }));
}
