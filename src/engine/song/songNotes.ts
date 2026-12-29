import type { NoteUnit } from '../chartTraits';
import type { IidxDifficulty } from '../iidx/scoreCsv';
import type { Load } from './analyzeSong';
import type { Blueprint, Figures, Profile, Provenance, SpeedBand } from './blueprint';
import { trillBeats } from './drill';
import pilot from './pilotNotes.json' with { type: 'json' };
import type { Strength } from './scale';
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
  /** ほかの曲と比べるときの、曲全体の主役。区間ごとの主役は sections に書く */
  mainLoad: Load;
  /** ほかに目立つ要素。主な順 */
  tags: Load[];
  /** この曲を、毎回配置の変わる練習譜面で練習する意味 */
  practice?: string;
  sources: NoteSource[];
  sections: SectionNote[];
  /** 機械で解析したもの（docs/chart-criteria.md）だけが持つ、出どころと検証の記録 */
  analysis?: {
    /** 解析基準の版と、読み取りに使ったプログラムの版 */
    criteria: string;
    parser: string;
    /** 元データのハッシュ。データが変わったら、作り直す */
    hash: string;
    checkedOn: string;
    /** A は譜面データを実際に数えたもの */
    tier: 'A';
    /** 最初のノーツから最後のノーツまで（秒）と、1秒あたりのノーツ数（平均・1秒の窓での最大） */
    seconds: number;
    /** 皿の多い小節（4枚以上）の、曲全体での割合 */
    scratchBars: number;
    nps: { mean: number; peak: number };
    /**
     * 元の譜面と照らし合わせて、特徴も似すぎの検査も通った Seed。アプリの中には元の譜面がなく、その場では確かめられないので、
     * ドリルはこの中からだけ作る。engine が今の版と違えば、確かめ直すまで使わない。print は、同じ物ができることの確かめ用
     */
    engine: string;
    seeds: Record<Strength, number[]>;
    print: string;
    /** どの対象として入れたか */
    sets: string[];
  };
  /** 機械では決められず、人や解説の裏付けを待つ項目。ドリルは作れる */
  unconfirmed?: string[];
}

export interface NoteSource {
  /** 口述のように、ページのないものは空 */
  url: string;
  title: string;
  /** commentary は解説・コメント（主）、data は譜面情報（従） */
  kind: 'commentary' | 'data';
  /** full は本文を読んだ、digest は本文を読んだ人から要点を受け取った、excerpt は検索結果の抜粋だけ、unread は読めていない */
  read: 'full' | 'digest' | 'excerpt' | 'unread';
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
  /** 裏の16分（8分の間）を、1拍に何回叩くか。その平均の鍵数 */
  offPerBeat?: number;
  offSize?: number;
  /** 直前と同じ鍵を含む打鍵の割合 */
  repeat?: number;
  /** 押し方の種類の数の、打鍵の数に対する比。元の譜面は同じ形を何度も使うので、小さいほど読みやすい */
  shapes?: number;
  /** 同じ鍵を16分で続けて叩く、最大の回数 */
  closeMax?: number;
  cnRate?: number;
  microRate?: number;
}
const NUMBER_LABELS: Record<keyof SectionNumbers, string> = {
  bars: '長さ（小節）', bpm: 'BPM', bpmTo: '終わりの BPM', notesPerBeat: '1拍あたりのノーツ数', meanSize: '同時押しの平均', scratchPerBeat: '1拍あたりの皿', offPerBeat: '裏の16分の回数', offSize: '裏の16分の鍵数', repeat: '直前と同じ鍵の割合', shapes: '押し方の種類の割合', closeMax: '16分の連打の上限', cnRate: 'CN の割合', microRate: 'ズレの割合',
};
const REQUIRED = ['bars', 'bpm', 'notesPerBeat', 'meanSize', 'scratchPerBeat'] as const;

