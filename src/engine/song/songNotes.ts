import type { NoteUnit } from '../chartTraits';
import type { IidxDifficulty } from '../iidx/scoreCsv';
import type { Load } from './analyzeSong';
import type { Blueprint, Profile, Provenance } from './blueprint';
import { SONG_ENGINE_VERSION } from './steps';

/**
 * 譜面を持てない曲（IIDX）の特徴を、人の解説から書き起こしたもの。書き方の手順は docs/song-notes.md。
 * 主は解説、譜面情報（BPM・ノーツ数など）は従。配置は書かない。解説の文章は写さず、要約だけを書く。
 */
export interface SongNote {
  songId: string;
  title: string;
  artist: string;
  aliases: string[];
  difficulty: Extract<IidxDifficulty, 'ANOTHER' | 'LEGGENDARIA'>;
  level: number;
  noteCount: number;
  bpm: { min: number; max: number };
  mainLoad: Load;
  /** ほかに目立つ要素。主な順 */
  tags: Load[];
  sources: NoteSource[];
  sections: SectionNote[];
}

export interface NoteSource {
  url: string;
  title: string;
  /** commentary は解説・コメント（主）、data は譜面情報（従） */
  kind: 'commentary' | 'data';
  /** full は本文を読んだ、excerpt は検索結果の抜粋だけ、unread は読めていない */
  read: 'full' | 'excerpt' | 'unread';
  checkedOn: string;
}

/** 解説に出る量の言葉。main は「主体・ずっと」、some は「混じる・絡む」、little は「少し・たまに」 */
export type Amount = 'main' | 'some' | 'little';
const SHARES: Record<Amount, number> = { main: 0.5, some: 0.25, little: 0.1 };

/** 解説からは決まらないことが多い数値。分からなければ書かない（推測で埋めない） */
export interface SectionNumbers {
  bars: number;
  bpm: number;
  /** 加速・減速し続ける所の、終わりの BPM */
  bpmTo?: number;
  notesPerBeat: number;
  /** 1回に押す鍵の数の平均（皿を除く） */
  meanSize: number;
  scratchPerBeat: number;
  cnRate?: number;
  microRate?: number;
}
const NUMBER_LABELS: Record<keyof SectionNumbers, string> = {
  bars: '長さ（小節）', bpm: 'BPM', bpmTo: '終わりの BPM', notesPerBeat: '1拍あたりのノーツ数', meanSize: '同時押しの平均', scratchPerBeat: '1拍あたりの皿', cnRate: 'CN の割合', microRate: 'ズレの割合',
};
const REQUIRED = ['bars', 'bpm', 'notesPerBeat', 'meanSize', 'scratchPerBeat'] as const;

export interface SectionNote {
  /** hard は難所、sustained は休みなく続く所、rest は解説が「回復・休憩」とした所。rest は決してドリルに入れない */
  role: 'hard' | 'sustained' | 'rest';
  where: string;
  /** 何が、なぜ難しいか。自分の言葉で書く */
  why: string;
  loads: Load[];
  patterns: Partial<Record<Extract<NoteUnit, 'stairs' | 'trill' | 'jack' | 'axis' | 'randa' | 'chord'>, Amount>>;
  /** 速さが動き続けるか */
  trend?: 'up' | 'down';
  /** 根拠にした出所の番号（sources の並び） */
  evidence: number[];
  numbers: Partial<SectionNumbers>;
}

/** 解説だけでは決まらず、確かめてもらう項目 */
export interface Pending {
  section: number;
  where: string;
  items: string[];
}

