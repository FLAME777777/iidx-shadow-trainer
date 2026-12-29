// 曲メモの「要確認」を埋める候補を、手元の譜面データから測る。数値だけを出し、譜面は保存しない。
// 使い方: noteNumbers.ts <校正用JSON> <songId:難易度> <メモの区間番号=開始小節-終了小節>…（例 0=13-20 1=51-62）
import { readFileSync } from 'node:fs';
import type { BmsChartData } from '../../src/engine/bms/bmsChart';
import { LOAD_LABELS, analyzeSong, loadIn } from '../../src/engine/song/analyzeSong';
import { profileOf } from '../../src/engine/song/blueprint';
import { mixOf } from '../../src/engine/song/mix';
import type { Mix } from '../../src/engine/song/mix';
import { STRENGTHS } from '../../src/engine/song/scale';
import { compareRegions, checkSimilarity } from '../../src/engine/song/similarity';
import { SONG_NOTES, blueprintOfNote, noteChartId, pendingOf } from '../../src/engine/song/songNotes';
import { anchorShare, compareFeatures, laneRepeats, practiceFor } from '../../src/engine/song/songPractice';
import { climbShare, stepsOf } from '../../src/engine/song/steps';

const [file, id, ...ranges] = process.argv.slice(2);
const raw: { tempo: [number, number][]; notes: [number, number, number][] } = JSON.parse(readFileSync(file, 'utf8'));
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
const data: BmsChartData = { timeline, notes, bars: Array.from({ length: Math.ceil(notes.at(-1)!.t / 4) + 2 }, (_, i) => i * 4) };

const analysis = analyzeSong(data);
console.log(`解析: 難所 ${analysis.sections.map((s) => `${s.fromBar}〜${s.toBar}（${s.reasons.map((r) => LOAD_LABELS[r.load]).join('・')}）`).join(' ')}`);
console.log(`      休憩 ${analysis.rests.map((r) => `${r.fromBar}〜${r.toBar}`).join(' ')}`);
const note = SONG_NOTES.find((n) => noteChartId(n) === `iidx:${id}`)!;
for (const p of pendingOf(note)) console.log(`要確認 ${p.section} ${p.where}: ${p.items.join('、')}`);

