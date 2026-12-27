import { PHRASE_MEASURES, buildRensaraMeasure, runBeats } from './rensaraPhrase';
import type { ChartNote, GeneratorConfig } from './types';

interface OverlayContext {
  leadInBeats: number;
  startMeasure: number;
  measureCount: number;
  timeAt: (beat: number) => number;
  bpmAt: (measure: number) => number;
  nextId: () => number;
}

const SAME_BEAT = 1e-3;

/**
 * 鍵盤の譜面に連皿を重ねる。連皿の間は、皿と同時の鍵盤だけを、型ごとの割合まで残す。
 * CN は押さえたままにする。
 */
export function overlayRensara(
  notes: readonly ChartNote[],
  config: GeneratorConfig,
  ctx: OverlayContext
): ChartNote[] {
  const out: ChartNote[] = [];
  const byMeasure = new Map<number, ChartNote[]>();
  for (const n of notes) {
    const m = Math.floor((n.t - ctx.leadInBeats) / 4 + SAME_BEAT);
    const list = byMeasure.get(m);
    if (list) list.push(n);
    else byMeasure.set(m, [n]);
  }
  for (let m = ctx.startMeasure; m < ctx.startMeasure + ctx.measureCount; m++) {
    const own = byMeasure.get(m) ?? [];
    const block = Math.floor(m / PHRASE_MEASURES);
    const alternate = config.rensaraOverlay === 'alternate';
    if (alternate && block % 2 === 1) {
      out.push(...own);
      continue;
    }
    const phrase = alternate ? block / 2 : block;
    const head = ctx.leadInBeats + m * 4;
    const bpm = ctx.bpmAt(m);
    const runs = buildRensaraMeasure(config, bpm, phrase, m % PHRASE_MEASURES, alternate);
    const keys = own.filter((n) => n.l !== 0);
    const dropped = new Set<ChartNote>();
    const secondsPerBeat = 60 / bpm;
    for (const run of runs) {
      const beats = runBeats(run);
      for (const b of beats) {
        out.push({ id: ctx.nextId(), t: head + b, timeMs: ctx.timeAt(head + b), l: 0, type: 0 });
      }
      const margin = 0.5 / run.perBeat;
      const inside = keys.filter((n) => {
        const at = n.t - head;
        return n.type === 0 && at > run.from - margin && at < run.to + margin;
      });
      const together = inside.filter((n) => beats.some((b) => Math.abs(b - (n.t - head)) < SAME_BEAT));
      for (const n of inside) dropped.add(n);
      const target = Math.round(
        config.density * run.keyShare * (run.to - run.from + 1 / run.perBeat) * secondsPerBeat
      );
      // 8分の位置を優先して残す
      const order = (n: ChartNote) => {
        const eighth = Math.abs((n.t - head) * 2 - Math.round((n.t - head) * 2)) < SAME_BEAT;
        return (eighth ? 0 : 0.35) + ((n.id * 0x9e3779b1) >>> 0) / 2 ** 32;
      };
      for (const n of together.sort((a, b) => order(a) - order(b)).slice(0, target)) dropped.delete(n);
    }
    out.push(...keys.filter((n) => !dropped.has(n)));
  }
  return out;
}
