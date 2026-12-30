import { useState } from 'react';
import type { SavedFrameReport } from '../engine/frameReports';
import { copyText } from '../platform/files';

/** コマの乱れの記録は、プレイのたびに自動で残っている。ここは、それを取り出すだけ */
export function FrameReportNote({ reports }: { reports: readonly SavedFrameReport[] }) {
  const [copied, setCopied] = useState(false);
  const [last] = reports;
  const copy = async () => {
    await copyText(JSON.stringify({ browser: navigator.userAgent, reports }));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };
  return (
    <>
      {' '}／ 前回のプレイ {last.hz}Hz・{last.hitchCount === 0 ? 'コマ落ちなし' : `コマ落ち ${last.hitchCount}回（最大 ${last.worstGapMs}ms）`}{' '}
      <button className="btn btn-sm" title="記録は、プレイのたびに自動で残っています。このボタンは、残っている分をまとめて取り出します" onClick={() => void copy()}>
        {copied ? 'コピーしました' : `ラグの記録をコピー（直近 ${reports.length} 回分）`}
      </button>
    </>
  );
}
