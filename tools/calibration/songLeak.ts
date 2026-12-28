// Blueprint の細かさの点検。特徴だけで元の譜面を当てられても、配置まで漏れていないかを確かめる。譜面は保存しない。
// 使い方: songLeak.ts <BMSのフォルダ> [--grain=now|mid|coarse]
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { BmsChartData } from '../../src/engine/bms/bmsChart';
import { readBmsChart } from '../../src/engine/bms/bmsChart';
import { analyzeSong } from '../../src/engine/song/analyzeSong';
import type { HardSection } from '../../src/engine/song/analyzeSong';
import { LOCAL_FILE, makeBlueprint, profileOf } from '../../src/engine/song/blueprint';
import type { Blueprint, Profile } from '../../src/engine/song/blueprint';
import { makeDrill } from '../../src/engine/song/drill';
import { compareRegions } from '../../src/engine/song/similarity';
import { compareFeatures, featureDistance } from '../../src/engine/song/songPractice';
import { stepsOf } from '../../src/engine/song/steps';

const args = process.argv.slice(2);
const root = args.find((a) => !a.startsWith('--'))!;
const grain = args.find((a) => a.startsWith('--grain='))?.slice(8) ?? 'now';

/** 割合と量を、unit 刻みまで粗くする。keep 種類より少ないリズムは捨てる */
function blur(p: Blueprint['hard'][number], unit: number, keep: number): Blueprint['hard'][number] {
  const r = (v: number, u = unit) => Math.round(v / u) * u;
  const sizes = p.sizes.map((v) => r(v));
  const total = sizes.reduce((a, b) => a + b, 0) || 1;
  return {
    ...p, notesPerBeat: r(p.notesPerBeat, unit * 5), sizes: total ? sizes.map((v) => v / total) : p.sizes, rhythms: p.rhythms.slice(0, keep).map((x) => ({ ...x, share: Math.max(unit, r(x.share)) })),
    onBeat: r(p.onBeat), repeat: r(p.repeat), alternate: r(p.alternate), units: Object.fromEntries(Object.entries(p.units).map(([k, v]) => [k, r(v)])), left: 0.5,
    jackMs: r(p.jackMs, unit * 200), scratch: { ...p.scratch, withKeys: r(p.scratch.withKeys), minMs: r(p.scratch.minMs, unit * 200), perBeat: p.scratch.perBeat.map((x) => ({ ...x, share: r(x.share, unit / 2) })) },
    cn: { ...p.cn, rate: r(p.cn.rate, unit / 2), beats: p.cn.beats.slice(0, 2) }, micro: { rate: r(p.micro.rate), gapsMs: p.micro.gapsMs.map((g) => r(g, unit * 50)) },
    flow: p.flow.map((f) => r(f, unit * 2.5)), tempo: { ...p.tempo, bpm: r(p.tempo.bpm, unit * 50) },
  };
}
const GRAINS: Record<string, (p: Blueprint['hard'][number]) => Blueprint['hard'][number]> = { now: (p) => p, mid: (p) => blur(p, 0.1, 4), coarse: (p) => blur(p, 0.2, 2) };

const songs: { data: BmsChartData; steps: ReturnType<typeof stepsOf>; sections: HardSection[]; hard: Blueprint['hard']; parts: Profile[]; drill: ReturnType<typeof makeDrill> }[] = [];
for (const file of readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => /\.(bms|bme|bml)$/i.test(f))) {
  let data;
  try {
    ({ data } = readBmsChart(new Uint8Array(readFileSync(join(root, file)))));
  } catch {
    continue;
  }
  if (data.notes.length < 400) continue;
  const analysis = analyzeSong(data);
  const exact = makeBlueprint(data, { songId: '', chartId: '', title: '', artist: '', level: '' }, LOCAL_FILE, analysis);
  if (exact.hard.length === 0) continue;
  const drill = makeDrill({ ...exact, hard: exact.hard.map(GRAINS[grain]) }, 'same', 104729 + 17);
  songs.push({ data, steps: stepsOf(data.notes), sections: analysis.sections, hard: exact.hard, parts: drill.parts.map((p) => profileOf(drill.data, p.fromBeat, p.toBeat)), drill });
}
const mean = (v: readonly number[]) => v.reduce((s, x) => s + x, 0) / Math.max(1, v.length);
const distance = (parts: readonly Profile[], hard: readonly Profile[]) => mean(parts.map((p) => Math.min(...hard.map((h) => featureDistance(h, p)))));

