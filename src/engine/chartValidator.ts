import type { ChartData } from './types';

export interface ChartValidationIssue {
  code: string;
  severity: 'error' | 'warning';
  noteIndex?: number;
  message: string;
}

export function validateChart(chart: ChartData): ChartValidationIssue[] {
  const issues: ChartValidationIssue[] = [];

  // 1. BPM タイムラインの整合性
  if (chart.bpmTimeline.length === 0) {
    issues.push({ code: 'BPM_EMPTY', severity: 'error', message: 'bpmTimeline が空です。' });
  } else {
    for (let i = 0; i < chart.bpmTimeline.length; i++) {
      const seg = chart.bpmTimeline[i];
      if (!Number.isFinite(seg.bpm) || seg.bpm < 40 || seg.bpm > 400) {
        issues.push({
          code: 'BPM_RANGE',
          severity: 'error',
          message: `bpmTimeline[${i}] の BPM(${seg.bpm}) が範囲外です。`,
        });
      }
      if (i > 0) {
        const prev = chart.bpmTimeline[i - 1];
        if (seg.beat <= prev.beat || seg.timeMs <= prev.timeMs) {
          issues.push({
            code: 'BPM_ORDER',
            severity: 'error',
            message: `bpmTimeline[${i}] の拍または時刻が単調増加していません。`,
          });
        }
      }
    }
  }

  // 2. ノーツ単体・時間順序・同一レーン重複・CN 衝突検査
  const laneLastStartMs = new Array<number>(8).fill(-1e9);
  const laneActiveCnEndMs = new Array<number>(8).fill(-1e9);
  let prevTimeMs = -1e9;

  for (let i = 0; i < chart.notes.length; i++) {
    const n = chart.notes[i];
    if (!Number.isFinite(n.t) || !Number.isFinite(n.timeMs) || n.timeMs < 0) {
      issues.push({
        code: 'NOTE_FINITE',
        severity: 'error',
        noteIndex: i,
        message: `notes[${i}] の時刻/拍が不正です。`,
      });
      continue;
    }
    if (!Number.isInteger(n.l) || n.l < 0 || n.l > 7) {
      issues.push({
        code: 'LANE_RANGE',
        severity: 'error',
        noteIndex: i,
        message: `notes[${i}] のレーン番号(${n.l})が 0..7 の範囲外です。`,
      });
      continue;
    }
    if (n.timeMs + 1e-6 < prevTimeMs) {
      issues.push({
        code: 'TIME_ORDER',
        severity: 'error',
        noteIndex: i,
        message: `notes[${i}] が時刻昇順になっていません (${n.timeMs} < ${prevTimeMs})。`,
      });
    }
    prevTimeMs = n.timeMs;

    if (Math.abs(n.timeMs - laneLastStartMs[n.l]) < 0.5) {
      issues.push({
        code: 'DUPLICATE_NOTE',
        severity: 'error',
        noteIndex: i,
        message: `レーン ${n.l} の時刻 ${n.timeMs.toFixed(1)}ms に重複ノーツがあります。`,
      });
    }

    if (n.timeMs < laneActiveCnEndMs[n.l] - 0.5) {
      issues.push({
        code: 'CN_CONFLICT',
        severity: 'error',
        noteIndex: i,
        message: `レーン ${n.l} の CN 継続中 (${laneActiveCnEndMs[n.l].toFixed(1)}ms まで) に別ノーツが重なっています。`,
      });
    }

    if (n.type === 1) {
      if (
        n.end === undefined ||
        n.endTimeMs === undefined ||
        !Number.isFinite(n.end) ||
        !Number.isFinite(n.endTimeMs) ||
        n.end <= n.t ||
        n.endTimeMs <= n.timeMs
      ) {
        issues.push({
          code: 'CN_INVALID_END',
          severity: 'error',
          noteIndex: i,
          message: `notes[${i}] の CN 終点が不正です。`,
        });
      } else {
        laneActiveCnEndMs[n.l] = Math.max(laneActiveCnEndMs[n.l], n.endTimeMs);
      }
    }
    laneLastStartMs[n.l] = n.timeMs;
  }

  // 3. 小節別棒グラフ集計（measureStats）と実ノーツ数の一致確認
  if (chart.measureStats.length !== chart.totalMeasures) {
    issues.push({
      code: 'STATS_LENGTH',
      severity: 'error',
      message: `measureStats 件数(${chart.measureStats.length})と totalMeasures(${chart.totalMeasures}) が不一致です。`,
    });
  } else {
    const counts = Array.from({ length: chart.totalMeasures }, () => ({
      normal: 0,
      cn: 0,
      scratch: 0,
      total: 0,
    }));
    for (const n of chart.notes) {
      const mIdx = Math.floor((n.t - chart.leadInBeats) / 4);
      if (mIdx < 0 || mIdx >= counts.length) continue;
      const c = counts[mIdx];
      if (n.l === 0) c.scratch++;
      else if (n.type === 1) c.cn++;
      else c.normal++;
      c.total++;
    }
    for (let m = 0; m < chart.totalMeasures; m++) {
      const st = chart.measureStats[m];
      const c = counts[m];
      if (
        st.normal !== c.normal ||
        st.cn !== c.cn ||
        st.scratch !== c.scratch ||
        st.total !== c.total
      ) {
        issues.push({
          code: 'STATS_MISMATCH',
          severity: 'error',
          message: `#${m + 1}小節の measureStats が実ノーツ数と一致しません。`,
        });
        break;
      }
    }
  }

  return issues;
}