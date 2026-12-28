/** 画面の更新がこの回数続けて安定したら、始めてよいとみなす */
const STEADY_COUNT = 5;
/** 譜面が用意できてから待つ上限。更新が揺れ続ける環境でも、必ず始める */
const MAX_WAIT_MS = 800;

/** 直近の更新間隔がそろっているか。生成や描画の後始末が残っていると、間隔が飛ぶ */
export function isSteady(deltasMs: readonly number[]): boolean {
  if (deltasMs.length < STEADY_COUNT) return false;
  const last = deltasMs.slice(-STEADY_COUNT);
  return Math.max(...last) <= Math.min(...last) * 1.5 + 2;
}

/**
 * 譜面が用意でき、画面の更新が安定するまで待ってから onReady を呼ぶ。
 * 戻り値を呼ぶと取りやめる。
 */
export function whenSteady(
  isReady: () => boolean,
  onReady: () => void,
  nextFrame: (callback: (timeMs: number) => void) => number = requestAnimationFrame,
  cancelFrame: (id: number) => void = cancelAnimationFrame
): () => void {
  let deltas: number[] = [];
  let last: number | null = null;
  let readyAt: number | null = null;
  let id = 0;
  const step = (now: number) => {
    if (!isReady()) {
      last = null;
      readyAt = null;
      deltas = [];
    } else {
      readyAt ??= now;
      if (last !== null) deltas.push(now - last);
      last = now;
      if (isSteady(deltas) || now - readyAt >= MAX_WAIT_MS) return onReady();
    }
    id = nextFrame(step);
  };
  id = nextFrame(step);
  return () => cancelFrame(id);
}
