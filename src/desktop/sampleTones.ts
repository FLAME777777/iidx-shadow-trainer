/** 試作で使う音。実際のキー音と同じく、鳴り始めがはっきりしている短い音（左右の順） */
export function tone(rate: number, frequency: number, seconds: number, gain: number): Float32Array {
  const frames = Math.floor(rate * seconds);
  const out = new Float32Array(frames * 2);
  for (let i = 0; i < frames; i++) {
    const t = i / rate;
    out[i * 2] = out[i * 2 + 1] = Math.cos(2 * Math.PI * frequency * t) * Math.exp((-t * 6) / seconds) * gain;
  }
  return out;
}