export function pendingOf(note: SongNote): Pending[] {
  return note.sections.flatMap((s, i) => {
    if (s.role === 'rest') return [];
    const needed: (keyof SectionNumbers)[] = [...REQUIRED];
    if (s.trend) needed.push('bpmTo');
    if (s.loads.includes('cn')) needed.push('cnRate');
    if (s.loads.includes('delay')) needed.push('microRate');
    const items = needed.filter((k) => s.numbers[k] === undefined).map((k) => NUMBER_LABELS[k]);
    // 抜粋しか読めていない根拠だけで立てた区間は、区間そのものが確かではない
    if (s.evidence.every((e) => note.sources[e].read !== 'full')) items.push('この区間が本当にあるか（解説の本文を読めていない）');
    return items.length > 0 ? [{ section: i, where: s.where, items }] : [];
  });
}

/** 平均の鍵数から、同時押しの割合を決める。1つ増えるごとに同じ比で減る形にする */
export function sizesOf(mean: number): number[] {
  let [low, high] = [0, 3];
  const spread = (r: number) => {
    const raw = Array.from({ length: 7 }, (_, i) => r ** i);
    const total = raw.reduce((a, b) => a + b, 0);
    return raw.map((v) => v / total);
  };
  for (let i = 0; i < 40; i++) {
    const mid = (low + high) / 2;
    if (spread(mid).reduce((s, v, k) => s + v * (k + 1), 0) < mean) low = mid;
    else high = mid;
  }
  return spread(low);
}

const share = (s: SectionNote, unit: keyof SectionNote['patterns']) => (s.patterns[unit] ? SHARES[s.patterns[unit]] : 0);
const ratioOf = (v: number) => [{ count: Math.floor(v), share: 1 - (v % 1) }, { count: Math.floor(v) + 1, share: v % 1 }].filter((x) => x.share > 0.001);

/** 区間のメモを、合成に使う形にする。曲ごとの数値は numbers だけから取り、残りはどの曲にも同じ「ふつう」を使う */
export function profileOfNote(s: SectionNote & { numbers: SectionNumbers }): Profile {
  const { bars, bpm, bpmTo, notesPerBeat, meanSize, scratchPerBeat, cnRate = 0, microRate = 0 } = s.numbers;
  const beatMs = 60_000 / bpm;
  const onsets = Math.max(0.25, (notesPerBeat - scratchPerBeat) / meanSize);
  const grid = [2, 4, 6, 8, 12].find((g) => onsets <= g) ?? 12;
  const [jack, axis, trill] = [share(s, 'jack'), share(s, 'axis'), share(s, 'trill')];
  const steps = bpmTo === undefined ? 0 : Math.min(bars * 4 - 1, Math.max(3, Math.round(Math.abs(bpmTo - bpm) / 10)));
  return {
    notesPerBeat, sizes: sizesOf(meanSize),
    rhythms: ratioOf(onsets).map(({ count, share: of }) => ({ grid, count, share: of })),
    onBeat: 0.9, repeat: 0.05 + jack / 2, alternate: 0.25 + axis / 2 + trill / 2,
    units: Object.fromEntries((Object.keys(s.patterns) as (keyof SectionNote['patterns'])[]).map((u) => [u, share(s, u)])),
    axisBeats: axis > 0 ? 0.5 : 0, jackMax: jack > 0 ? 4 : 2, jackMs: beatMs / (jack > 0 ? 4 : 2),
    scratch: { perBeat: ratioOf(scratchPerBeat), withKeys: 0.5, minMs: Math.min(1000, beatMs / Math.max(1, Math.ceil(scratchPerBeat))) },
    cn: { rate: cnRate, beats: cnRate > 0 ? [{ length: 1, share: 1 }] : [], maxHeld: cnRate > 0 ? 2 : 0 },
    micro: { rate: microRate, gapsMs: microRate > 0 ? [10, 20, 35] : [] },
    left: 0.5,
    tempo: { bpm, ratios: Array.from({ length: steps }, (_, i) => 1 + ((bpmTo! / bpm - 1) * (i + 1)) / steps), trend: s.trend ?? 'mixed', stops: 0 },
  };
}

const provenanceOf = (note: SongNote): Provenance => ({
  obtained: 'commentary', note: note.sources.filter((s) => s.read !== 'unread').map((s) => s.url).join(' '),
  license: 'own-summary', analysis: 'any', output: { save: true, distribute: true },
});