const filled = structuredClone(note);
const measured = new Map<number, { fromBeat: number; toBeat: number }>();
for (const range of ranges) {
  const [, i, a, b] = range.match(/^(\d+)=(\d+)-(\d+)$/)!.map(Number);
  const region = { fromBeat: (a - 1) * 4, toBeat: b * 4 };
  const p = profileOf(data, region.fromBeat, region.toBeat);
  const last = timeline.findLast((s) => s.beat < region.toBeat)!.bpm;
  const n = {
    bars: b - a + 1, bpm: Math.round(p.tempo.bpm), ...(filled.sections[i].trend ? { bpmTo: Math.round(last) } : {}), notesPerBeat: p.notesPerBeat,
    meanSize: Number(p.sizes.reduce((s, v, k) => s + v * (k + 1), 0).toFixed(2)), scratchPerBeat: Number(p.scratch.perBeat.reduce((s, x) => s + x.count * x.share, 0).toFixed(2)),
  };
  const m = mixOf(data, region.fromBeat, region.toBeat);
  const offs = stepsOf(notes.filter((x) => x.t >= region.fromBeat && x.t < region.toBeat)).filter((x) => x.mask && Math.abs(x.beat * 2 - Math.round(x.beat * 2)) > 0.05).length;
  Object.assign(n, { offPerBeat: Number((offs / (region.toBeat - region.fromBeat)).toFixed(2)), offSize: Number(m.offSize.toFixed(2)), repeat: p.repeat });
  const masks = stepsOf(notes.filter((x) => x.t >= region.fromBeat && x.t < region.toBeat)).filter((x) => x.mask).map((x) => x.mask);
  console.log(`候補 ${i} ${a}〜${b}小節: ${JSON.stringify(n)} 配置の割合 ${JSON.stringify(p.units)} 階段の流れ ${climbShare(masks).toFixed(2)} 軸の続く長さ ${anchorShare(data, region.fromBeat, region.toBeat).toFixed(2)} 小節ごとの反復 ${laneRepeats(data, region.fromBeat, b - a + 1).slice(0, 4).map((v) => v.toFixed(2)).join(' ')}`);
  // 承認ずみの数値がそろっていれば、それで作ったものを測る
  if (pendingOf(note).some((x) => x.section === i)) filled.sections[i].numbers = n;
  for (const e of filled.sections[i].evidence) filled.sources[e].read = 'full';
  measured.set(i, region);
}
const blueprint = blueprintOfNote(filled);
if (blueprint) {
  // 調整には使っていない Seed で、段階ごとに何本も作って測る
  const MIX: [keyof Mix, string][] = [['eighth', '8分'], ['sixteenth', '16分'], ['finer', '細'], ['jack', '縦連'], ['doubles', '2連/小節'], ['triples', '3連/小節'], ['trill', 'トリル状'], ['stairs', '階段'], ['onSize', '8分の厚み'], ['offSize', '裏の厚み']];
  const line = (name: string, mixes: readonly Mix[]) => console.log(`    ${name}: ${MIX.map(([k, label]) => `${label} ${(mixes.reduce((s, x) => s + x[k], 0) / Math.max(1, mixes.length)).toFixed(2)}`).join(' ')}`);
  const SEEDS = 20;
  const order = [...measured.keys()].sort((a, b) => a - b);
  const mean = (v: readonly number[]) => v.reduce((a, b) => a + b, 0) / Math.max(1, v.length);
  const whole = stepsOf(notes);
  /** 1小節の、鍵ごとの叩く位置 */
  const rhythms = (d: BmsChartData, from: number, to: number) => {
    const out: string[] = [];
    for (let bar = from; bar < to; bar += 4) for (let l = 1; l <= 7; l++) {
      const at = d.notes.filter((n) => n.l === l && n.t >= bar - 0.01 && n.t < bar + 3.99).map((n) => Math.round((n.t - bar) * 4));
      // 8分を並べただけのものは、どの譜面でも同じになるので数えない
      if (at.length >= 7 && at.join() !== '0,2,4,6,8,10,12,14') out.push(at.join());
    }
    return out;
  };
  for (const strength of STRENGTHS) {
    const made = Array.from({ length: SEEDS }, (_, k) => practiceFor(blueprint, strength, (k + 1) * 104729 + 17));
    console.log(`\n${strength}: 合格 ${made.filter((m) => m.passed).length}/${SEEDS} 作った回数 ${mean(made.map((m) => m.tries)).toFixed(1)} 特徴の保持 ${mean(made.map((m) => m.kept)).toFixed(2)} 長さ ${mean(made.map((m) => (m.drill.data.notes.at(-1)!.timeMs - m.drill.data.notes[0].timeMs) / 1000)).toFixed(0)}秒 形の問題 ${made.flatMap((m) => m.issues).length}`);
    const off = new Map<string, number>();
    for (const m of made) for (const r of m.reports) for (const f of r.features) if (!f.ok) off.set(`区間${order[r.hard]} ${f.label}`, (off.get(`区間${order[r.hard]} ${f.label}`) ?? 0) + 1);
    console.log(`  メモの特徴から外れたもの: ${[...off].map(([l, n]) => `${l}(${n})`).join(' ')}`);
    for (const [hard, index] of order.entries()) {
      const region = measured.get(index)!;
      const target = profileOf(data, region.fromBeat, region.toBeat);
      const own = new Set(rhythms(data, region.fromBeat, region.toBeat));
      const rows = made.flatMap(({ drill }) => drill.parts.filter((p) => p.hard === hard).map((part) => {
        const real = compareFeatures(target, profileOf(drill.data, part.fromBeat, part.toBeat));
        const near = compareRegions({ data: drill.data, ...part }, { data, ...region }, whole);
        return { real, near, passed: checkSimilarity(near).passed, load: loadIn(drill.data, part.fromBeat, part.toBeat), copied: rhythms(drill.data, part.fromBeat, part.toBeat).some((r) => own.has(r)) };
      }));
      line('元  ', [mixOf(data, region.fromBeat, region.toBeat)]);
      line('生成', made.flatMap(({ drill }) => drill.parts.filter((q) => q.hard === hard).map((q) => mixOf(drill.data, q.fromBeat, q.toBeat))));
      console.log(`    似すぎで落ちた基準: ${(['onsetF1', 'countCorrelation', 'moveOverlap', 'sharedRun'] as const).map((k) => `${k} ${rows.filter((r) => !checkSimilarity(r.near)[k]).length}`).join(' ')}`);
      const missed = new Map<string, number>();
      for (const r of rows) for (const f of r.real) if (!f.ok) missed.set(f.label, (missed.get(f.label) ?? 0) + 1);
      console.log(`  区間${index}（${rows.length}本） 元との特徴の一致 ${mean(rows.map((r) => r.real.filter((f) => f.ok).length)).toFixed(1)}/${rows[0]?.real.length} 負荷 ×${(mean(rows.map((r) => r.load)) / loadIn(data, region.fromBeat, region.toBeat)).toFixed(2)} 似すぎの検査 ${rows.filter((r) => r.passed).length}/${rows.length} 指の動きの一致 最大${Math.max(...rows.map((r) => r.near.moveOverlap)).toFixed(2)} 並びの続き 最大${Math.max(...rows.map((r) => r.near.sharedRun))} 鍵のリズムが元と同じ小節のある本数 ${rows.filter((r) => r.copied).length} 外れ ${[...missed].map(([l, n]) => `${l}(${n})`).join(' ')}`);
    }
  }
}
