import { TARGET_RATES, exAt } from '../engine/playAnalysis';
import type { BestRun } from '../engine/playAnalysis';
import type { JudgeLiveSnapshot, ScoreTarget } from '../engine/types';
import { Live } from '../liveStore';
import type { LiveStore } from '../liveStore';
import type { RivalScore } from '../app/useRivalBest';
import { CHART_COLORS } from './chartColors';

const BORDERS = [['AAA', 8 / 9], ['AA', 7 / 9], ['A', 6 / 9], ['B', 5 / 9]] as const;

const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0');

interface ScorePaceProps {
  store: LiveStore<JudgeLiveSnapshot>;
  best: BestRun | null;
  target: ScoreTarget;
  /** カードには最後の点しかないので、進みに比例させて比べる */
  rival?: RivalScore | null;
  /** 今の譜面時刻 */
  nowMs: () => number;
}

/** プレイ中の縦のスコアグラフ。今回・自己ベスト・目標を、同じ時点どうしで比べる */
export function ScorePace({ store, best, target, rival = null, nowMs }: ScorePaceProps) {
  return (
    <aside className="score-pace" aria-label="スコアグラフ">
      <Live store={store}>{(j) => {
        const max = j.maxPossibleEx;
        const bestNow = best ? exAt(best.curve, nowMs()) : null;
        const targetNow = Math.floor(j.judgedCount * 2 * TARGET_RATES[target]);
        const bars = [
          { id: 'mine', label: '今回', now: j.exScore, final: null, color: CHART_COLORS.mine },
          { id: 'best', label: 'ベスト', now: bestNow, final: best?.exScore ?? null, color: CHART_COLORS.best },
          { id: 'target', label: target, now: targetNow, final: Math.ceil(max * TARGET_RATES[target]), color: '#64748b' },
        ];
        const diff = j.exScore - (bestNow ?? targetNow);
        const rivalDiff = rival && max > 0 ? j.exScore - Math.floor((rival.exScore * j.judgedCount * 2) / max) : null;
        return (
          <>
            <div className="score-pace-plot">
              {BORDERS.map(([name, rate]) => <span key={name} className="score-pace-border" style={{ bottom: `${rate * 100}%` }}>{name}</span>)}
              {bars.map((b) => (
                <div key={b.id} className="score-pace-bar">
                  {b.final !== null && <u style={{ height: `${(b.final / max) * 100}%`, borderColor: b.color }} />}
                  {b.now !== null && <i style={{ height: `${(b.now / max) * 100}%`, background: b.color }} />}
                </div>
              ))}
            </div>
            <div className="score-pace-names">{bars.map((b) => <span key={b.id}>{b.label}</span>)}</div>
            <div className="score-pace-diff">
              <small>{best ? 'ベストとの差' : `${target} との差`}</small>
              <strong>{signed(diff)}</strong>
            </div>
            {rivalDiff !== null && <div className="score-pace-diff rival"><small>{rival!.name}</small><strong>{signed(rivalDiff)}</strong></div>}
          </>
        );
      }}</Live>
    </aside>
  );
}
