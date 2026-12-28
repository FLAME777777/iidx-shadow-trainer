import { MAX_SD } from '../ability/diagnosis';
import { openLamps } from '../ability/candidates';
import type { Candidate, Profile } from '../ability/candidates';
import { RULERS } from '../ability/domains';
import type { Domain } from '../ability/domains';
import { CONFIDENT } from '../ability/folders';
import { clearProbability, traitConfidence } from '../ability/model';
import type { Ability } from '../ability/model';
import { weakPoints } from '../ability/practice';
import type { BmsLamp, TargetLamp } from '../bms/bmsPlay';
import { BMS_RADAR_AXES } from '../bms/bmsRadar';
import type { BmsRadarAxis, BmsRadarValues } from '../bms/bmsRadar';
import { hash64Hex } from '../chartHash';
import { radarAmount } from '../chartTraits';
import { iidxFeatures } from '../iidx/iidxDifficulty';
import { titleKey } from '../iidx/radarCsv';
import { SONG_NOTES, noteChartId } from './songNotes';
import type { SongNote } from './songNotes';
import type { Strength } from './scale';

/**
 * 選曲リストの共通の形。BMS も IIDX も、曲・譜面・解析結果を別の ID で持つ。決め方は docs/song-list.md。
 * 生成した譜面の ID は practiceChart が作り、practiceOf で譜面の ID に結びつく。
 */
export interface CatalogIds {
  /** 曲。難易度違いの譜面で共通 */
  song: string;
  /** 譜面 */
  chart: string;
  /** 解析結果。元データのハッシュと、解析の版。解析していなければ null */
  analysis: string | null;
}

export type ChartKind = 'A' | 'L';
/** 足りない力。overall は総合の地力 */
export type GapPart = BmsRadarAxis | 'overall';

export interface CatalogChart {
  ids: CatalogIds;
  /** BMS のファイルを引く鍵。IIDX は空 */
  md5: string;
  title: string;
  artist: string;
  aliases: readonly string[];
  /** IIDX の ANOTHER・LEGGENDARIA。BMS は null */
  kind: ChartKind | null;
  /** 表や公式のレベル。なければ推定した難しさ */
  level: string;
  difficulty: number;
  radar: Partial<BmsRadarValues> | null;
  /** その難しさの譜面の中で濃い傾向。濃い順 */
  tags: BmsRadarAxis[];
  noteCount: number | null;
  /** 1秒あたりのノーツ数（平均と、いちばん詰まった所） */
  density: number | null;
  peak: number | null;
  bpm: { min: number; max: number } | null;
  /** 曲の途中で速さが変わるか。分からなければ null */
  sofran: boolean | null;
  lamp: BmsLamp;
  playCount: number;
  lastPlayedAt: number | null;
  /** 次に取るランプと、その見込み */
  next: { lamp: TargetLamp; chance: number } | null;
  /** 力が推定できていないときは null */
  fit: Fit | null;
}

export interface Fit {
  /** 今遊んだら CLEAR できる見込み */
  clear: number;
  gap: Gap;
  /** 言い切れる苦手のうち、この譜面で濃いもの */
  weak: BmsRadarAxis[];
  /** 難所ドリルで最初に選ぶ難しさ */
  strength: Strength;
  /** 3 はすぐ狙えて苦手にも効く、2 はどちらか、1 は手の届く範囲、0 は易しすぎるか難しすぎる */
  worth: 0 | 1 | 2 | 3;
}

export interface Gap {
  /** どのランプに対してか */
  lamp: TargetLamp;
  /** 半分の確率で取るのに足りない段数と、いちばんの原因。足りているときは null */
  bottleneck: { part: GapPart; steps: number } | null;
  /** この譜面をいちばん難しくしている苦手と、その段数 */
  drag: { axis: BmsRadarAxis; steps: number } | null;
}

