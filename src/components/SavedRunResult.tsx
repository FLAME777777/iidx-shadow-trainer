import { useEffect, useState } from 'react';
import { loadRunBundle } from '../engine/runStore';
import type { RunBundle, RunRecord } from '../engine/runTypes';
import type { PlayResultPayload, PlaySide } from '../engine/types';
import { findBestRun, loadBestRun, resultOfRun } from '../playResult';
import { ResultView } from './ResultView';

interface SavedRunResultProps {
  record: RunRecord;
  runs: readonly RunRecord[];
  side: PlaySide;
  onReplay: (bundle: RunBundle) => void;
  onClose: () => void;
}

/** 保存してある記録のリザルト。スコアグラフでは、そのプレイより前の自己ベストと比べる */
export function SavedRunResult({ record, runs, side, onReplay, onClose }: SavedRunResultProps) {
  const [loaded, setLoaded] = useState<{ bundle: RunBundle; result: PlayResultPayload } | 'error' | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const bundle = await loadRunBundle(record);
        const best = await loadBestRun(findBestRun(runs, record.chartHash, record.judgeTiming?.id ?? 'normal', record.id));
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
