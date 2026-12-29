// 解析基準（docs/chart-criteria.md）に沿って、手元の校正用データから曲メモを作る。出力は統計だけで、譜面は含まない。
// 使い方: songPilot.ts <対象の一覧.json> <校正用データのフォルダ> <出力.json> [何番目か/いくつに分けるか]
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import type { BmsChartData } from '../../src/engine/bms/bmsChart';
import { LOADS, LOAD_LABELS, analyzeSong, loadIn } from '../../src/engine/song/analyzeSong';
import type { HardSection, Load, SongAnalysis } from '../../src/engine/song/analyzeSong';
import { busyShare, profileOf } from '../../src/engine/song/blueprint';
import type { Profile } from '../../src/engine/song/blueprint';
import { mixOf } from '../../src/engine/song/mix';
import { STRENGTHS } from '../../src/engine/song/scale';
import type { Strength } from '../../src/engine/song/scale';
import { SONG_NOTES, blueprintOfNote } from '../../src/engine/song/songNotes';
import type { SectionNote, SongNote } from '../../src/engine/song/songNotes';
import { checkSimilarity, compareRegions } from '../../src/engine/song/similarity';
import { drillPrint, practiceFor } from '../../src/engine/song/songPractice';
import { SONG_ENGINE_VERSION, climbShare, clockOf, popcount, stepsOf, within } from '../../src/engine/song/steps';

interface Target { tag: string; ver: string | number; diff: 'SPA' | 'SPL'; title: string; artist: string; sets: string[]; notes?: number[]; attr?: string; wikiTitle?: string; wikiNotes?: number; wikiBpm?: string }
interface Raw { bpm: string; tempo: [number, number][]; notes: [number, number, number][] }
const PARSER = '1.1.0';
const CRITERIA = '1.0-pilot';
/** 1つの難しさにつき、これだけ作って元と照らし合わせる。半分も通らなければ、特徴の写し方が合っていないとみなして入れない */
const SEEDS = 20;
const LEAST = SEEDS / 2;
const [listFile, root, outFile, part = '0/1'] = process.argv.slice(2);
const [mine, parts] = part.split('/').map(Number);
const list = (JSON.parse(readFileSync(listFile, 'utf8')) as Target[]).filter((_, i) => i % parts === mine);
const folders = readdirSync(root).filter((f) => f.startsWith('charts'));
const today = new Date().toLocaleDateString('sv-SE');

function toData(raw: Raw): BmsChartData {
  const timeline: BmsChartData['timeline'] = [];
  for (const [timeMs, bpm] of raw.tempo) {
    const last = timeline.at(-1);
    timeline.push({ beat: last ? last.beat + ((timeMs - last.timeMs) * last.bpm) / 60_000 : 0, bpm, timeMs });
  }
  const beatAt = (ms: number) => {
    const s = timeline.findLast((x) => x.timeMs <= ms) ?? timeline[0];
    return Math.round((s.beat + ((ms - s.timeMs) * s.bpm) / 60_000) * 192) / 192;
  };
  const notes = raw.notes.map(([timeMs, l, hold], i) => ({ id: i + 1, t: beatAt(timeMs), timeMs, l, type: hold > 0 ? (1 as const) : (0 as const), ...(hold > 0 ? { end: beatAt(timeMs + hold), endTimeMs: timeMs + hold } : {}) }));
  return { timeline, notes, bars: Array.from({ length: Math.ceil(notes.at(-1)!.t / 4) + 2 }, (_, i) => i * 4) };
}

const round = (v: number, d = 2) => Number(v.toFixed(d));
const counted = (values: readonly string[]) => {
  const out = new Map<string, number>();
  for (const v of values) out.set(v, (out.get(v) ?? 0) + 1);
  return [...out].map(([k, n]) => ({ k, share: round(n / values.length) })).filter((x) => x.share >= 0.02);
};

