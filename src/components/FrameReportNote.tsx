import { useState } from 'react';
import type { FrameReport } from '../engine/frameLog';
import type { ChartData } from '../engine/types';

/** 直前のプレイのコマの乱れ。引っかかったときに、原因を調べるための記録を取り出せる */
export function FrameReportNote({ report, chart }: { report: FrameReport; chart: ChartData }) {
  const [copied, setCopied] = useState(false);
  const { config } = chart;
  const copy = async () => {
    const text = JSON.stringify({
      ...report,
      build: import.meta.env.DEV ? '開発サーバー' : '本番',
      chart: { mode: config.mode, mixModes: config.mixModes, level: config.level, bpm: config.bpm, measures: config.measures, cnRange: config.cnRange, seed: config.seed },
      screen: { width: screen.width, height: screen.height, ratio: devicePixelRatio, secondMonitor: (screen as Screen & { isExtended?: boolean }).isExtended ?? null },
      browser: navigator.userAgent,
    });
    await navigator.clipboard.writeText(text);
    setCopied(true);
  };
  return (
    <>
      {' '}／ 前回のプレイ {report.hz}Hz・{report.hitchCount === 0 ? 'コマ落ちなし' : `コマ落ち ${report.hitchCount}回（最大 ${report.worstGapMs}ms）`}{' '}
      <button className="btn btn-sm" onClick={() => void copy()}>{copied ? 'コピーしました' : 'ラグの記録をコピー'}</button>
    </>
  );
}
