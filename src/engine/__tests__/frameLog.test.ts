import { afterEach, describe, expect, it, vi } from 'vitest';
import { FrameLog } from '../frameLog';
import { REPORTS_KEPT, loadFrameReports, saveFrameReport } from '../frameReports';
import { generateChart } from '../generator';
import { DEFAULT_GENERATOR_CONFIG } from '../share';

describe('コマの記録', () => {
  const play = (gapAt: (i: number) => number, slipAt: (i: number) => number = () => 0) => {
    const log = new FrameLog();
    let [at, chart] = [0, 0];
    for (let i = 0; i < 200; i++) {
      at += gapAt(i);
      chart += gapAt(i) + slipAt(i);
      log.frame(at, chart, 1, 0.5);
    }
    return log;
  };

  it('そろっていれば乱れは0で、更新の速さが分かる', () => {
    expect(play(() => 1000 / 120).report()).toMatchObject({ hz: 120, hitchCount: 0, hitches: [] });
  });

  it('120Hz で1コマ飛んだだけでも数える', () => {
    const r = play((i) => (i === 50 ? 1000 / 60 : 1000 / 120)).report()!;
    expect(r).toMatchObject({ hitchCount: 1, worstGapMs: 16.7 });
    expect(r.hitches[0].slipMs).toBe(0);
  });

  it('コマはそろっていても、譜面の時計が飛べば数える', () => {
    const r = play(() => 8, (i) => (i === 90 ? -12 : 0)).report()!;
    expect(r.hitches).toMatchObject([{ slipMs: -12, gapMs: 8 }]);
  });

  it('止めていた時間は数えず、短すぎるプレイは報告しない', () => {
    const log = play(() => 8);
    log.pause();
    log.frame(99_999, 1600, 1, 0.5);
    expect(log.report()!.hitchCount).toBe(0);
    log.reset();
    expect(log.report()).toBeNull();
  });
});

describe('コマの記録の保存', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('プレイのたびに新しい順で残し、古い分から捨てる', () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
    vi.stubGlobal('screen', { width: 1, height: 1 });
    vi.stubGlobal('devicePixelRatio', 1);
    const chart = generateChart({ ...DEFAULT_GENERATOR_CONFIG, measures: 16 });
    const report = { frames: 100, hz: 120, hitchCount: 0, worstGapMs: 9, maxWorkMs: 1, hitches: [] };
    for (let i = 0; i < REPORTS_KEPT + 5; i++) saveFrameReport({ ...report, frames: 100 + i }, chart);
    const all = loadFrameReports();
    expect(all).toHaveLength(REPORTS_KEPT);
    expect(all[0].frames).toBe(100 + REPORTS_KEPT + 4);
    kept.clear();
    expect(loadFrameReports()).toEqual([]);
  });
});
