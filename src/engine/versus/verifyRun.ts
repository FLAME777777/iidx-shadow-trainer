import { computeChartHash } from '../chartHash';
import { JUDGE_TIMINGS } from '../judge';
import { generateChart } from '../generator';
import { GENERATOR_VERSION } from '../limits';
import { buildPlayChart } from '../playChart';
import { replayRun, verifyReplay, windowsOf } from '../replay';
import type { RunBundle } from '../runTypes';

export interface RunCheck {
  /** 成績として認めてよいか */
  ok: boolean;
  /** 認められない理由 */
  problems: string[];
  /** 認めるが、人が見て確かめた方がよい点 */
  notes: string[];
  /** 譜面の進む速さが、実時間と合わない。大会では認めない */
  offSpeed: boolean;
}

/** 開始・終了の記録と譜面の長さのずれを、どこまで許すか */
const CLOCK_SLACK_MS = 2000;
/** 打鍵の時刻が前の打鍵より戻ってよい幅 */
const BACKWARD_LIMIT_MS = 250;
/** 実時間と譜面の進む速さの差。端末が重いと音声の時計は一瞬遅れるので、その場のずれではなく、全体を通した速さで見る */
const SPEED_LIMIT = 0.03;
/** 人の打鍵のばらつきは、どんなに上手でも数 ms はある */
const MIN_HUMAN_SD_MS = 2;
const MIN_SAMPLES = 100;

/**
 * 打鍵ログと譜面から、成績が本物かを確かめる。
 * 画面にもブラウザにも頼らないので、サーバーでもこのまま動かせる。送られてきた点数は信用せず、打鍵から採点し直す。
 */
export function verifyRun(bundle: RunBundle): RunCheck {
  const { record, chart, inputs } = bundle;
  const problems: string[] = [];
  const notes: string[] = [];

  // 1. 譜面: 中身のハッシュが合い、設定と Seed から同じ譜面が作れること
  if (computeChartHash(chart) !== chart.hash || chart.hash !== record.chartHash) problems.push('譜面のハッシュが合いません');
  // BMS は設定から作れない。元の譜面と同じかは、受け取る側（アリーナなら部屋）が確かめる
  if (!record.source && record.versions.generator === GENERATOR_VERSION) {
    const rebuilt = buildPlayChart(generateChart(record.config), record.placement, record.placementSeed).chart;
    if (computeChartHash(rebuilt) !== record.chartHash) problems.push('設定と Seed から、同じ譜面を作れません');
  } else if (!record.source) notes.push('生成の版が違うため、譜面を作り直しての確認はできません');

  // 2. 通しプレイで、途中の操作がないこと
  if (record.outcome !== 'full') problems.push('最後まで通したプレイではありません');
  if (record.controls.some((c) => c.type === 'rate' || c.type === 'extend' || c.type === 'gauge')) problems.push('途中で速度・ゲージ・長さを変えています');
  const paused = record.controls.some((c) => c.type === 'pause');
  if (paused) notes.push('途中で一時停止しています');

  // 3. 打鍵から採点し直した結果が、申告と同じこと
  const replay = verifyReplay(bundle);
  if (!replay.matches) problems.push(replay.sameJudgeVersion ? '打鍵から採点し直した結果が、成績と合いません' : '判定の版が違い、同じ採点になりません');

  // 判定幅は、名前だけでなく数値も確かめる。幅を広げて採点し直せば、どんな打鍵でも高い点になる
  const timing = record.judgeTiming?.id ?? 'normal';
  if (JSON.stringify(windowsOf(record)) !== JSON.stringify(JUDGE_TIMINGS[timing])) problems.push('判定幅の数値が、設定と合いません');
  if (record.initialNoteCount !== chart.notes.length) problems.push('譜面の一部しか採点していません');

  // 4. 時刻のつじつま
  const lastNote = chart.notes.reduce((m, n) => Math.max(m, n.endTimeMs ?? n.timeMs), 0);
  const elapsed = Date.parse(record.endedAt) - Date.parse(record.startedAt);
  if (!(elapsed + CLOCK_SLACK_MS >= lastNote / record.initialRate)) problems.push('プレイ時間が、譜面の長さより短すぎます');
  for (let i = 1; i < inputs.count; i++) {
    if (inputs.perfMs[i] < inputs.perfMs[i - 1] - BACKWARD_LIMIT_MS) {
      problems.push('打鍵の時刻が前後しています');
      break;
    }
  }
  let offSpeed = false;
  if (!paused && inputs.count >= MIN_SAMPLES) {
    const last = inputs.count - 1;
    const real = (inputs.perfMs[last] - inputs.perfMs[0]) * record.initialRate;
    const speed = (inputs.chartMs[last] - inputs.chartMs[0]) / real;
    offSpeed = !(Math.abs(speed - 1) <= SPEED_LIMIT);
    if (offSpeed) notes.push(`譜面の進む速さが、実時間の ${speed.toFixed(2)} 倍です`);
  }

  // 5. 人の打鍵らしさ
  const deltas = replayRun(bundle).getRecords().filter((r) => !r.missed && !r.isEmptyPoor && Number.isFinite(r.deltaMs)).map((r) => r.deltaMs);
  if (deltas.length >= MIN_SAMPLES) {
    const mean = deltas.reduce((s, v) => s + v, 0) / deltas.length;
    const sd = Math.sqrt(deltas.reduce((s, v) => s + (v - mean) ** 2, 0) / deltas.length);
    if (sd < MIN_HUMAN_SD_MS) notes.push(`打鍵のばらつきが小さすぎます（${sd.toFixed(1)}ms）`);
  }
  return { ok: problems.length === 0, problems, notes, offSpeed };
}