export interface Catalog {
  charts: CatalogChart[];
  /** 半分の確率で CLEAR できる難しさの譜面の「濃いめ」の量。得意・不得意の分を足し引きしてある */
  capacity: Partial<Record<BmsRadarAxis, number | null>> | null;
  unit: string;
}

const LAMP: TargetLamp = 'CLEAR';
/** 1段の 0.1 に満たない差は、足りないとは言わない */
const MIN_GAP = 0.1;
/** 「狙える」見込みの幅 */
export const AIM = { min: 0.4, max: 0.75 } as const;
const DENSE = 1;

/** CLEAR の見込みから、最初に勧める難しさを決める */
export const strengthFor = (clear: number): Strength => (clear < 0.35 ? 'gentle' : clear <= 0.8 ? 'same' : 'hard');

const isKnown = (a: Ability): boolean => a.lamps[LAMP].overall.sd <= MAX_SD;

/** 比べる相手にするランプ。次に取るランプを見るが、フルコンボは力の差だけでは決まらないので EX-HARD まで */
function goalLamp(ability: Ability, open: TargetLamp | undefined): TargetLamp {
  const lamp = open === undefined || open === 'FULL COMBO' ? 'EX-HARD' : open;
  return ability.lamps[lamp].overall.sd <= MAX_SD ? lamp : LAMP;
}

/** そのランプを半分の確率で取るのに足りない段数と、そのいちばんの原因 */
export function gapOf(domain: Domain, ability: Ability, { difficulty, traits }: Candidate['features'], lamp: TargetLamp = LAMP, chart = ''): Gap {
  const { overall, traits: skill } = ability.lamps[lamp];
  const steps = (delta: number) => RULERS[domain].steps(delta, overall.value);
  const cost = (axis: BmsRadarAxis) => (traits ? -skill[axis].value * traits[axis] : 0);
  const base = difficulty - overall.value;
  const total = base + BMS_RADAR_AXES.reduce((s, a) => s + cost(a), 0) - (ability.chartOffsets.get(chart) ?? 0);
  // 傾向は、不得意だと言えるだけの記録があり、その譜面で濃いものだけを原因に挙げる
  const heavy = RULERS[domain].axes
    .filter((a) => traits !== null && traits[a] > 0 && traitConfidence(ability, a) >= CONFIDENT)
    .map((a) => ({ axis: a, steps: steps(cost(a)) }))
    .reduce<Gap['drag']>((a, b) => (b.steps >= MIN_GAP && b.steps > (a?.steps ?? 0) ? b : a), null);
  const short = steps(total) >= MIN_GAP;
  return { lamp, bottleneck: short ? { part: heavy && heavy.steps > steps(base) ? heavy.axis : 'overall', steps: steps(total) } : null, drag: heavy };
}

const KINDS: Record<string, ChartKind> = { ANOTHER: 'A', LEGGENDARIA: 'L' };
/** 曲名の後ろに付く、譜面の名前（[ANOTHER] など）を外す */
export const songTitle = (title: string): string => title.replace(/\s*[[(（【<][^\])）】>]*[\])）】>]\s*$/, '') || title;

const noteFeatures = (note: SongNote): Candidate['features'] => iidxFeatures(note.level, null);
const noteKey = (title: string, difficulty: string): string => `${titleKey(title)}|${difficulty}`;

