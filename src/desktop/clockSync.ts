export interface ClockSample {
  /** 頼んだ時刻と、返ってきた時刻（performance.now()） */
  sentMs: number;
  gotMs: number;
  /** 相手の時計 */
  remoteMs: number;
}

/**
 * 相手の時計から performance.now() への差。往復がいちばん短かった回を使うので、
 * ずれは最大でも、その往復の半分に収まる。
 */
export function clockOffset(samples: readonly ClockSample[]): { offsetMs: number; errorMs: number } | null {
  if (samples.length === 0) return null;
  const best = samples.reduce((a, b) => (b.gotMs - b.sentMs < a.gotMs - a.sentMs ? b : a));
  return { offsetMs: (best.sentMs + best.gotMs) / 2 - best.remoteMs, errorMs: (best.gotMs - best.sentMs) / 2 };
}
