import { createArranger } from './arrange';
import { createPlacementProcessor, rebuildMeasureStats, resolveEffectiveJackGuardMs } from './generator';
import type { PlacementProcessor } from './generator';
import type { ChartData, PlacementOption } from './types';

/** 生成した譜面に、配置オプションと分解・変形をかけて、実際に流れる譜面にする */
export function buildPlayChart(base: ChartData, placement: PlacementOption, placementSeed: number): { chart: ChartData; processor: PlacementProcessor } {
  const { config, leadInBeats } = base;
  const guard = resolveEffectiveJackGuardMs(config.sranGuardMs, config.jackMode);
  const placer = createPlacementProcessor(placement, placementSeed, guard, leadInBeats, config);
  const arrange = createArranger(config, leadInBeats, guard);
  const processor: PlacementProcessor = { process: (notes) => arrange(placer.process(notes)) };
  const notes = processor.process(base.notes);
  const recount = placement === 'all-scratch' || placement === 'no-scratch' || config.scratchKeys || config.arrange;
  const measureStats = recount ? rebuildMeasureStats(base.measureStats, notes, leadInBeats) : base.measureStats.map((s) => ({ ...s }));
  return { chart: { ...base, notes, measureStats }, processor };
}