/** 割合だけでは落ちる性質を足す。裏の16分の薄さと、同時押しの混じる階段 */
function measure(data: BmsChartData, { fromBeat, toBeat }: Pick<HardSection, 'fromBeat' | 'toBeat'>, mixed: number): Profile & { load: number } {
  const p = profileOf(data, fromBeat, toBeat);
  const steps = stepsOf(within(data.notes, fromBeat, toBeat)).filter((s) => s.mask);
  const at = steps.map((s) => (((s.beat - fromBeat) % 1) + 1) % 1);
  const on = (v: number, places: readonly number[]) => places.some((x) => Math.abs(v - x) < 0.02 || Math.abs(v - x - 1) < 0.02);
  if (steps.length > 0 && at.filter((v) => on(v, [0, 0.25, 0.5, 0.75])).length >= steps.length * 0.92) {
    const beats = Array.from({ length: Math.round(toBeat - fromBeat) }, () => ({ main: 0, off: 0 }));
    steps.forEach((s, i) => {
      const b = beats[Math.min(beats.length - 1, Math.floor(s.beat - fromBeat + 0.02))];
      if (!b) return;
      if (on(at[i], [0.25, 0.75])) b.off++;
      else if (on(at[i], [0, 0.5])) b.main++;
    });
    p.rhythms = counted(beats.map((b) => `${Math.min(2, b.main)}:${Math.min(2, b.off)}`)).map(({ k, share }) => {
      const [main, off] = k.split(':').map(Number);
      return { grid: 4, count: main + off, share, off };
    });
    const offs = steps.filter((_, i) => on(at[i], [0.25, 0.75]));
    if (offs.length > 0) p.offSizes = [1, 2, 3, 4, 5, 6, 7].map((k) => round(offs.filter((s) => popcount(s.mask) === k).length / offs.length));
  }
  const climb = climbShare(steps.map((s) => s.mask));
  if (climb >= 0.3 && climb > mixed * Math.max(p.units.stairs ?? 0, p.units.slope ?? 0)) p.figures = { climb: round(climb) };
  // 区間の頭が前の所とつながっていれば、速さが変わっても空白を入れない
  const [last, first] = [data.notes.findLast((n) => n.t < fromBeat - 0.01), data.notes.find((n) => n.t >= fromBeat - 0.01)];
  const [end, next] = [data.notes.findLast((n) => n.t < toBeat - 0.01), data.notes.find((n) => n.t >= toBeat - 0.01)];
  const blank = (a?: { t: number; end?: number }, b?: { t: number }) => (a && b ? Math.max(0, b.t - (a.end ?? a.t)) : 4);
  if (p.tempo.ratios.length > 0) p.gaps = { before: blank(last, first) <= 1 ? 0 : Math.min(4, Math.round(blank(last, first))), after: blank(end, next) <= 1 ? 0 : Math.min(4, Math.round(blank(end, next))) };
  return { ...p, load: round(loadIn(data, fromBeat, toBeat), 1) };
}

