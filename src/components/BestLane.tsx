import { useEffect, useMemo, useState } from 'react';
import { chartFromNotes } from '../engine/chartFromNotes';
import { ReplayPlayer } from '../engine/replay';
import { loadRunBundle } from '../engine/runStore';
import type { RunBundle, RunRecord } from '../engine/runTypes';
import type { PlaySettings } from '../engine/types';
import { GhostCanvas } from './GhostCanvas';
import { PLACEMENT_LABELS } from './placementOptions';

interface BestLaneProps {
  /** 並べる記録。なければ null */
  record: RunRecord | null;
  settings: PlaySettings;
  nowMs: () => number;
}

/** 自己ベストのプレイを、横のレーンで同時に流す */
export function BestLane({ record, settings, nowMs }: BestLaneProps) {
  const [bundle, setBundle] = useState<RunBundle | null>(null);
  useEffect(() => {
    let alive = true;
    void (record ? loadRunBundle(record).catch(() => null) : Promise.resolve(null)).then((b) => alive && setBundle(b));
    return () => {
      alive = false;
    };
  }, [record]);
  const ghost = useMemo(
    () => bundle && { chart: chartFromNotes({ config: bundle.record.config, source: bundle.record.source, ...bundle.chart }), createPlayer: () => new ReplayPlayer(bundle) },
    [bundle]
  );
  if (!ghost || !bundle) return null;
  const { placement, digest, startedAt } = bundle.record;
  return (
    <aside className="opponent-lane" aria-label="自己ベストのレーン">
      <div className="opponent-head"><strong>自己ベスト</strong><span className="panel-sub">EX {digest.exScore}</span></div>
      <GhostCanvas {...ghost} settings={settings} nowMs={nowMs} />
      <span className="panel-sub">{PLACEMENT_LABELS[placement]} ／ {new Date(startedAt).toLocaleDateString('ja-JP')}</span>
    </aside>
  );
}
