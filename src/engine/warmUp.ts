import { JudgeEngine } from './judge';
import { renderPlayfield } from './renderer';
import type {
  ChartData,
  JudgeFeedback,
  JudgeKind,
  JudgeLiveSnapshot,
  JudgeSkinAsset,
  PlaySettings,
} from './types';

const JUDGES: JudgeKind[] = ['PGREAT', 'GREAT', 'GOOD', 'BAD', 'POOR'];
/** 点滅の色と、消えかけの半透明まで描いておくための、判定からの経過時間 */
const AGES_MS = [0, 40, 80, 120, 400];

/** 数字をすべて含む判定表示の並び。初めて描く文字があると、その1コマだけ大きく遅れる */
function sceneList(): JudgeFeedback[] {
  return JUDGES.flatMap((judge) =>
    [-123, 456, 7890].map((deltaMs, i) => ({
      judge,
      combo: [12345, 67890, 0][i],
      deltaMs,
      isFast: deltaMs < 0,
      isSlow: deltaMs === 456,
      isEmptyPoor: false,
      shownAtPerfMs: 0,
    }))
  );
}

/**
 * プレイ中に初めて描くもの（判定文字・ボム・キービームなど）を、見えないキャンバスへ先に描いておく。
 * 1回の手を止めないよう、場面ごとに分けて返す。呼び出し側が手の空いた時間に順に実行する。
 */
export function createWarmUpSteps(
  width: number,
  height: number,
  dpr: number,
  chart: ChartData,
  settings: PlaySettings,
  judgeSkins: Partial<Record<JudgeKind, JudgeSkinAsset>>
): (() => void)[] {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(width * dpr));
  canvas.height = Math.max(1, Math.floor(height * dpr));
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const base = new JudgeEngine().getSnapshot();
  const cn = chart.notes.find((n) => n.type === 1);
  const atMs = (cn ?? chart.notes[0])?.timeMs ?? 0;
  const lanes = new Array<boolean>(8).fill(true);

  return sceneList().map((feedback) => () => {
    for (const age of AGES_MS) {
      const snapshot: JudgeLiveSnapshot = {
        ...base,
        lastFeedback: feedback,
        holdingNoteIds: new Set(cn ? [cn.id] : []),
        laneHits: lanes.map(() => ({ judge: feedback.judge, atPerfMs: 0 })),
      };
      renderPlayfield(
        ctx, width, height, chart, { ...settings, judgeEnabled: true }, 3, atMs, 1, 0,
        lanes, null, null, snapshot, judgeSkins, age
      );
    }
    // 読み戻すと、ためた描画がその場で実行される
    ctx.getImageData(0, 0, 1, 1);
  });
}