export const noteChartId = (note: Pick<SongNote, 'songId' | 'difficulty'>): string => `iidx:${note.songId}:${note.difficulty}`;

/** 数値がそろった難所だけで Blueprint を作る。1つもそろわなければ null */
export function blueprintOfNote(note: SongNote): Blueprint | null {
  const waiting = new Set(pendingOf(note).map((p) => p.section));
  const ready = note.sections.flatMap((s, i) => (s.role === 'rest' || waiting.has(i) ? [] : [{ s: s as SectionNote & { numbers: SectionNumbers }, i }]));
  if (ready.length === 0) return null;
  const profiles = ready.map(({ s }) => profileOfNote(s));
  const density = (p: Profile) => (p.notesPerBeat * p.tempo.bpm * Math.max(1, p.tempo.ratios.at(-1) ?? 1)) / 60;
  return {
    format: 'song-blueprint', version: 1, engine: SONG_ENGINE_VERSION,
    chart: { songId: note.songId, chartId: noteChartId(note), title: `${note.title} [${note.difficulty === 'ANOTHER' ? 'A' : 'L'}]`, artist: note.artist, level: `☆${note.level}` },
    provenance: provenanceOf(note),
    overall: { seconds: 0, density: 0, peak: Math.round(Math.max(...profiles.map(density))), shape: '', mainLoad: note.mainLoad },
    blocks: [],
    hard: ready.map(({ s, i }, k) => ({
      ...profiles[k], bars: s.numbers.bars, position: i / Math.max(1, note.sections.length - 1), reasons: s.loads,
      score: density(profiles[k]), load: density(profiles[k]), flow: new Array<number>(s.numbers.bars).fill(1),
    })),
  };
}

export const SONG_NOTES: readonly SongNote[] = [
  {
    songId: 'mei', title: '冥', artist: 'Amuro vs Killer', aliases: ['めい', 'mei'],
    difficulty: 'ANOTHER', level: 12, noteCount: 2000, bpm: { min: 66, max: 200 },
    mainLoad: 'sofran', tags: ['density', 'scratch'],
    sources: [
      { url: 'https://dic.nicovideo.jp/a/%E5%86%A5', title: 'ニコニコ大百科「冥」', kind: 'commentary', read: 'full', checkedOn: '2026-12-28' },
      { url: 'https://w.atwiki.jp/bemani2sp11/pages/19.html', title: '☆12 難易度表の属性欄', kind: 'data', read: 'full', checkedOn: '2026-12-26' },
      { url: 'https://w.atwiki.jp/aniwotawiki/pages/25648.html', title: 'アニヲタWiki(仮)「冥(beatmaniaIIDX)」', kind: 'commentary', read: 'excerpt', checkedOn: '2026-12-28' },
      { url: 'https://w.atwiki.jp/bemani2sp/pages/53.html', title: 'beatmania IIDX SP攻略 @ wiki「冥」', kind: 'commentary', read: 'unread', checkedOn: '2026-12-28' },
    ],
    sections: [
      { role: 'hard', where: '前半', why: '密度の高い階段に乱打が混じる。段位と HARD では、ここを取れるかが鍵とされる', loads: ['density'], patterns: { stairs: 'main', randa: 'some' }, evidence: [2], numbers: {} },
      { role: 'hard', where: '中盤（低速から加速する所）', why: '低速から少しずつ速くなる。密度が高いうえに皿と縦連も入り、曲でいちばんの難所とされる', loads: ['sofran', 'density', 'scratch', 'jack'], patterns: { randa: 'main', jack: 'some' }, trend: 'up', evidence: [0, 1, 2], numbers: {} },
      { role: 'rest', where: '加速が終わった後', why: 'ゲージを回復できるとされる', loads: [], patterns: {}, evidence: [2], numbers: {} },
    ],
  },
];