export interface SectionNote {
  /** hard は難所、sustained は休みなく続く所、rest は解説が「回復・休憩」とした所。rest は決してドリルに入れない */
  role: 'hard' | 'sustained' | 'rest';
  where: string;
  /** 何が、なぜ難しいか。自分の言葉で書く */
  why: string;
  loads: Load[];
  /** そのうち主役。1つとは限らない。難しさの段階は、先頭の要素を守る */
  main: Load[];
  patterns: Partial<Record<Extract<NoteUnit, 'stairs' | 'trill' | 'jack' | 'axis' | 'randa' | 'chord'>, Amount>>;
  /** 速さが動き続けるか */
  trend?: 'up' | 'down';
  /** リズムの構造。鍵の番号や叩く位置は書かない */
  figures?: Figures;
  /**
   * 速さが動き続ける区間の、速度帯ごとの中身。to はその帯に入る BPM の限り。1小節の中の位置は書かない。
   * jack は、同じ鍵を16分以下で続けて叩く所があるか（「縦連は BPM170 まで」のような、成分の上限）
   */
  bands?: { to: number; bars: number; notesPerBeat: number; meanSize: number; scratchPerBeat: number; jack: boolean }[];
  /** 区間の前と後ろの空白（拍）。0 は、休みなくつながっていること */
  gaps?: { before: number; after: number };
  /** 根拠にした出所の番号（sources の並び） */
  evidence: number[];
  numbers: Partial<SectionNumbers>;
  /** 譜面データを機械で数えた特徴。あれば numbers より優先する。鍵の番号も時刻も含まない */
  measured?: Profile & { load: number };
  /** 数値の出どころ。measured は、手元の校正用データから測った候補を、人が承認したもの */
  numbersFrom?: 'commentary' | 'measured';
}

/** 解説だけでは決まらず、確かめてもらう項目 */
export interface Pending {
  section: number;
  where: string;
  items: string[];
}

export function pendingOf(note: SongNote): Pending[] {
  return note.sections.flatMap((s, i) => {
    if (s.role === 'rest' || s.measured) return [];
    const needed: (keyof SectionNumbers)[] = [...REQUIRED];
    if (s.trend) needed.push('bpmTo');
    if (s.loads.includes('cn')) needed.push('cnRate');
    if (s.loads.includes('delay')) needed.push('microRate');
    const items = needed.filter((k) => s.numbers[k] === undefined).map((k) => NUMBER_LABELS[k]);
    if (s.trend && !s.bands) items.push('速度帯ごとの中身（どの成分が、どの BPM まで出るか）');
    if (s.trend && !s.gaps) items.push('前後の空白の有無');
    // 抜粋しか読めていない根拠だけで立てた区間は、区間そのものが確かではない
    if (s.evidence.every((e) => !['full', 'digest'].includes(note.sources[e].read))) items.push('この区間が本当にあるか（解説の本文を読めていない）');
    return items.length > 0 ? [{ section: i, where: s.where, items }] : [];
  });
}

const MOST_KEYS = 5;
/**
 * 平均の鍵数から、同時押しの割合を決める（二項分布、5つまで）。
 * ☆11・☆12 の 710 区間で比べると、実際の割合とのずれは平均 10%。1つ増えるごとに同じ比で減る形（17%）より近い。
 */
export function sizesOf(mean: number): number[] {
  const n = MOST_KEYS - 1;
  const p = Math.min(1, Math.max(0, (mean - 1) / n));
  let ways = 1;
  return Array.from({ length: 7 }, (_, k) => {
    if (k > n) return 0;
    if (k > 0) ways = (ways * (n - k + 1)) / k;
    return ways * p ** k * (1 - p) ** (n - k);
  });
}

const bandsOf = ({ bands, numbers }: SectionNote & { numbers: SectionNumbers }): SpeedBand[] | undefined =>
  bands?.map((b) => ({ to: b.to / numbers.bpm, bars: b.bars, onsets: Math.min(4, (b.notesPerBeat - b.scratchPerBeat) / b.meanSize), scratch: b.scratchPerBeat, sizes: sizesOf(b.meanSize), jack: b.jack }));