const kept = mean(songs.flatMap((s) => s.drill.parts.map((p, i) => mean(compareFeatures(s.hard[p.hard], s.parts[i]).map((f) => (f.ok ? 1 : 0))))));
const first = mean(songs.map((s) => (songs.every((o) => o === s || distance(s.parts, o.hard) >= distance(s.parts, s.hard)) ? 1 : 0)));
console.log(`粒度 ${grain}: ${songs.length}譜面 特徴の保持 ${(100 * kept).toFixed(1)}% 元の譜面を特徴で当てる ${(100 * first).toFixed(0)}%`);

// 配置の近さ。元の曲に対する値が、特徴の近い別の曲に対する値より高ければ、配置が漏れている
const near = (s: (typeof songs)[number]) => songs.filter((o) => o !== s).sort((a, b) => distance(s.parts, a.hard) - distance(s.parts, b.hard)).slice(0, 3);
const closeness = (s: (typeof songs)[number], other: (typeof songs)[number]) => {
  const found = s.drill.parts.slice(0, 4).map((p) => {
    const at = other === s ? other.sections[p.hard] : other.sections[p.hard % other.sections.length];
    return compareRegions({ data: s.drill.data, ...p }, { data: other.data, fromBeat: at.fromBeat, toBeat: at.toBeat }, other.steps.filter((x) => x.beat >= at.fromBeat && x.beat < at.toBeat));
  });
  return { move: mean(found.map((f) => f.moveOverlap)), run: mean(found.map((f) => f.sharedRun)) };
};
const own = songs.map((s) => closeness(s, s));
const others = songs.map((s) => near(s).map((o) => closeness(s, o)));
const line = (label: string, v: { move: number; run: number }[]) => console.log(`  ${label}: 指の動きの一致 ${mean(v.map((x) => x.move)).toFixed(4)} 並びの続き ${mean(v.map((x) => x.run)).toFixed(2)} 打`);
line('元の曲の同じ難所と', own);
line('特徴の近い別の曲と', others.flat());
// 決め手: 同じ特徴から作った別のドリルとの近さ。元の曲がこれより近くなければ、元の配置は「その特徴を持つ無数の譜面の1つ」でしかない
line('同じ特徴から作った別のドリルと', songs.map((s) => {
  const twin = makeDrill({ hard: s.hard, overall: { mainLoad: 'density' } } as Blueprint, 'same', 611953 + 101);
  const found = s.drill.parts.slice(0, 4).flatMap((p) => {
    const q = twin.parts.find((x) => x.hard === p.hard);
    return q ? [compareRegions({ data: s.drill.data, ...p }, { data: twin.data, ...q }, stepsOf(twin.data.notes).filter((x) => x.beat >= q.fromBeat && x.beat < q.toBeat))] : [];
  });
  return { move: mean(found.map((f) => f.moveOverlap)), run: mean(found.map((f) => f.sharedRun)) };
}));
// 配置の近さだけで、元の曲と近い3曲の中から元の曲を選べるか（まぐれなら 25%）
const rank = (key: 'move' | 'run') => mean(songs.map((_, i) => { const best = Math.max(...others[i].map((o) => o[key])); return own[i][key] > best ? 1 : own[i][key] === best ? 1 / (1 + others[i].filter((o) => o[key] === best).length) : 0; }));
console.log(`  配置の近さだけで4曲から元を当てる（まぐれ 25%）: 指の動き ${(100 * rank('move')).toFixed(0)}% 並びの続き ${(100 * rank('run')).toFixed(0)}%`);
const numbers = songs.flatMap((s) => s.hard.map((h, i) => (JSON.stringify(h).match(/\d+(\.\d+)?/g)?.length ?? 0) / Math.max(1, s.data.notes.filter((n) => n.t >= s.sections[i].fromBeat && n.t < s.sections[i].toBeat).length)));
console.log(`  難所1つの Blueprint の数値の数は、ノーツ数の ${mean(numbers).toFixed(2)} 倍`);