/** 難所を合わせると皿の多い小節が曲よりずっと多くなるなら、皿の少ない中でいちばん重い8小節を足す。ドリルが皿ばかりになって、曲と違うものになるのを防ぐ */
function plainSection(data: BmsChartData, picked: readonly HardSection[], whole: SongAnalysis, scratchBars: number): HardSection | null {
  const most = Math.max(scratchBars * 1.5, scratchBars + 0.1);
  const beats = (s: HardSection) => s.toBeat - s.fromBeat;
  if (picked.length > 3 || picked.reduce((x, s) => x + busyShare(data.notes, s.fromBeat, s.toBeat) * beats(s), 0) <= most * picked.reduce((x, s) => x + beats(s), 0)) return null;
  const long = 32;
  const last = data.notes.at(-1)!.t;
  let best: HardSection | null = null;
  const clock = clockOf(data.timeline);
  for (let from = 0; from + long <= last; from += 4) {
    const to = from + long;
    if (picked.some((s) => from < s.toBeat && to > s.fromBeat) || busyShare(data.notes, from, to) > scratchBars) continue;
    const [fromMs, toMs] = [clock(from), clock(to)];
    const inside = whole.curve.filter((p) => p.timeMs >= fromMs && p.timeMs < toMs);
    const score = inside.reduce((s, p) => s + p.total, 0) / Math.max(1, inside.length);
    if (best && score <= best.score) continue;
    best = { fromBeat: from, toBeat: to, fromMs, toMs, fromBar: from / 4 + 1, toBar: to / 4, kind: 'sustained', score, reasons: LOADS.map((load) => ({ load, here: inside.reduce((s, p) => s + p.loads[load], 0) / inside.length, usual: whole.average[load] })).filter((r) => r.here - r.usual > 0.25 && r.load !== 'scratch') };
  }
  return best;
}

const weightOf = (load: Load) => (load === 'density' || load === 'chord' ? 0.4 : 1);
/** 主役。曲のふだんとの差がいちばん大きい負荷。物量と同時押しは、ほかに目立つものがないときだけ。属性欄に書かれている負荷は、そのぶん確かなので優先する */
const mainOf = ({ reasons }: HardSection, told: ReadonlySet<Load>): Load => {
  const gain = (r: HardSection['reasons'][number]) => (r.here - r.usual) * weightOf(r.load) * (told.has(r.load) ? 2 : 1);
  return [...reasons].filter((r) => r.load !== 'hand').sort((a, b) => gain(b) - gain(a))[0]?.load ?? 'density';
};

function describe(data: BmsChartData, s: HardSection, p: Profile): string {
  const seconds = (s.toMs - s.fromMs) / 1000;
  const mix = mixOf(data, s.fromBeat, s.toBeat);
  const inside = within(data.notes, s.fromBeat, s.toBeat);
  const scratch = inside.filter((n) => n.l === 0).length;
  const said = [`1秒に${Math.round(inside.length / Math.max(1, seconds))}ノーツ`, `同時押しは平均${round(p.sizes.reduce((x, v, i) => x + v * (i + 1), 0), 1)}つ`];
  if (scratch / Math.max(1, seconds) >= 1) said.push(`皿が1秒に${round(scratch / seconds, 1)}枚`);
  if (mix.jack >= 0.05) said.push(`16分以下の縦連が${Math.round(mix.jack * 100)}%`);
  if (mix.stairs >= 0.35) said.push(`階段の流れが${Math.round(mix.stairs * 100)}%`);
  if (p.cn.rate >= 0.05) said.push(`CN が${Math.round(p.cn.rate * 100)}%`);
  if (p.micro.rate >= 0.08) said.push(`ズレが${Math.round(p.micro.rate * 100)}%`);
  if (p.tempo.ratios.length > 0) said.push(`速さが${p.tempo.ratios.length}回変わる`);
  return `${said.join('、')}（譜面データを数えた値）`;
}

/** 休憩を3種に分ける。ほとんど何も来ない、少しは来る、軽くなるだけ */
const restsOf = ({ rests }: SongAnalysis) => [...rests].sort((a, b) => b.toMs - b.fromMs - (a.toMs - a.fromMs)).slice(0, 3).map((r): { s: SectionNote; at: number } => ({
  at: r.fromMs,
  s: {
    role: 'rest', where: `${r.fromBar}〜${r.toBar}小節`, loads: [], main: [], patterns: {}, evidence: [0], numbers: {},
    why: `${r.level < 0.1 ? '完全な休憩' : r.level < 0.5 ? '部分的な休憩' : '負荷が下がるだけの所'}。${Math.round((r.toMs - r.fromMs) / 1000)}秒、負荷は曲のふだんの${Math.round(r.level * 100)}%`,
  },
}));

