import { describe, expect, it } from 'vitest';
import { FrameLog } from '../frameLog';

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
