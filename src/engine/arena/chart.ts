import { isReduced } from '../arrange';
import { bmsToChart, unpackBms } from '../bms/bmsChart';
import { computeChartHash } from '../chartHash';
import { generateChart } from '../generator';
import { buildPlayChart } from '../playChart';
import { cleanSource } from '../runArchive';
import { sanitizeGeneratorConfig } from '../share';
import type { ChartData, PlacementOption } from '../types';
import { MAX_MEASURES } from './protocol';
import type { ArenaSource } from './protocol';

/** 出どころから、配置をかける前の譜面を作る。BMS は中身（data）が要る */
export function chartOfSource(source: ArenaSource, data?: unknown): ChartData {
  if (source.kind === 'bms') return bmsToChart(unpackBms(data), source);
  return generateChart(source.config);
}

/** 届いた出どころを、範囲を確かめて作り直す */
export function cleanArenaSource(raw: unknown): ArenaSource {
  const kind = typeof raw === 'object' && raw !== null && 'kind' in raw ? raw.kind : null;
  if (kind === 'bms') return cleanSource(raw);
  if (kind !== 'generated') throw new Error('譜面の指定が読めません');
  const config = sanitizeGeneratorConfig((raw as { config: unknown }).config);
  if (config.infinite) throw new Error('エンドレスの譜面では対戦できません');
  if (config.measures > MAX_MEASURES) throw new Error(`対戦できるのは ${MAX_MEASURES} 小節までです`);
  if (isReduced(config)) throw new Error('鍵盤やノーツを減らす設定は、アリーナでは使えません');
  return { kind, config };
}

export const placeChart = (base: ChartData, placement: PlacementOption, seed: number): ChartData => buildPlayChart(base, placement, seed).chart;
export const placedHash = (base: ChartData, placement: PlacementOption, seed: number): string => computeChartHash(placeChart(base, placement, seed));