/** 属性欄の言葉と、負荷の対応。主役の裏付けに使う */
const WORDS: [RegExp, Load][] = [
  [/皿|BSS|MSS/, 'scratch'], [/CN|BSS|MSS|拘束/, 'cn'], [/縦連|軸|連打/, 'jack'], [/ソフラン|停止/, 'sofran'], [/同時押し|デニム|和音/, 'chord'], [/ディレイ|ズレ/, 'delay'], [/物量|乱打|密度|発狂|階段|トリル|坂|ラス殺し|難/, 'density'],
];

const kebab = (tag: string) => tag.replace(/^_+/, '').replace(/_/g, '-');
const notes: SongNote[] = [];
for (const t of list) {
  const name = `${t.tag}_${t.diff}.json`;
  const folder = folders.find((f) => existsSync(`${root}/${f}/${name}`));
  const label = `${t.wikiTitle ?? t.title}${t.diff === 'SPL' && !t.wikiTitle?.endsWith('(L)') ? '(L)' : ''}`;
  if (!folder) {
    console.log(JSON.stringify({ label, sets: t.sets, state: '譜面データなし' }));
    continue;
  }
  const text = readFileSync(`${root}/${folder}/${name}`, 'utf8');
  const raw = JSON.parse(text) as Raw;
  const data = toData(raw);
  const whole = analyzeSong(data);
  // 難所は4か所まで。多ければ、軽いものから外す。ソフランを丸ごと含む所は残す
  const kept = new Set(whole.sections.filter((s) => s.toBeat > s.fromBeat).sort((a, b) => Number(b.kind === 'sofran') - Number(a.kind === 'sofran') || b.score - a.score).slice(0, 4));
  const scratchBars = busyShare(data.notes, 0, data.notes.at(-1)!.t + 1);
  const picked = whole.sections.filter((s) => kept.has(s));
  const plain = plainSection(data, picked, whole, scratchBars);
  const analysis: SongAnalysis = { ...whole, sections: plain ? [...picked, plain].sort((a, b) => a.fromBeat - b.fromBeat) : picked };
  const count = raw.notes.reduce((s, n) => s + (n[2] > 0 ? 2 : 1), 0);
  const listed = t.notes?.[t.diff === 'SPL' ? 4 : 3] ?? 0;
  const official = listed || (t.wikiNotes ?? 0);
  const bpms = data.timeline.filter((x) => !x.stop).map((x) => x.bpm);
  const [low, high] = [Math.min(...bpms), Math.max(...bpms)];
  const said = raw.bpm.match(/\d+(\.\d+)?/g)!.map(Number);
  const { sections } = analysis;
  const gates = {
    '総ノーツ数（公式の±2%）': official > 0 && Math.abs(count - official) <= official * 0.02,
    '曲の長さ（90〜135秒）': analysis.seconds >= 90 && analysis.seconds <= 135,
    'BPM の範囲（表記と一致）': Math.abs(low - Math.min(...said)) <= 1 && Math.abs(high - Math.max(...said)) <= 1,
    '難所が見つかる': sections.length >= 1,
  };
  const steps = stepsOf(data.notes);
  const attr = t.attr ?? '';
  const told = new Set(WORDS.filter(([w]) => w.test(attr)).map(([, l]) => l));
  /** mixed は、階段を「同時押しの混じる流れ」として写すかどうかの境目 */
  const attempt = (mixed: number) => {
    const made = sections.map((s): SectionNote => {
      const measured = { ...measure(data, s, mixed) };
      const main = s.kind === 'sofran' ? 'sofran' : mainOf(s, told);
      const loads = [...new Set<Load>([main, ...s.reasons.map((r) => r.load)])].filter((l) => l !== 'hand');
      return {
        role: s.kind === 'sustained' ? 'sustained' : 'hard', where: `${s.fromBar}〜${s.toBar}小節`, why: describe(data, s, measured), loads, main: [main], patterns: {}, evidence: [0], numbersFrom: 'measured',
        numbers: { bars: Math.max(1, Math.round((s.toBeat - s.fromBeat) / 4)), bpm: measured.tempo.bpm, notesPerBeat: measured.notesPerBeat, meanSize: round(measured.sizes.reduce((x, v, i) => x + v * (i + 1), 0)), scratchPerBeat: round(measured.scratch.perBeat.reduce((x, v) => x + v.count * v.share, 0)) },
        measured,
      };
    });
    const totals = new Map<Load, number>();
    for (const [i, s] of made.entries()) totals.set(s.main[0], (totals.get(s.main[0]) ?? 0) + sections[i].score);
    const mainLoad = [...totals].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'density';
    const kind = t.diff === 'SPL' ? 'LEGGENDARIA' : 'ANOTHER';
    const note: SongNote = {
      songId: kebab(t.tag), title: (t.wikiTitle ?? t.title).replace(/\(L\)$/, '').trim(), artist: t.artist, aliases: [], difficulty: kind, level: 12, noteCount: official, bpm: { min: Math.round(low), max: Math.round(high) },
      mainLoad, tags: [...new Set(made.flatMap((s) => s.loads))].filter((l) => l !== mainLoad).slice(0, 3),
      sources: [
        { url: `https://textage.cc/score/${t.ver}/${t.tag}.html`, title: 'textage.cc の譜面データ（機械で数えた）', kind: 'data', read: 'full', checkedOn: today },
        ...(attr ? [{ url: 'https://w.atwiki.jp/bemani2sp11/pages/19.html', title: `☆12 難易度表の属性欄「${attr}」`, kind: 'data' as const, read: 'full' as const, checkedOn: '2026-12-26' }] : []),
      ],
      sections: [...made.map((s, i) => ({ s, at: sections[i].fromMs })), ...restsOf(analysis)].sort((a, b) => a.at - b.at).map(({ s }) => s),
      analysis: { scratchBars: round(scratchBars), engine: '', print: '', seeds: { gentle: [], same: [], hard: [] }, criteria: CRITERIA, parser: PARSER, hash: createHash('sha1').update(text).digest('hex'), checkedOn: today, tier: 'A', seconds: Math.round(analysis.seconds), nps: { mean: round(analysis.averageDensity, 1), peak: round(analysis.peaks.one, 0) }, sets: t.sets },
      unconfirmed: [
        ...(attr ? (told.has(mainLoad) ? [] : [`主役が${LOAD_LABELS[mainLoad]}でよいか（属性欄は「${attr}」）`]) : ['主役の裏付け（属性欄にも解説にも当たれていない）']),
        '難所の選び方と、難所ごとの主役（解説で確かめていない）',
        ...(listed ? [] : ['総ノーツ数（公式の一覧になく、難易度表の値と照合した）']),
        ...(sections.some((s) => within(data.notes, s.fromBeat, s.toBeat).some((n) => n.l === 0 && n.type === 1)) ? ['難所に BSS・MSS がある（ドリルでは、ふつうの皿に置き換わる）'] : []),
        ...(made.some((s) => s.measured!.tempo.ratios.length > 0) ? ['速さが変わる所で、どの成分がどの BPM まで出るか'] : []),
      ],
    };
    const blueprint = blueprintOfNote(note);
    const drills = blueprint ? STRENGTHS.map((s) => {
      const runs = Array.from({ length: SEEDS }, (_, k) => {
        // アプリの中には元の譜面がないので、似すぎても作り直せない。同じ条件で作ってから、元と照らし合わせる
        const made = practiceFor(blueprint, s, (k + 1) * 104729 + 17);
        const reports = made.reports.map((r, i) => {
          const near = compareRegions({ data: made.drill.data, ...made.drill.parts[i] }, { data, fromBeat: sections[r.hard].fromBeat, toBeat: sections[r.hard].toBeat }, steps);
          return { ...r, similarity: near, check: checkSimilarity(near) };
        });
        return { ...made, reports, passed: made.passed && reports.every((r) => r.check.passed), alike: reports.filter((r) => !r.check.passed).length };
      });
      const missed = new Map<string, number>();
      for (const r of runs) for (const i of new Set(r.issues)) missed.set(`形: ${i}`, (missed.get(`形: ${i}`) ?? 0) + 1);
      for (const r of runs.filter((x) => !x.passed)) for (const p of r.reports) {
        for (const f of p.features) if (!f.ok) missed.set(`${p.hard + 1}:${f.label}`, (missed.get(`${p.hard + 1}:${f.label}`) ?? 0) + 1);
        if (p.check && !p.check.passed) for (const k of ['onsetF1', 'countCorrelation', 'moveOverlap', 'sharedRun'] as const) if (!p.check[k]) missed.set(`${p.hard + 1}:似すぎ ${k}`, (missed.get(`${p.hard + 1}:似すぎ ${k}`) ?? 0) + 1);
      }
      const good = runs.filter((r) => r.passed);
      return { s, passed: good.length, seeds: good.map((r) => r.seed), alike: runs.filter((r) => r.alike > 0).length, load: round(good.reduce((x, r) => x + (r.difficulty ?? 0), 0) / Math.max(1, good.length)), missed: [...missed].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${k}(${n})`).join(' ') };
    }) : [];
    const drillOk = drills.length === 3 && drills.every((d) => d.passed >= LEAST);
    const [a, b, c] = drills.map((d) => d.load);
    // 「同じくらい」の負荷が元から2割以上離れていたり、段階の順が崩れていたりしたら、入れない
    const loadOk = drillOk && Math.abs(b - 1) <= 0.2 && a <= b + 0.01 && b <= c + 0.01;
    if (blueprint && loadOk) {
      note.analysis!.engine = SONG_ENGINE_VERSION;
      note.analysis!.seeds = Object.fromEntries(drills.map((d) => [d.s, d.seeds])) as Record<Strength, number[]>;
      note.analysis!.print = drillPrint(blueprint, 'same', drills[1].seeds[0]);
    }
    return { note, drills, loadOk, mainLoad, made, passed: drills.reduce((x, r) => x + r.passed, 0) };
  };
  // 階段の写し方は2通りある。まず1つ目で確かめ、通らなければもう一方も試す。検査の基準はどちらも同じ
  const first = attempt(2);
  const second = first.loadOk ? null : attempt(0);
  const { note, drills, loadOk, mainLoad, made } = second && (second.loadOk || second.passed > first.passed) ? second : first;
  const failed = Object.entries(gates).filter(([, ok]) => !ok).map(([k]) => k);
  // 長さは例外を認める（基準の4章）。それ以外の外れは、入れない
  const ok = failed.every((f) => f.startsWith('曲の長さ')) && loadOk;
  if (failed.includes('曲の長さ（90〜135秒）')) note.unconfirmed!.push(`曲の長さが目安（90〜135秒）の外（${Math.round(analysis.seconds)}秒）`);
  console.log(JSON.stringify({ label, sets: t.sets, state: ok ? '検証通過' : '要確認落ち', failed, main: LOAD_LABELS[mainLoad], attr, agrees: attr ? told.has(mainLoad) : null, sections: made.map((s) => `${s.where} ${LOAD_LABELS[s.main[0]]}`), drills, unconfirmed: note.unconfirmed!.length, seconds: Math.round(analysis.seconds) }));
  // 解説から書いた曲メモがある譜面は、そちらを使う
  const written = SONG_NOTES.some((n) => !n.analysis && n.title.toLowerCase() === note.title.toLowerCase() && n.difficulty === note.difficulty);
  if (ok && !written) notes.push(note);
}
writeFileSync(outFile, JSON.stringify(notes));