export function buildCatalog(profile: Profile): Catalog {
  const { domain, ability, candidates, others = [] } = profile;
  const ruler = RULERS[domain];
  const known = isKnown(ability);
  const weak = known ? weakPoints(profile).map((p) => p.axis) : [];
  const notes = new Map(SONG_NOTES.map((n) => [noteKey(n.title, n.difficulty), n]));

  const toChart = (c: Candidate, ids: CatalogIds, title: string, kind: ChartKind | null, note?: SongNote): CatalogChart => {
    const { features, measured } = c;
    const { traits } = features;
    const open = openLamps(c)[0];
    const next = known && open ? { lamp: open, chance: c.chance[open] } : null;
    const clear = c.chance[LAMP];
    const hits = weak.filter((axis) => (traits?.[axis] ?? 0) >= DENSE && clear >= 0.2);
    const aim = next !== null && next.chance >= AIM.min && next.chance <= AIM.max;
    const bpm = measured?.bpm ?? note?.bpm ?? null;
    return {
      ids, md5: c.md5, title, artist: c.artist || (note?.artist ?? ''), aliases: note?.aliases ?? [], kind,
      level: features.levelLabel ?? `≒${ruler.label(features.difficulty)}`, difficulty: features.difficulty,
      radar: measured?.radar ?? null,
      tags: traits ? ruler.axes.filter((a) => traits[a] >= DENSE).sort((a, b) => traits[b] - traits[a]) : [],
      noteCount: measured?.noteCount ?? note?.noteCount ?? null,
      density: measured?.radar.NOTES === undefined ? null : radarAmount('NOTES', measured.radar.NOTES),
      peak: measured?.radar.PEAK === undefined ? null : radarAmount('PEAK', measured.radar.PEAK),
      bpm, sofran: measured?.radar.SOFRAN === undefined ? (bpm ? bpm.min !== bpm.max : null) : measured.radar.SOFRAN > 0,
      lamp: c.best, playCount: c.playCount, lastPlayedAt: c.lastPlayedAt, next,
      fit: known
        ? { clear, gap: gapOf(domain, ability, features, goalLamp(ability, open), c.key), weak: hits, strength: strengthFor(clear), worth: aim && hits.length > 0 ? 3 : aim || hits.length > 0 ? 2 : clear >= 0.2 && clear <= 0.9 ? 1 : 0 }
        : null,
    };
  };

  const charts: CatalogChart[] = [];
  if (domain === 'bms') {
    for (const c of candidates) {
      const hash = c.md5 || c.sha256;
      charts.push(toChart(c, { song: `bms:${titleKey(songTitle(c.title))}`, chart: hash, analysis: c.measured?.analysis ?? null }, c.title, null));
    }
  } else {
    for (const c of [...candidates, ...others]) {
      const cut = c.key.lastIndexOf('|');
      const [title, difficulty] = [c.key.slice(0, cut), c.key.slice(cut + 1)];
      // 選曲リストは ANOTHER と LEGGENDARIA だけを扱う
      const kind = KINDS[difficulty];
      if (!kind) continue;
      const key = noteKey(title, difficulty);
      const note = notes.get(key);
      notes.delete(key);
      const ids = { song: `iidx:${note?.songId ?? titleKey(title)}`, chart: note ? noteChartId(note) : `iidx:${titleKey(title)}:${difficulty}`, analysis: c.measured?.analysis ?? null };
      charts.push(toChart(c, ids, title, kind, note));
    }
    // 記録もレーダー値もない曲でも、曲メモがあれば出す
    for (const note of notes.values()) {
      const features = noteFeatures(note);
      const c: Candidate = {
        key: `${note.title}|${note.difficulty}`, md5: '', sha256: '', title: note.title, artist: note.artist, owned: false, features,
        best: 'NO PLAY', bestAt: null, bestBp: null, bestExScore: null, playCount: 0, lastPlayedAt: null, lastOption: null,
        chance: { EASY: 0, CLEAR: clearProbability(ability, LAMP, features), HARD: 0, 'EX-HARD': 0, 'FULL COMBO': 0 },
      };
      charts.push({ ...toChart(c, { song: `iidx:${note.songId}`, chart: noteChartId(note), analysis: `${hash64Hex(JSON.stringify(note))}@note` }, note.title, KINDS[note.difficulty], note), next: null });
    }
  }
  const { overall, traits } = ability.lamps[LAMP];
  const capacity = known ? Object.fromEntries(ruler.axes.map((a) => [a, ruler.typical(a, overall.value + traits[a].value)])) : null;
  return { charts, capacity, unit: ruler.unit(overall.value) };
}

export const noteOfChart = (chartId: string): SongNote | null => SONG_NOTES.find((n) => noteChartId(n) === chartId) ?? null;
