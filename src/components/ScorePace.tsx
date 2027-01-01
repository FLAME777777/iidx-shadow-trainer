import { exAt } from '../engine/playAnalysis';
import type { BestRun } from '../engine/playAnalysis';
import type { JudgeLiveSnapshot, ScoreTarget } from '../engine/types';
import { Live } from '../liveStore';
import type { LiveStore } from '../liveStore';
import { CHART_COLORS } from './chartColors';

const TARGET_RATES: Record<ScoreTarget, number> = { MAX: 1, 'MAX-': 17 / 18, AAA: 8 / 9, AA: 7 / 9, A: 6 / 9 };
const BORDERS = [['AAA', 8 / 9], ['AA', 7 / 9], ['A', 6 / 9], ['B', 5 / 9]] as const;

interface ScorePaceProps {
  store: LiveStore<JudgeLiveSnapshot>;
  best: BestRun | null;
  target: ScoreTarget;
  /** 今の譜面時刻 */
  nowMs: () => number;
}

/** プレイ中の縦のスコアグラフ。今回・自己ベスト・目標を、同じ時点どうしで比べる */
export function ScorePace({ store, best, target, nowMs }: ScorePaceProps) {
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
        const rival = bestNow ?? targetNow;
        const diff = j.exScore - rival;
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
              <strong>{diff > 0 ? `+${diff}` : diff < 0 ? `−${-diff}` : '±0'}</strong>
            </div>
          </>
        );
      }}</Live>
    </aside>
  );
}
