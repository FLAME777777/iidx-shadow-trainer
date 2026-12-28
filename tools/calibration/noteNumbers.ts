// 曲メモの「要確認」を埋める候補を、手元の譜面データから測る。数値だけを出し、譜面は保存しない。
// 使い方: noteNumbers.ts <校正用JSON> <songId:難易度> <メモの区間番号=開始小節-終了小節>…（例 0=13-20 1=51-62）
import { readFileSync } from 'node:fs';
import type { BmsChartData } from '../../src/engine/bms/bmsChart';
import { LOAD_LABELS, analyzeSong } from '../../src/engine/song/analyzeSong';
import { profileOf } from '../../src/engine/song/blueprint';
import { makeDrill } from '../../src/engine/song/drill';
import { compareRegions, checkSimilarity } from '../../src/engine/song/similarity';
import { SONG_NOTES, blueprintOfNote, noteChartId, pendingOf } from '../../src/engine/song/songNotes';
import { compareFeatures } from '../../src/engine/song/songPractice';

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
  console.log(`候補 ${i} ${a}〜${b}小節: ${JSON.stringify(n)} 配置の割合 ${JSON.stringify(p.units)}`);
  filled.sections[i].numbers = n;
  for (const e of filled.sections[i].evidence) filled.sources[e].read = 'full';
  measured.set(i, region);
}
const blueprint = blueprintOfNote(filled);
if (blueprint) {
  const drill = makeDrill(blueprint, 'same', 104729 + 17);
  const order = [...measured.keys()].sort((a, b) => a - b);
  for (const part of drill.parts) {
    const region = measured.get(order[part.hard])!;
    const made = profileOf(drill.data, part.fromBeat, part.toBeat);
    const real = compareFeatures(profileOf(data, region.fromBeat, region.toBeat), made);
    const s = compareRegions({ data: drill.data, ...part }, { data, ...region });
    console.log(`候補で作ったドリル ${order[part.hard]}: 元の譜面の特徴との一致 ${real.filter((f) => f.ok).length}/${real.length}（外れ ${real.filter((f) => !f.ok).map((f) => `${f.label} ${f.target.toFixed(2)}→${f.actual.toFixed(2)}`).join('、')}） 指の動きの一致 ${s.moveOverlap.toFixed(2)} 並びの続き ${s.sharedRun} 検査 ${checkSimilarity(s).passed ? '合格' : '不合格'}`);
  }
}
