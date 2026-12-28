import { useEffect, useMemo, useState } from 'react';
import { songKeyOf, termsOf } from '../engine/runIndex';
import { loadRunBundle } from '../engine/runStore';
import type { RunBundle, RunRecord } from '../engine/runTypes';
import type { PlayResultPayload, PlaySide } from '../engine/types';
import { loadBestRun, resultOfRun } from '../playResult';
import { ResultView } from './ResultView';
import type { ResultTab } from './ResultView';

interface SavedRunResultProps {
  record: RunRecord;
  runs: readonly RunRecord[];
  side: PlaySide;
  onReplay: (bundle: RunBundle) => void;
  /** 前後のプレイへ移る */
  onSelect: (record: RunRecord) => void;
  startTab: ResultTab;
  onTab: (tab: ResultTab) => void;
  onClose: () => void;
}

/** 保存してある記録のリザルト。スコアグラフでは、そのプレイより前の自己ベストと比べる */
export function SavedRunResult({ record, runs, side, onReplay, onSelect, startTab, onTab, onClose }: SavedRunResultProps) {
  const order = useMemo(() => runs.toSorted((a, b) => a.startedAt.localeCompare(b.startedAt)), [runs]);
  const index = order.findIndex((r) => r.id === record.id);
  const go = (to: RunRecord | undefined) => (to ? () => onSelect(to) : null);
  const [loaded, setLoaded] = useState<{ bundle: RunBundle; result: PlayResultPayload } | 'error' | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const bundle = await loadRunBundle(record);
        const best = await loadBestRun(runs, songKeyOf(record), termsOf(record), record);
        if (alive) setLoaded(bundle ? { bundle, result: resultOfRun(bundle, best) } : 'error');
      } catch {
        if (alive) setLoaded('error');
      }
    })();
    return () => {
      alive = false;
    };
  }, [record, runs]);

  if (loaded === null || loaded === 'error') {
    return (
      <div className="modal-backdrop" onClick={onClose}>
        <div className="modal-card" onClick={(e) => e.stopPropagation()}>
          <p role="status">{loaded === null ? 'リザルトを読み込んでいます…' : 'この記録の打鍵が見つからないため、リザルトを開けません。'}</p>
          <button className="btn btn-sm" onClick={onClose}>閉じる</button>
        </div>
      </div>
    );
  }
  return (
    <ResultView
      result={loaded.result}
      run={loaded.bundle}
      side={side}
      playedAt={record.startedAt}
      startTab={startTab}
      onTab={onTab}
      onPrevious={go(order[index - 1])}
      onNext={index < 0 ? null : go(order[index + 1])}
      dailyPlaySec={0}
      dailyPressCount={0}
      continuousPlaySec={0}
      breakReminderMinutes={0}
      onOpenAnalytics={onClose}
      onRetrySame={onClose}
      onRetryShuffled={null}
      onNextNewSeed={onClose}
      onReplay={() => onReplay(loaded.bundle)}
      onResetBreakTimer={onClose}
      onClose={onClose}
    />
  );
}
