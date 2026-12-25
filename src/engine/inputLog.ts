import type { InputColumns, InputSample } from './runTypes';

/** プレイ1回分の入力ログ。件数で打ち切らない。 */
export class InputLog {
  private rows: (InputSample & { judged: boolean; watermarkMs: number })[] = [];
  private presses = 0;

  public push(sample: InputSample, judged: boolean, watermarkMs: number): void {
    this.rows.push({ ...sample, judged, watermarkMs });
    if (sample.kind === 'press') this.presses++;
  }

  public clear(): void {
    this.rows = [];
    this.presses = 0;
  }

  public get count(): number {
    return this.rows.length;
  }

  public get pressCount(): number {
    return this.presses;
  }

  public toColumns(): InputColumns {
    const r = this.rows;
    return {
      count: r.length,
      lane: Uint8Array.from(r, (x) => x.lane),
      kind: Uint8Array.from(r, (x) => (x.kind === 'press' ? 0 : 1)),
      source: Uint8Array.from(r, (x) => (x.source === 'keyboard' ? 0 : 1)),
      judged: Uint8Array.from(r, (x) => (x.judged ? 1 : 0)),
      chartMs: Float64Array.from(r, (x) => x.chartMs),
      perfMs: Float64Array.from(r, (x) => x.perfMs),
      deviceMs: Float64Array.from(r, (x) => x.deviceMs ?? Number.NaN),
      quantMs: Float64Array.from(r, (x) => x.quantMs),
      watermarkMs: Float64Array.from(r, (x) =>
        Number.isFinite(x.watermarkMs) ? x.watermarkMs : Number.NaN
      ),
    };
  }
}
