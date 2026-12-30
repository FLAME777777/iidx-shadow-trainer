import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { setStore } from '../../platform/storage';
import { generateChart } from '../generator';
import { PlaySession } from '../playSession';
import { verifyReplay } from '../replay';
import { exportBackup, importBackup } from '../backup';
import { parseBundle, serializeBundle } from '../runArchive';
import {
  clearRuns,
  deleteRun,
  importLegacyHistory,
  loadRunBundle,
  loadRuns,
  saveRun,
  toPlayHistory,
} from '../runStore';
import type { RunBundle, RunRecord } from '../runTypes';
import { DEFAULT_GENERATOR_CONFIG, DEFAULT_PLAY_SETTINGS } from '../share';

function makeBundle(seed: number, finish = true): RunBundle {
  const out: RunBundle[] = [];
  const chart = generateChart({ ...DEFAULT_GENERATOR_CONFIG, measures: 8, seed });
  const s = new PlaySession(
    () => ({ settings: DEFAULT_PLAY_SETTINGS, rate: 1, gamepadId: 'pad', estimatedHz: 60, appVersion: 't' }),
    (b) => out.push(b)
  );
  s.loadChart(chart, 'regular', 1, 'normal');
  s.resume(0);
  for (const n of chart.notes.filter((_, i) => i % 5 !== 0)) {
    s.input(
      { lane: n.l, kind: 'press', source: 'gamepad', chartMs: n.timeMs + 11.123456789, perfMs: n.timeMs, quantMs: 4 },
      true
    );
  }
  if (finish) s.finish('end', chart.totalDurationMs, 0);
  else s.pause(9999);
  return out[0];
}

async function countCharts(): Promise<number> {
  const runs = (await loadRuns()).filter((r): r is RunRecord => r.kind === 'run');
  let n = 0;
  for (const h of new Set(runs.map((r) => r.chartHash))) {
    if (await loadRunBundle(runs.find((r) => r.chartHash === h)!)) n++;
  }
  return n;
}

beforeEach(clearRuns);
beforeEach(() => setStore({ getItem: () => null, setItem: () => undefined, removeItem: () => undefined }));

describe('プレイ記録の保存', () => {
  it('保存 → 読み込み → 再生で成績が一致する', async () => {
    const b = makeBundle(1);
    await saveRun(b);
    const [rec] = await loadRuns();
    const back = await loadRunBundle(rec as RunRecord);
    expect(back).toEqual(b);
    expect(verifyReplay(back!).matches).toBe(true);
  });

  it('同じ譜面は共有し、最後の1件を消すまで残す', async () => {
    const a = makeBundle(1);
    const b = makeBundle(1);
    await saveRun(a);
    await saveRun(b);
    expect(await countCharts()).toBe(1);
    await deleteRun(a.record.id);
    expect(await loadRunBundle(b.record)).not.toBeNull();
    await deleteRun(b.record.id);
    expect(await loadRunBundle(b.record)).toBeNull();
  });

  it('通しプレイだけを分析用の履歴に出す', async () => {
    const full = makeBundle(1);
    await saveRun(full);
    await saveRun(makeBundle(2, false));
    expect((await loadRuns()).length).toBe(2);
    expect(toPlayHistory(await loadRuns()).map((e) => e.id)).toEqual([full.record.id]);
  });

  it('鍵盤を減らした譜面は履歴に出さず、形だけ変えた譜面は出す', async () => {
    const reduced = makeBundle(1);
    reduced.record.config.arrange = { thin: 2 };
    const shifted = makeBundle(2);
    shifted.record.config.arrange = { shift: 1 };
    await saveRun(reduced);
    await saveRun(shifted);
    expect(toPlayHistory(await loadRuns()).map((e) => e.id)).toEqual([shifted.record.id]);
  });

  it('譜面の ID・BP・コンボ・回数は、前からある記録にも補う', async () => {
    const first = makeBundle(1);
    const second = structuredClone(first);
    second.record.id = second.record.entry.id = 'again';
    await saveRun(first);
    await saveRun(second);
    const history = toPlayHistory(await loadRuns());
    expect(history).toHaveLength(2);
    const { digest, chartHash } = first.record;
    for (const e of history) {
      expect(e).toMatchObject({ chartHash, bp: digest.counts.BAD + digest.counts.POOR, maxCombo: digest.maxCombo, playCount: 2 });
    }
    // 補った項目は保存しない（成績そのものは書き換えない）
    expect((await loadRuns()).every((r) => r.entry.playCount === undefined)).toBe(true);
  });

  it('旧履歴は一度だけ取り込み、消した後に復活しない', async () => {
    const legacy = { ...makeBundle(1).record.entry, id: 'old-1' };
    expect(await importLegacyHistory([])).toBe(0);
    expect(await importLegacyHistory([legacy])).toBe(1);
    expect(toPlayHistory(await loadRuns())).toEqual([legacy]);
    await clearRuns();
    expect(await importLegacyHistory([legacy])).toBe(0);
    expect(await loadRuns()).toEqual([]);
  });
});

describe('書き出しと読み込み', () => {
  it('書き出したファイルから完全に復元でき、二重に読み込んでも増えない', async () => {
    const b = makeBundle(3);
    await saveRun(b);
    const text = await (await exportBackup()).text();
    await clearRuns();
    expect(await importBackup(text)).toMatchObject({ added: 1, skipped: 0, rejected: 0 });
    expect(verifyReplay((await loadRunBundle(b.record))!).matches).toBe(true);
    expect(await importBackup(text)).toMatchObject({ added: 0, skipped: 1, rejected: 0 });
  });

  it('壊れた記録・書き換えた成績を拒否し、無関係なファイルはエラーにする', async () => {
    const line = JSON.parse(serializeBundle(makeBundle(4)));
    expect(() => parseBundle(structuredClone(line))).not.toThrow();
    const score = structuredClone(line);
    score.record.digest.exScore += 1;
    expect(() => parseBundle(score)).toThrow(/一致しません/);
    const hang = structuredClone(line);
    hang.record.finalWatermarkMs = 1e300;
    expect(() => parseBundle(hang)).toThrow(/範囲外/);
    const note = structuredClone(line);
    note.chart.notes[3].l = 7 - note.chart.notes[3].l;
    expect(() => parseBundle(note)).toThrow(/破損/);
    await expect(importBackup('{"a":1}\n')).rejects.toThrow(/書き出したファイル/);
  });
});
