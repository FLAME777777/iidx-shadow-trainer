import { createArranger } from './arrange';
import { createPlacementProcessor, rebuildMeasureStats, resolveEffectiveJackGuardMs } from './generator';
import type { PlacementProcessor } from './generator';
import type { ChartData, ChartNote, GeneratorConfig, PlacementOption } from './types';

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

/** 鍵盤を丸ごと入れ替えるだけの配置。1曲を通して並びが変わらない */
const FIXED_PLACEMENTS: readonly PlacementOption[] = ['regular', 'mirror', 'random', 'r-random'];

/**
 * 左の鍵盤から順に、元の譜面の何番の鍵盤が来ているか。ノーツごとに配置を引き直すものは null。
 * 使わない鍵盤は 0 にする。
 */
export function laneOrderOf(config: GeneratorConfig, placement: PlacementOption, placementSeed: number): number[] | null {
  if (!FIXED_PLACEMENTS.includes(placement)) return null;
  const { process } = createPlacementProcessor(placement, placementSeed, 0, 0, config);
  const lanes = config.keyLanes ?? [1, 2, 3, 4, 5, 6, 7];
  const placed = process(lanes.map((l, i): ChartNote => ({ id: i, t: i, l, type: 0, timeMs: i * 1000 })));
  const order = new Array<number>(7).fill(0);
  placed.forEach((n, i) => {
    order[n.l - 1] = lanes[i];
  });
  return order;
}
