// 曲専用の練習譜面を、手元の BMS で作って測る。結果の数字だけを出し、譜面は保存しない。
// 使い方: songPractice.ts <BMSのフォルダかファイル…> [--detail] [--seeds=4] [--verify]（--verify は、調整に使っていない Seed）
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readBmsChart } from '../../src/engine/bms/bmsChart';
import { LOADS, LOAD_LABELS, analyzeSong, loadsIn } from '../../src/engine/song/analyzeSong';
import { LOCAL_FILE, makeBlueprint, profileOf } from '../../src/engine/song/blueprint';
import type { Profile } from '../../src/engine/song/blueprint';
import { featureDistance } from '../../src/engine/song/songPractice';
import type { Load } from '../../src/engine/song/analyzeSong';
import { makeDrill, targetsOf } from '../../src/engine/song/drill';
import { STRENGTHS } from '../../src/engine/song/scale';
import { practiceFor } from '../../src/engine/song/songPractice';

const args = process.argv.slice(2);
const detail = args.includes('--detail');
const seeds = Number(args.find((a) => a.startsWith('--seeds='))?.slice(8) ?? 4);
const files = args.filter((a) => !a.startsWith('--')).flatMap((p) =>
  statSync(p).isDirectory() ? readdirSync(p, { recursive: true, encoding: 'utf8' }).filter((f) => /\.(bms|bme|bml)$/i.test(f)).map((f) => join(p, f)) : [p]);
const pct = (n: number, of: number) => `${Math.round((100 * n) / of)}%`;
const mean = (v: readonly number[]) => v.reduce((s, x) => s + x, 0) / Math.max(1, v.length);
const scaled: { main: Load; rows: { strength: string; main: number; rest: number }[] }[] = [];
const songs: { name: string; hard: Profile[]; made: Profile[][] }[] = [];
const all: { strength: string; passed: boolean; tries: number; kept: number; difficulty: number; f1: number[]; self: number[]; corr: number[]; cself: number[]; move: number[]; run: number[]; missed: string[] }[] = [];

