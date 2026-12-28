import { useState } from 'react';
import { exAt } from '../engine/playAnalysis';
import type { PlayResultPayload } from '../engine/types';
import { CHART_COLORS } from './chartColors';
import { ScrubChart } from './ScrubChart';

/** その時点での EX スコアの差。＋なら今回のほうが上 */
const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0');

/** 今回と自己ベストの、スコアの伸び方を重ねる */
export function ScoreGraph({ result }: { result: Pick<PlayResultPayload, 'analysis' | 'best' | 'snapshot' | 'chartDurationMs'> }) {
  const { analysis, best, snapshot, chartDurationMs } = result;
  const [at, setAt] = useState<number | null>(null);
  const time = at ?? chartDurationMs;
  const max = snapshot.maxPossibleEx;
  const mine = exAt(analysis.curve, time);
  const theirs = best && exAt(best.curve, time);
  const text = `${(time / 1000).toFixed(1)}秒 今回 ${mine}${theirs === null ? '' : ` 自己ベスト ${theirs} 差 ${signed(mine - theirs)}`}`;
  const end = { x: chartDurationMs, y: 0 };
  const line = (curve: typeof analysis.curve) => [...curve.map((p) => ({ x: p.timeMs, y: p.ex })), { ...end, y: curve[curve.length - 1].ex }];
  return (
    <ScrubChart
      label="スコアの伸び方"
      valueText={text}
      lines={[
        { id: 'mine', label: '今回', color: CHART_COLORS.mine, points: line(analysis.curve) },
        ...(best ? [{ id: 'best', label: `自己ベスト（${best.exScore}）`, color: CHART_COLORS.best, points: line(best.curve), secondary: true }] : []),
      ]}
      guides={[{ y: (max * 8) / 9, label: 'AAA' }, { y: (max * 7) / 9, label: 'AA' }, { y: (max * 6) / 9, label: 'A' }]}
      xMax={chartDurationMs}
      yMax={max}
      at={at}
      onScrub={setAt}
      step={chartDurationMs / 100}
      readout={
        <>
          <span>{(time / 1000).toFixed(1)}秒</span>
          <span>今回 <strong>{mine}</strong></span>
          {theirs === null
            ? <span className="panel-sub">この譜面を通した記録は、まだありません</span>
            : <span>自己ベスト <strong>{theirs}</strong>（差 <strong>{signed(mine - theirs)}</strong>）</span>}
        </>
      }
    />
  );
}
