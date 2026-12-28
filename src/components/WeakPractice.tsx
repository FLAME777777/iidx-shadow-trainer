import { useContext, useState } from 'react';
import { askAbility } from '../engine/ability/client';
import { RULERS } from '../engine/ability/domains';
import type { PracticeStage, WeakPoint } from '../engine/ability/practice';
import type { BmsRadarAxis } from '../engine/bms/bmsRadar';
import type { CountermeasureLaunchSpec } from '../engine/types';
import { DomainContext } from '../useAbility';
import { useLibraryStatus } from '../useBmsLibrary';

const STAGES: { id: PracticeStage; label: string }[] = [
  { id: 'warmup', label: '慣らし（見込み 85%）' },
  { id: 'main', label: '本番（見込み 65%）' },
];

/** 苦手な傾向ごとに、生成した練習譜面と、練習後にもう一度挑む譜面を並べる */
export function WeakPractice({ points, onLaunchSpec }: { points: readonly WeakPoint[]; onLaunchSpec: (spec: CountermeasureLaunchSpec) => void }) {
  const domain = useContext(DomainContext);
  const { revision } = useLibraryStatus();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const start = async (axis: BmsRadarAxis, stage: PracticeStage) => {
    setBusy(true);
    setError(null);
    try {
      const practice = await askAbility('practice', { axis, stage }, revision, domain);
      if (practice.missed) setNote(`${RULERS[domain].axisLabels[axis]}の濃い譜面を作れませんでした。もう一度押すと、別の譜面で試します。`);
      else onLaunchSpec(practice.spec);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <h3 className="folder-heading">苦手を埋める練習</h3>
      {points.length === 0 && <p className="panel-sub">苦手だと言い切れる傾向は、まだありません。</p>}
      {points.length > 0 && (
        <p className="panel-sub">苦手な傾向だけを濃くした譜面を生成します。難しさは、作った譜面をあなたの地力と比べて決めます。練習したら、下の譜面にもう一度挑んでください。</p>
      )}
      {error && <div className="error-text" role="alert">{error}</div>}
      {note && <p className="panel-sub" role="status">{note}</p>}
      {points.map((p) => (
        <section key={p.axis} className="weak-card">
          <div className="bms-tools">
            <strong>{RULERS[domain].axisLabels[p.axis]}</strong>
            <span className="panel-sub">−{Math.abs(p.steps).toFixed(1)}段</span>
            {STAGES.map((s) => (
              <button key={s.id} className="btn btn-sm btn-primary" disabled={busy} onClick={() => void start(p.axis, s.id)}>
                {s.label}
              </button>
            ))}
          </div>
          {p.retry.length > 0 && (
            <ul className="weak-retry">
              {p.retry.map(({ chart, lamp, chance }) => (
                <li key={chart.key}>
                  <span className="bms-level">{chart.features.levelLabel ?? `≒${RULERS[domain].label(chart.features.difficulty)}`}</span> {chart.title}
                  <span className="panel-sub"> {chart.best} → {lamp} の見込み {Math.round(chance * 100)}%</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </>
  );
}
