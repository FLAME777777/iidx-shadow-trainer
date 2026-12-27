import { hash64Hex } from './chartHash';
import { JUDGE_TIMINGS, JudgeEngine } from './judge';
import type { JudgeWindows } from './judge';
import { JUDGE_VERSION } from './limits';
import type { RunBundle, RunControl, RunDigest, RunRecord } from './runTypes';

export function buildDigest(judge: JudgeEngine): RunDigest {
  const s = judge.getSnapshot();
  return {
    judgedCount: s.judgedCount,
    totalJudgements: s.totalJudgements,
    exScore: s.exScore,
    maxCombo: s.maxCombo,
    gauge: s.gauge,
    gaugeDeadAtMs: s.gaugeDeadAtMs,
    fastCount: s.fastCount,
    slowCount: s.slowCount,
    counts: s.counts,
    recordsHash: hash64Hex(
      judge
        .getRecords()
        .map((r) => `${r.noteId},${r.lane},${r.phase},${r.judge},${r.deltaMs},${r.targetTimeMs}`)
        .join(';')
    ),
  };
}

/** 記録したときの判定幅。設定が選べるようになる前は normal だけだった */
export const windowsOf = (record: RunRecord): JudgeWindows =>
  record.judgeTiming?.windows ?? JUDGE_TIMINGS.normal;

/** 離れた空打ちも空POORになっていた版 */
const EMPTY_POOR_ANYWHERE_VERSIONS: ReadonlySet<string> = new Set(['1.0.0', '1.1.0']);

/** 保存した記録から、画面も音も使わずに判定を最初からやり直す。空打ちの扱いと判定幅は、記録したときに合わせる。 */
export function replayRun({ record, chart, inputs }: RunBundle): JudgeEngine {
  const judge = new JudgeEngine({
    emptyPoorAnywhere: EMPTY_POOR_ANYWHERE_VERSIONS.has(record.versions.judge),
  });
  judge.reset(
    chart.notes.slice(0, record.initialNoteCount),
    record.initialGaugeType,
    windowsOf(record)
  );
  if (record.start.kind !== 'start') judge.resetFromTime(record.start.chartMs);

  const advance = (ms: number | null) => {
    if (ms !== null && Number.isFinite(ms)) judge.update(ms, 0);
  };
  const apply = (c: RunControl) => {
    if (c.type === 'gauge') {
      advance(c.watermarkMs);
      judge.setGaugeType(c.gaugeType);
    } else if (c.type === 'extend') {
      advance(c.watermarkMs);
      judge.updateNotes(chart.notes.slice(0, c.noteCount));
    }
  };

  let ci = 0;
  for (let i = 0; i <= inputs.count; i++) {
    while (ci < record.controls.length && record.controls[ci].atInput <= i) {
      apply(record.controls[ci++]);
    }
    if (i === inputs.count) break;
    advance(inputs.watermarkMs[i]);
    if (inputs.judged[i]) {
      judge.handleInput(
        inputs.lane[i],
        inputs.kind[i] === 0 ? 'press' : 'release',
        inputs.chartMs[i],
        0
      );
    }
  }
  advance(record.finalWatermarkMs);
  return judge;
}

export interface ReplayCheck {
  matches: boolean;
  /** 記録時と判定処理の版が違う場合、不一致でも記録の破損とは限らない */
  sameJudgeVersion: boolean;
  digest: RunDigest;
}

export function verifyReplay(bundle: RunBundle): ReplayCheck {
  const digest = buildDigest(replayRun(bundle));
  return {
    matches: JSON.stringify(digest) === JSON.stringify(bundle.record.digest),
    sameJudgeVersion: bundle.record.versions.judge === JUDGE_VERSION,
    digest,
  };
}
