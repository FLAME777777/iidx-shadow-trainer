import type { TargetLamp } from '../bms/bmsPlay';
import { storageKey } from '../identity';
import { GENERATOR_VERSION } from '../limits';
import type { RunRecord } from '../runTypes';
import { ABILITY_VERSION } from './settings';
import { isSelectGauge } from '../gaugeShift';
import type { ClearLamp, GeneratorConfig, SelectGauge } from '../types';
import type { Domain } from './domains';
import type { Practice, PracticeStage } from './practice';
import { storage } from '../../platform/storage';

/**
 * 練習譜面を出したときの見込みを残しておき、あとで実際の結果と比べる。
 * 見込み 85%・65% が本当に合っているかは、生成した譜面での実績でしか確かめられない。
 */
export interface PracticeEntry {
  at: string;
  domain: Domain;
  stage: PracticeStage;
  axis: string;
  /** GENERATOR_VERSION と設定から決まる、譜面の鍵 */
  chart: string;
  model: string;
  /** アプリにあるゲージごとの、取れる見込み */
  chances: Record<SelectGauge, number>;
}

const KEY = storageKey('practice-log');
const MAX = 500;

export const GAUGE_LAMPS: Record<SelectGauge, TargetLamp> = { normal: 'CLEAR', hard: 'HARD', 'ex-hard': 'EX-HARD' };
const ORDER: readonly ClearLamp[] = ['FAILED', 'ASSIST CLEAR', 'EASY CLEAR', 'CLEAR', 'HARD CLEAR', 'EX-HARD CLEAR', 'FULL COMBO'];
const NEEDED: Record<SelectGauge, ClearLamp> = { normal: 'CLEAR', hard: 'HARD CLEAR', 'ex-hard': 'EX-HARD CLEAR' };

/** 設定は項目の順番が変わりうるので、並べ替えてから鍵にする */
const chartKey = (config: GeneratorConfig, generator: string): string =>
  `${generator}:${JSON.stringify(Object.entries(config).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)))}`;

export const entryOf = (practice: Practice, axis: string, domain: Domain, now: number): PracticeEntry => ({
  at: new Date(now).toISOString(), domain, stage: practice.stage, axis,
  chart: chartKey(practice.spec.config, GENERATOR_VERSION), model: ABILITY_VERSION, chances: practice.chances,
});

export function loadPractices(): PracticeEntry[] {
  try {
    const raw: unknown = JSON.parse(storage.getItem(KEY) ?? '[]');
    return Array.isArray(raw) ? (raw as PracticeEntry[]) : [];
  } catch {
    return [];
  }
}

export function logPractice(entry: PracticeEntry): void {
  try {
    storage.setItem(KEY, JSON.stringify([...loadPractices(), entry].slice(-MAX)));
  } catch {
    // 残せなくても、練習はできる
  }
}

export interface PracticeCheck {
  stage: PracticeStage;
  attempts: number;
  cleared: number;
  /** 見込みの合計。当たっていれば cleared とほぼ同じになる */
  expected: number;
}

/** 見込みは「初めて遊ぶ譜面」のものなので、1つの譜面につき、最初に通したプレイだけを数える */
export function checkPractices(entries: readonly PracticeEntry[], runs: readonly RunRecord[]): PracticeCheck[] {
  const first = new Map<string, RunRecord>();
  for (const r of runs) {
    if (r.source || r.outcome !== 'full' || r.initialRate !== 1 || r.controls.length > 0 || r.entry.clearLamp === 'PRACTICE') continue;
    const key = chartKey(r.config, r.versions.generator);
    const before = first.get(key);
    if (!before || r.startedAt < before.startedAt) first.set(key, r);
  }
  const checks = new Map<PracticeStage, PracticeCheck>((['warmup', 'main'] as const).map((stage) => [stage, { stage, attempts: 0, cleared: 0, expected: 0 }]));
  const seen = new Set<string>();
  for (const e of entries) {
    const run = first.get(e.chart);
    if (!run || run.startedAt < e.at || seen.has(e.chart)) continue;
    seen.add(e.chart);
    const check = checks.get(e.stage)!;
    // NORMAL より下まで移ったプレイは、NORMAL を取りにいって届かなかったものとして数える
    const gauge = isSelectGauge(run.entry.gaugeType) ? run.entry.gaugeType : 'normal';
    check.attempts++;
    check.expected += e.chances[gauge];
    if (ORDER.indexOf(run.entry.clearLamp) >= ORDER.indexOf(NEEDED[gauge])) check.cleared++;
  }
  return [...checks.values()];
}
