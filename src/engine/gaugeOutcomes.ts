import { replayRun } from './replay';
import { determineClearLamp } from './resultStats';
import type { RunBundle } from './runTypes';
import type { ClearLamp, GaugeSample, GaugeType } from './types';

export interface GaugeOutcome {
  gaugeType: GaugeType;
  lamp: ClearLamp;
  gauge: number;
  deadAtMs: number | null;
  history: readonly GaugeSample[];
}

const GAUGES: readonly GaugeType[] = ['normal', 'hard', 'ex-hard'];

/** 同じ打鍵を、ほかのゲージで遊んでいたらどうなったか。記録やランプは変えない */
export function gaugeOutcomes(bundle: RunBundle): GaugeOutcome[] {
  const { record } = bundle;
  const controls = record.controls.filter((c) => c.type !== 'gauge');
  return GAUGES.map((gaugeType) => {
    const judge = replayRun({ ...bundle, record: { ...record, controls, initialGaugeType: gaugeType, gaugeShift: undefined } });
    const snapshot = judge.getSnapshot();
    return { gaugeType, lamp: determineClearLamp(snapshot, record.outcome === 'full'), gauge: snapshot.gauge, deadAtMs: snapshot.gaugeDeadAtMs, history: [...judge.getGaugeHistory()] };
  });
}