const share = (s: SectionNote, unit: keyof SectionNote['patterns']) => (s.patterns[unit] ? SHARES[s.patterns[unit]] : 0);
const ratioOf = (v: number) => [{ count: Math.floor(v), share: 1 - (v % 1) }, { count: Math.floor(v) + 1, share: v % 1 }].filter((x) => x.share > 0.001);

/** 区間のメモを、合成に使う形にする。曲ごとの数値は numbers だけから取り、残りはどの曲にも同じ「ふつう」を使う */
export function profileOfNote(note: SectionNote & { numbers: SectionNumbers }): Profile {
  if (note.measured) return note.measured;
  // 帯があれば、区間の平均は帯から決める
  const mean = (key: 'notesPerBeat' | 'meanSize' | 'scratchPerBeat') => note.bands!.reduce((sum, b) => sum + b[key] * b.bars, 0) / note.bands!.reduce((sum, b) => sum + b.bars, 0);
  const s = note.bands ? { ...note, numbers: { ...note.numbers, notesPerBeat: mean('notesPerBeat'), meanSize: mean('meanSize'), scratchPerBeat: mean('scratchPerBeat') } } : note;
  const bands = bandsOf(note);
  const { bars, bpm, bpmTo, notesPerBeat, meanSize, scratchPerBeat, offPerBeat, offSize = 1, cnRate = 0, microRate = 0 } = s.numbers;
  const beatMs = 60_000 / bpm;
  const roll = s.figures?.movingTrill;
  const all = Math.max(0.25, (notesPerBeat - scratchPerBeat) / meanSize);
  // 移っていくトリルは別に置くので、残りの拍の打鍵の数を求める
  const onsets = roll ? Math.max(0.25, (all * bars * 4 - roll.hits * roll.moves) / (bars * 4 - trillBeats(roll))) : all;
  const gridOf = (count: number) => [2, 4, 6, 8, 12].find((g) => count <= g) ?? 12;
  // 8分の位置と裏の16分は、押す数がはっきり違う（裏は1鍵のことが多い）ので、分かっていれば分けて決める
  const split = offPerBeat === undefined ? null : { on: Math.min(2, Math.max(0.25, onsets - offPerBeat)), off: Math.min(2, offPerBeat) };
  const onSize = split && Math.max(1, (notesPerBeat - scratchPerBeat - split.off * offSize) / split.on);
  const offs = split && sizesOf(offSize);
  const sizes = split ? sizesOf(onSize!).map((v, k) => (v * split.on + offs![k] * split.off) / (split.on + split.off)) : sizesOf(meanSize);
  // 縦連の量の言葉は、縦連の出る帯の中だけの話
  const within = bands ? bands.reduce((sum, b) => sum + (b.jack ? b.bars : 0), 0) / bars : 1;
  const [jack, axis, trill, stairs] = [share(s, 'jack') * within, share(s, 'axis'), share(s, 'trill'), share(s, 'stairs')];
  const steps = bpmTo === undefined ? 0 : Math.min(bars * 4 - 1, Math.max(3, Math.round(Math.abs(bpmTo - bpm) / 10)));
  return {
    notesPerBeat, sizes, ...(offs ? { offSizes: offs } : {}),
    rhythms: split
      ? ratioOf(split.on).flatMap((on) => ratioOf(split.off).map((off) => ({ grid: 4, count: on.count + off.count, share: on.share * off.share, off: off.count })))
      : ratioOf(onsets).map(({ count, share: of }) => ({ grid: gridOf(count), count, share: of })),
    onBeat: 0.95,
    // 同じ鍵へ戻る割合は、押す数で決まる分（同じ 710 区間の中央値に合わせた線）に、縦連・軸・トリルの分を足す
    repeat: s.numbers.repeat ?? 0.13 * (meanSize - 1) + jack / 2, alternate: Math.min(0.9, 0.13 + 0.37 * (meanSize - 1) + axis / 3 + trill / 2),
    units: Object.fromEntries((Object.keys(s.patterns) as (keyof SectionNote['patterns'])[]).filter((u) => u !== 'stairs').map((u) => [u, u === 'jack' ? jack : share(s, u)])),
    // 同じ鍵が 230ms より詰まると、軸ではなく縦連になる
    axisBeats: axis > 0 ? ([0.5, 1, 2].find((b) => b * beatMs >= 230) ?? 2) : 0, // 軸は、同じ鍵が続いて初めて軸になる
    jackMax: axis > 0 ? 16 : jack > 0 ? 4 : 2, jackMs: beatMs / (jack > 0 ? 4 : 2),
    scratch: { perBeat: ratioOf(scratchPerBeat), withKeys: 0.5, minMs: Math.min(1000, beatMs / Math.max(1, Math.ceil(scratchPerBeat))) },
    cn: { rate: cnRate, beats: cnRate > 0 ? [{ length: 1, share: 1 }] : [], maxHeld: cnRate > 0 ? 2 : 0 },
    micro: { rate: microRate, gapsMs: microRate > 0 ? [10, 20, 35] : [] },
    left: 0.5, ...(s.numbers.shapes === undefined ? {} : { shapes: s.numbers.shapes }), ...(s.numbers.closeMax === undefined ? {} : { closeMax: s.numbers.closeMax }),
    tempo: { bpm, ratios: Array.from({ length: steps }, (_, i) => 1 + ((bpmTo! / bpm - 1) * (i + 1)) / steps), trend: s.trend ?? 'mixed', stops: 0 },
    ...(bands ? { bands } : {}), ...(s.gaps ? { gaps: s.gaps } : {}),
    ...(s.figures || stairs > 0 || axis > 0 ? { figures: { ...s.figures, ...(stairs > 0 ? { climb: stairs } : {}), ...(axis > 0 ? { anchor: axis / 2 } : {}) } } : {}),
  };
}

