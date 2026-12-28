import type { ChartData } from './types';

/** 同期的に計算できる 64bit 相当の非暗号ハッシュ（16桁16進数）。改ざん防止ではなく同一性確認用。 */
export function hash64Hex(input: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

export type HashableChart = Pick<ChartData, 'leadInBeats' | 'bpmTimeline' | 'notes'>;

/** 実際に流れる譜面（ノーツ・BPM 推移）だけから求める照合用ハッシュ。生成設定には依存しない。 */
export function computeChartHash(chart: HashableChart): string {
  const parts: string[] = [`L${chart.leadInBeats}`];
  for (const s of chart.bpmTimeline) parts.push(`B${s.beat},${s.bpm},${s.timeMs}${s.stop ? ',S' : ''}`);
  for (const n of chart.notes) {
    // HCN・MSS のない譜面では、これまでと同じ値になる
    const extra = `${n.hell ? ',H' : ''}${n.mss === undefined ? '' : `,M${n.mss}`}`;
    parts.push(`${n.id},${n.t},${n.timeMs},${n.l},${n.type},${n.end ?? ''},${n.endTimeMs ?? ''}${extra}`);
  }
  return hash64Hex(parts.join(';'));
}
