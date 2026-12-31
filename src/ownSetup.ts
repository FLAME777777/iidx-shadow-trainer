import type { TraitTag } from './engine/chartTraits';
import type { ChartData, GeneratorConfig, PlaySettings } from './engine/types';

/** アリーナと大会が、部屋や大会の決まりに合わせて書き換える設定 */
const BORROWED = ['placement', 'placementSeed', 'gaugeType', 'gaugeShift', 'judgeTiming', 'playbackRate', 'judgeEnabled', 'autoStepUpEnabled'] as const satisfies readonly (keyof PlaySettings)[];

export interface OwnSetup {
  settings: Pick<PlaySettings, (typeof BORROWED)[number]>;
  genConfig: GeneratorConfig;
  bmsChart: ChartData | null;
  targetTags: TraitTag[];
  presetId: string;
}

/** 緑数字や音量など、ほかの設定は遊んでいる間の変更をそのまま残す */
export const pickBorrowed = (settings: PlaySettings): OwnSetup['settings'] =>
  Object.fromEntries(BORROWED.map((key) => [key, settings[key]])) as OwnSetup['settings'];