const provenanceOf = (note: SongNote): Provenance => ({
  obtained: note.analysis ? 'measured' : 'commentary', note: note.sources.filter((s) => s.read !== 'unread').map((s) => s.url || s.title).join(' '),
  license: 'own-summary', analysis: 'any', output: { save: true, distribute: true },
});

/** この曲メモで使ってよい Seed。解説から書いたものは null（好きな Seed で作れる） */
export const seedsOfNote = ({ analysis }: SongNote): Record<Strength, number[]> | null =>
  analysis ? (analysis.engine === SONG_ENGINE_VERSION ? analysis.seeds : { gentle: [], same: [], hard: [] }) : null;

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
    overall: { seconds: 0, density: 0, peak: Math.round(Math.max(...profiles.map(density))), shape: '', mainLoad: note.mainLoad, ...(note.analysis ? { scratchBars: note.analysis.scratchBars } : {}) },
    blocks: [],
    hard: ready.map(({ s, i }, k) => ({
      ...profiles[k], bars: s.numbers.bars, position: i / Math.max(1, note.sections.length - 1), reasons: s.loads,
      main: s.main[0], score: density(profiles[k]), load: s.measured?.load ?? 0, flow: new Array<number>(s.numbers.bars).fill(1),
    })),
  };
}

const WRITTEN: readonly SongNote[] = [
  {
    songId: 'mei', title: '冥', artist: 'Amuro vs Killer', aliases: ['めい', 'mei'],
    difficulty: 'ANOTHER', level: 12, noteCount: 2000, bpm: { min: 66, max: 200 },
    mainLoad: 'sofran', tags: ['density', 'jack', 'chord'],
    practice: '正規の配置で繰り返すと癖がつきやすく、正規では触らないよう勧める声が多い。ここで作る譜面は毎回配置が変わるので、癖をつけずに、階段・縦連・加速だけを練習できる。',
    sources: [
      { url: 'https://w.atwiki.jp/bemani2sp/pages/53.html', title: 'beatmania IIDX SP攻略 @ wiki「冥」', kind: 'commentary', read: 'digest', checkedOn: '2026-12-28' },
      { url: 'https://dic.nicovideo.jp/a/%E5%86%A5', title: 'ニコニコ大百科「冥」', kind: 'commentary', read: 'full', checkedOn: '2026-12-28' },
      { url: 'https://w.atwiki.jp/bemani2sp11/pages/19.html', title: '☆12 難易度表の属性欄', kind: 'data', read: 'full', checkedOn: '2026-12-26' },
      { url: '', title: 'プレイヤーの所見（口述）', kind: 'commentary', read: 'digest', checkedOn: '2026-12-29' },
    ],
    sections: [
      {
        role: 'hard', where: '前半', why: 'BPM200 で、密度の高い階段にトリルと乱打が混じり、乱打には2連までの微縦連もある。後の区間とは求められる力が違う',
        loads: ['density', 'jack'], main: ['density'], patterns: { stairs: 'main', randa: 'some', trill: 'little' },
        figures: { bursts: { hits: 2, times: 2, step: 0.25 } }, evidence: [0, 2, 3],
        numbers: { bars: 8, bpm: 200, notesPerBeat: 5.2, meanSize: 1.74, scratchPerBeat: 0.09, offPerBeat: 1.19, offSize: 1.11, repeat: 0.16, shapes: 0.34, closeMax: 2 }, numbersFrom: 'measured',
      },
      {
        role: 'hard', where: '中盤（BPM100 から 200 への加速）', why: '曲でいちばんの難所。2つの鍵が単純なリズムの縦連を繰り返し、BPM が10ずつ上がるにつれて、横への認識が追いつかなくなる。縦連は BPM170 あたりまでで、その先は乱打と皿。加速しきった所に32分もある。前後に空白がない',
        loads: ['sofran', 'jack', 'density', 'scratch'], main: ['sofran', 'jack'], patterns: { randa: 'main', jack: 'some' }, trend: 'up',
        figures: { ostinato: { hits: [9, 6], pairs: [3, 1], run: 3, share: 0.5, exceptions: 1 } }, evidence: [0, 1, 2, 3],
        // 始まりの100は反復なしの16分、110から縦連。最後の2つの帯は、実測（8.2 と 9.1）より薄い（濃すぎるという試遊の所見に合わせた）
        bands: [
          { to: 100, bars: 4, notesPerBeat: 6.55, meanSize: 1.64, scratchPerBeat: 0.06, jack: false },
          { to: 140, bars: 4, notesPerBeat: 7, meanSize: 1.69, scratchPerBeat: 0.25, jack: true },
          { to: 170, bars: 3, notesPerBeat: 7.5, meanSize: 1.75, scratchPerBeat: 0.5, jack: true },
          { to: 200, bars: 4, notesPerBeat: 7.5, meanSize: 1.75, scratchPerBeat: 0.5, jack: false },
        ],
        gaps: { before: 0, after: 0 },
        numbers: { bars: 15, bpm: 100, bpmTo: 200, notesPerBeat: 7.7, meanSize: 1.69, scratchPerBeat: 0.47, shapes: 0.11, closeMax: 3 }, numbersFrom: 'measured',
      },
      { role: 'rest', where: '加速の直後', why: 'ゲージを大きく回復できるとされる', loads: [], main: [], patterns: {}, evidence: [0], numbers: {} },
      {
        role: 'hard', where: '後半', why: '8分の厚い同時押しと階段が主体で、軸も押し続ける。3連の縦連が2回入る（ラスト直前の3連打とは別）。中盤より弱いだけで、易しくはない',
        loads: ['jack', 'chord', 'density'], main: ['jack', 'chord'], patterns: { axis: 'main', stairs: 'main', chord: 'some' },
        figures: { bursts: { hits: 3, times: 2, step: 0.5 } }, evidence: [0, 3],
        // 実測は 5.65 と 2.25。軸を等間隔に置くぶん元より重く出るので、負荷が元と同じになるところまで下げた（後半が難しすぎるという試遊の所見）
        numbers: { bars: 6, bpm: 200, notesPerBeat: 5.2, meanSize: 2.1, scratchPerBeat: 0.08, offPerBeat: 0.42, offSize: 1.05, repeat: 0.31, shapes: 0.45, closeMax: 1 }, numbersFrom: 'measured',
      },
      {
        role: 'hard', where: 'ラスト直前', why: '同時押しの中に、16分の3連打が2回ある。3連打の真ん中を捨て、8分で押す人が多い',
        loads: ['jack', 'chord'], main: ['jack', 'chord'], patterns: { chord: 'main', stairs: 'main', jack: 'little' }, figures: { bursts: { hits: 3, times: 2, step: 0.25 } }, evidence: [0],
        numbers: { bars: 2, bpm: 200, notesPerBeat: 6.2, meanSize: 2.3, scratchPerBeat: 0, offPerBeat: 0.7, offSize: 1, repeat: 0.45, shapes: 0.7, closeMax: 3 }, numbersFrom: 'measured',
      },
    ],
  },
  {
    songId: 'the-limbo', title: 'The Limbo', artist: 'STN', aliases: ['limbo', 'リンボ'],
    difficulty: 'LEGGENDARIA', level: 12, noteCount: 2190, bpm: { min: 200, max: 200 },
    mainLoad: 'density', tags: ['scratch', 'chord'],
    practice: '皿のリズムと、移っていくトリルと、ラストの乱打は、求められる力がそれぞれ違う。毎回配置の変わる譜面で、休憩を挟まずに、難所だけを続けて練習できる。',
    sources: [
      { url: '', title: 'プレイヤーの解説（口述）', kind: 'commentary', read: 'digest', checkedOn: '2026-12-29' },
      { url: 'https://remywiki.com/The_Limbo', title: 'RemyWiki「The Limbo」（曲の情報だけ）', kind: 'data', read: 'excerpt', checkedOn: '2026-12-28' },
      { url: 'https://w.atwiki.jp/bemani2sp11/pages/19.html', title: '☆12 難易度表の属性欄', kind: 'data', read: 'full', checkedOn: '2026-12-26' },
    ],
    sections: [
      {
        role: 'hard', where: '前半', why: '8分が主体で、16分も多い。そこに、間を空けた3枚の小節と、細かい3枚を含む7枚の小節が交互に来る、特徴的なリズムの皿が絡む',
        loads: ['scratch', 'density', 'chord'], main: ['scratch', 'density'], patterns: { randa: 'some' },
        figures: { scratchCycle: { bars: [[6, 6], [1, 1, 4, 2, 2, 2]], share: 0.5 } }, evidence: [0, 2],
        numbers: { bars: 12, bpm: 200, notesPerBeat: 7.2, meanSize: 2.21, scratchPerBeat: 0.69, offPerBeat: 0.98, offSize: 1, repeat: 0.18 }, numbersFrom: 'measured',
      },
      {
        role: 'hard', where: '32分のトリル', why: '前半の終わりに、32分のトリルが、4打ごとに隣の鍵へ移りながら続く。指の組を替え続けなければならない',
        loads: ['density'], main: ['density'], patterns: { trill: 'some' },
        figures: { movingTrill: { hits: 4, moves: 4, step: 0.125, apart: [1, 3] } }, evidence: [0],
        numbers: { bars: 2, bpm: 200, notesPerBeat: 7.65, meanSize: 1.31, scratchPerBeat: 0.89, repeat: 0 }, numbersFrom: 'measured',
      },
      { role: 'rest', where: 'ブレイク', why: '単発だけの休憩が、しばらく続く', loads: [], main: [], patterns: {}, evidence: [0], numbers: {} },
      {
        role: 'hard', where: 'ラスト', why: '高密度の16分の重い乱打が、曲の終わりまで続く。主役は乱打で、階段は本当の最後に24分が1回あるだけ',
        loads: ['density'], main: ['density'], patterns: { randa: 'main' }, figures: { closingStairs: { hits: 6, step: 1 / 6 } }, evidence: [0, 2],
        numbers: { bars: 12, bpm: 200, notesPerBeat: 8.15, meanSize: 2.02, scratchPerBeat: 0.08, offPerBeat: 2, offSize: 1.58, repeat: 0 }, numbersFrom: 'measured',
      },
    ],
  },
  {
    songId: 'cadenza', title: 'CADENZA', artist: '', aliases: ['カデンツァ'],
    difficulty: 'ANOTHER', level: 12, noteCount: 2357, bpm: { min: 160, max: 160 },
    mainLoad: 'scratch', tags: ['density'],
    practice: '難しいのは1か所の配置ではなく、皿と乱打が休みなく続くこと。毎回配置の変わる譜面で、譜面を覚えずに、続けて押す力だけを練習できる。',
    sources: [
      { url: '', title: 'プレイヤーの解説（口述）', kind: 'commentary', read: 'digest', checkedOn: '2026-12-29' },
      { url: 'https://w.atwiki.jp/bemani2sp11/pages/19.html', title: '☆12 難易度表の属性欄', kind: 'data', read: 'full', checkedOn: '2026-12-26' },
    ],
    sections: [
      {
        role: 'hard', where: '中盤のジャリ', why: '16分と8分の混じった細かい皿（ジャリ）が、小節を埋めて続く。鍵盤は8分くらいに薄く、皿そのものが主役になる。後半にも、もう一度出てくる',
        loads: ['scratch'], main: ['scratch'], patterns: { randa: 'some' },
        figures: { scratchCycle: { bars: [[4, 2, 2, 1, 1, 1, 1, 2], [2, 2, 2, 1, 1, 1, 1, 1, 1]], share: 1 } }, evidence: [0, 1],
        numbers: { bars: 8, bpm: 160, notesPerBeat: 5.75, meanSize: 1.45, scratchPerBeat: 2.35, offPerBeat: 0.55, offSize: 1.1, repeat: 0.1, shapes: 0.35, closeMax: 1 }, numbersFrom: 'measured',
      },
      {
        role: 'sustained', where: '中盤（ジャリの後）', why: 'ジャリからそのまま、階段の混じる乱打へつながる（RANDOM をかけると崩れるので見落とされやすい）。8分や付点の皿も入り、休める所がない',
        loads: ['density', 'scratch'], main: ['density', 'scratch'], patterns: { randa: 'main', stairs: 'main' },
        figures: { steady: 0.6 }, evidence: [0, 1],
        numbers: { bars: 10, bpm: 160, notesPerBeat: 6.4, meanSize: 1.55, scratchPerBeat: 0.65, offPerBeat: 1.8, offSize: 1.41, repeat: 0.04, shapes: 0.2, closeMax: 2 }, numbersFrom: 'measured',
      },
      {
        role: 'sustained', where: '後半（乱打の持続）', why: '16分の乱打に階段と皿が混じりながら、薄くなる所がないまま続く。回復できず、少しずつ削られる',
        loads: ['density', 'scratch'], main: ['density', 'scratch'], patterns: { randa: 'main', stairs: 'main' },
        figures: { steady: 0.7 }, evidence: [0, 1],
        numbers: { bars: 16, bpm: 160, notesPerBeat: 8.05, meanSize: 1.99, scratchPerBeat: 0.24, offPerBeat: 1.89, offSize: 1.69, repeat: 0, shapes: 0.2, closeMax: 1 }, numbersFrom: 'measured',
      },
    ],
  },
];

/** 解説から書いたものが先。同じ譜面が両方にあれば、書いたほうを使う */
export const SONG_NOTES: readonly SongNote[] = [
  ...WRITTEN,
  ...(pilot as unknown as SongNote[]).filter((p) => !WRITTEN.some((w) => noteChartId(w) === noteChartId(p))),
];
