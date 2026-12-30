import type { LaneGeometry } from './lanePresets';
import { DEFAULT_GENERATOR_CONFIG } from './share';
import { JudgeEngine } from './judge';
import { FULL_COMBO_MS } from './fullCombo';
import { NOTE_DESIGNS } from './noteDesign';
import { renderPlayfield } from './renderer';
import type {
  ChartData,
  ChartNote,
  JudgeFeedback,
  JudgeKind,
  JudgeLiveSnapshot,
  JudgeSkinAsset,
  PlaySettings,
} from './types';

const JUDGES: JudgeKind[] = ['PGREAT', 'GREAT', 'GOOD', 'BAD', 'POOR'];
/** 点滅の色と、消えかけの半透明まで描いておくための、判定からの経過時間 */
const AGES_MS = [0, 40, 80, 120, 400];

/** 数字をすべて含む判定表示の並び */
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

const BEAT_MS = 400;
const NOW_MS = 8 * BEAT_MS;

/** 出てくるノーツの種類をひと通り並べた、下準備用の譜面 */
function sampleChart(): ChartData {
  const note = (id: number, l: number, from: number, to?: number, extra: Partial<ChartNote> = {}): ChartNote => ({
    id, l, t: from, timeMs: from * BEAT_MS, type: to ? 1 : 0,
    ...(to ? { end: to, endTimeMs: to * BEAT_MS } : {}),
    ...extra,
  });
  return {
    config: DEFAULT_GENERATOR_CONFIG,
    leadInBeats: 4,
    referenceBpm: 150,
    bpmTimeline: [{ beat: 0, bpm: 150, timeMs: 0 }],
    notes: [
      note(1, 0, 7, 8.2, { mss: 0 }), note(2, 1, 7, 8.3), note(3, 2, 7, 8.3),
      note(4, 3, 7, 8.3, { hell: true }), note(5, 4, 7, 8.3, { hell: true }), note(6, 0, 8.2, 8.5, { mss: 1 }),
      note(7, 5, 8.2), note(8, 6, 8.2), note(9, 1, 8.5, 8.8), note(10, 2, 8.5, 8.8),
      note(11, 3, 8.5, 8.8, { hell: true }), note(12, 4, 8.5, 8.8, { hell: true }), note(13, 0, 8.7),
      note(14, 0, 8.9, 9.2), note(15, 0, 9.4, 9.8, { hell: true }),
    ],
    measureStats: [],
    totalMeasures: 8,
    totalDurationMs: 32 * BEAT_MS,
    _state: undefined as never,
  };
}

/**
 * プレイ中に初めて描くもの（判定文字・ボム・長押しの光など）を、見えないキャンバスへ先に描いておく。
 * 初めての描き方が出ると、GPU が描画用のプログラムを作る間（50〜70ms）画面が止まるため。
 * getImageData で読み戻すと、キャンバスが CPU 描画に切り替わって準備にならないので、使わない。
 */
export function createWarmUpSteps(
  width: number,
  height: number,
  geometry: LaneGeometry,
  dpr: number,
  settings: PlaySettings,
  judgeSkins: Partial<Record<JudgeKind, JudgeSkinAsset>>
): (() => Promise<void>)[] {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(width * dpr));
  canvas.height = Math.max(1, Math.floor(height * dpr));
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const base = new JudgeEngine().getSnapshot();
  const chart = sampleChart();
  const lanes = new Array<boolean>(8).fill(true);
  const held = [1, 2, 3, 4, 5];

  return sceneList().map((feedback, scene) => async () => {
    for (const age of AGES_MS) {
      const broken = scene % 3 === 2;
      const snapshot: JudgeLiveSnapshot = {
        ...base,
        lastFeedback: feedback,
        holdingNoteIds: new Set(broken ? [] : held),
        failedCnIds: new Set(broken ? held : []),
        laneHits: lanes.map(() => ({ judge: feedback.judge, atPerfMs: 0 })),
      };
      const design = NOTE_DESIGNS[scene % NOTE_DESIGNS.length].id;
      const look = { ...settings, judgeEnabled: true, noteDesign: design, cnDesign: design, frameEnabled: true, fullComboEffect: true, suddenEnabled: true, suddenPlus: Math.max(100, settings.suddenPlus) };
      renderPlayfield(
        ctx, width, height, chart, look, 3, NOW_MS, 1, scene === 1 ? 900 : 0,
        lanes, null, null, snapshot, judgeSkins, age,
        // 演出のないコマも、描いておく
        scene % 2 ? null : age - (scene / 16) * FULL_COMBO_MS,
        geometry,
        { numbers: true, guide: scene % 2 ? { lanes: [0, 1, 2], alpha: 0.5 } : null }
      );
    }
    // 写しを取ると、ためた描画が GPU で実行される
    (await createImageBitmap(canvas)).close();
  });
}
