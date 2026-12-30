import { describe, expect, it } from 'vitest';
import { clockOffset } from '../clockSync';

describe('PC版の時計合わせ', () => {
  it('往復がいちばん短かった回を使い、ずれはその半分までに収まる', () => {
    const remote = (perfMs: number) => perfMs + 5000;
    // 行きだけが遅い回と、往復とも速い回
    const samples = [
      { sentMs: 0, gotMs: 40, remoteMs: remote(38) },
      { sentMs: 100, gotMs: 102, remoteMs: remote(101.7) },
    ];
    const { offsetMs, errorMs } = clockOffset(samples)!;
    expect(Math.abs(offsetMs + 5000)).toBeLessThanOrEqual(errorMs);
    expect(errorMs).toBe(1);
    expect(clockOffset([])).toBeNull();
  });
});