for (const file of files) {
  let data;
  try {
    ({ data } = readBmsChart(new Uint8Array(readFileSync(file))));
  } catch {
    continue;
  }
  const name = file.split(/[\\/]/).at(-1)!;
  if (data.notes.length < 400) continue;
  const analysis = analyzeSong(data);
  const blueprint = makeBlueprint(data, { songId: name, chartId: '0'.repeat(32), title: name, artist: '', level: '' }, LOCAL_FILE, analysis);
  const own = { name, hard: blueprint.hard as Profile[], made: [] as Profile[][] };
  songs.push(own);
  if (detail) {
    console.log(`\n# ${name} ${data.notes.length}ノーツ ${analysis.averageDensity.toFixed(1)}/秒 ${analysis.shape} 主役: ${LOAD_LABELS[blueprint.overall.mainLoad]}`);
    for (const s of analysis.sections) console.log(`  ${s.fromBar}〜${s.toBar}小節 ${((s.toMs - s.fromMs) / 1000).toFixed(1)}秒 難しさ${s.score.toFixed(1)}${{ peak: '', skill: '（技術）', sofran: 'ソフラン', sustained: '（持続）' }[s.kind]} ${s.reasons.map((r) => `${LOAD_LABELS[r.load]} ${r.here.toFixed(1)}(平均${r.usual.toFixed(1)})`).join('・')}`);
  }
  if (detail) {
    console.log(`  休憩: ${analysis.rests.map((r) => `${r.fromBar}〜${r.toBar}(${pct(r.level, 1)})`).join(' ')}`);
    console.log(`  谷: ${analysis.valleys.map((v) => `${v.fromBar}〜${v.toBar}(${pct(v.level, 1)}${{ kept: '残', rested: '外', split: '分' }[v.outcome]})`).join(' ')}`);
  }
  for (let s = 1; s <= seeds; s++) {
    const main = blueprint.overall.mainLoad;
    const rows = STRENGTHS.map((strength) => {
      const drill = makeDrill(blueprint, strength, s * 7919);
      const of = drill.parts.map((p) => ({ loads: loadsIn(drill.data, p.fromBeat, p.toBeat), beatMs: 60 / targetsOf(blueprint, strength)[p.hard].tempo.bpm }));
      const total = (l: Load) => mean(of.map((x) => x.loads[l] * x.beatMs));
      return { strength: strength as string, main: total(main), rest: LOADS.filter((l) => l !== main).reduce((a, l) => a + total(l), 0) };
    });
    const same = rows[1];
    scaled.push({ main, rows: rows.map((r) => ({ strength: r.strength, main: r.main / Math.max(0.01, same.main), rest: r.rest / Math.max(0.01, same.rest) })) });
  }
  for (const strength of STRENGTHS) {
    const made = Array.from({ length: seeds }, (_, s) => practiceFor(blueprint, strength, args.includes('--verify') ? (s + 1) * 104729 + 17 : (s + 1) * 7919, { data, analysis }));
    if (strength === 'same') for (const p of made) own.made.push(p.reports.map((r, i) => (void r, profileOf(p.drill.data, p.drill.parts[i].fromBeat, p.drill.parts[i].toBeat))));
    for (const p of made) {
      const sims = p.reports.flatMap((r) => (r.similarity ? [r.similarity] : []));
      all.push({
        strength, passed: p.passed, tries: p.tries, kept: p.kept, difficulty: p.difficulty ?? 0,
        f1: sims.map((s) => s.onsetF1), self: sims.map((s) => s.onsetSelf), corr: sims.map((s) => s.countCorrelation), cself: sims.map((s) => s.countSelf), move: sims.map((s) => s.moveOverlap), run: sims.map((s) => s.sharedRun),
        missed: [...p.issues, ...p.reports.flatMap((r) => [...r.features.filter((f) => !f.ok).map((f) => f.label), ...(r.check ? Object.entries(r.check).filter(([k, v]) => !v && k !== 'passed' && k !== 'steadyRhythm').map(([k]) => `似: ${k}`) : [])])],
      });
      if (detail && strength === 'same' && p === made[0]) {
        for (const r of p.reports) console.log(`   ${r.hard + 1}: F1 ${r.similarity!.onsetF1.toFixed(2)}(自分 ${r.similarity!.onsetSelf.toFixed(2)}) 相関 ${r.similarity!.countCorrelation.toFixed(2)}(自分 ${r.similarity!.countSelf.toFixed(2)}) 動き ${r.similarity!.moveOverlap.toFixed(2)} 続き ${r.similarity!.sharedRun} 特徴 ${pct(r.kept, 1)} ${r.features.filter((f) => !f.ok).map((f) => `${f.label} ${f.target.toFixed(2)}→${f.actual.toFixed(2)}`).join('、')}`);
      }
    }
  }
}
// 主役を守れているか: 「同じくらい」を1とした、主役の負荷と、それ以外の負荷（1拍あたり。BPM の違いは除く）
const byMain = new Map<Load, { strength: string; main: number; rest: number }[]>();
for (const s of scaled) byMain.set(s.main, [...(byMain.get(s.main) ?? []), ...s.rows]);
for (const [main, rows] of byMain) console.log(`主役 ${LOAD_LABELS[main]}（${rows.length / 3}本）: ${(['gentle', 'hard'] as const).map((k) => { const of = rows.filter((r) => r.strength === k); return `${k} 主役 ×${mean(of.map((r) => r.main)).toFixed(2)} ほか ×${mean(of.map((r) => r.rest)).toFixed(2)}`; }).join(' ／ ')}`);
for (const strength of STRENGTHS) {
  const of = all.filter((a) => a.strength === strength);
  const flat = (key: 'f1' | 'self' | 'corr' | 'cself' | 'move' | 'run') => of.flatMap((a) => a[key]).sort((a, b) => a - b);
  const show = (key: 'f1' | 'self' | 'corr' | 'cself' | 'move' | 'run', digits = 2) => { const v = flat(key); return `${v[v.length >> 1]?.toFixed(digits)}/${v[Math.floor(v.length * 0.95)]?.toFixed(digits)}`; };
  console.log(`\n${strength}: ${of.length}本 合格 ${pct(of.filter((a) => a.passed).length, of.length)} 似すぎで使えない ${pct(of.filter((a) => a.missed.some((m) => m.startsWith('似'))).length, of.length)} 試行 ${mean(of.map((a) => a.tries)).toFixed(1)}回 特徴 ${pct(mean(of.map((a) => a.kept)), 1)} 難しさ ×${mean(of.map((a) => a.difficulty)).toFixed(2)}`);
  console.log(`  中央/95%点: F1 ${show('f1')}（自分をずらすと ${show('self')}、0.55未満 ${pct(flat('f1').filter((x) => x < 0.55).length, flat('f1').length)}） 相関 ${show('corr')}（ずらすと ${show('cself')}） 動き ${show('move')} 続き ${show('run', 0)}`);
  const missed = new Map<string, number>();
  for (const m of of.flatMap((a) => a.missed)) missed.set(m, (missed.get(m) ?? 0) + 1);
  console.log(`  外れ: ${[...missed].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k} ${n}`).join('、')} / 区間 ${flat('f1').length}`);
}

// その曲の練習になっているか: 作ったドリルの特徴だけを見て、もとの譜面を当てられるか
const distance = (parts: readonly Profile[], hard: readonly Profile[]) => mean(parts.map((p) => Math.min(...hard.map((h) => featureDistance(h, p)))));
let [first, third, tested] = [0, 0, 0];
for (const s of songs) for (const parts of s.made) {
  if (parts.length === 0) continue;
  const own = distance(parts, s.hard);
  const closer = songs.filter((o) => o !== s && distance(parts, o.hard) < own).length;
  tested++;
  if (closer === 0) first++;
  if (closer < 3) third++;
}
console.log(`\n${songs.length}譜面の中から、もとの譜面を特徴だけで当てる: 1位 ${pct(first, tested)} 3位以内 ${pct(third, tested)}（まぐれなら ${pct(1, songs.length)}）`);
