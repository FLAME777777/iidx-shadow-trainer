import type { ChartNote } from './types';

export class HandclapEngine {
  private ctx: AudioContext | null = null;
  private keyBuffer: AudioBuffer | null = null;
  private scratchBuffer: AudioBuffer | null = null;
  private timerId: number | null = null;

  private notes: ChartNote[] = [];
  private nextIndex = 0;
  private playStartCtxTime = 0;
  private targetStartMs = 0;
  private pausedTimeMs = 0;
  private playing = false;

  private enabled = true;
  private volume = 0.75;
  private offsetMs = 0;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.keyBuffer = this.buildKeyBuffer(this.ctx);
      this.scratchBuffer = this.buildScratchBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  // 鍵盤ノーツ用：軽く歯切れの良いハイクリック音（高密度でも聴き疲れしにくい）
  private buildKeyBuffer(ctx: AudioContext): AudioBuffer {
    const sr = ctx.sampleRate;
    const durationSec = 0.032;
    const length = Math.floor(sr * durationSec);
    const buffer = ctx.createBuffer(1, length, sr);
    const data = buffer.getChannelData(0);

    let prevNoise = 0;
    for (let i = 0; i < length; i++) {
      const t = i / sr;
      const tone =
        Math.sin(2 * Math.PI * 2350 * t) * 0.42 +
        Math.sin(2 * Math.PI * 4700 * t) * 0.22;
      const toneEnv = Math.exp(-t * 175);

      const noise = Math.random() * 2 - 1;
      const hiNoise = noise - prevNoise * 0.85;
      prevNoise = noise;
      const noiseEnv = Math.exp(-t * 230);

      data[i] = Math.max(-0.9, Math.min(0.9, tone * toneEnv + hiNoise * noiseEnv * 0.32));
    }
    return buffer;
  }

  // スクラッチ用：低めのアタック＋厚めのパーカッシブ音で鍵盤と明確に差別化
  private buildScratchBuffer(ctx: AudioContext): AudioBuffer {
    const sr = ctx.sampleRate;
    const durationSec = 0.085;
    const length = Math.floor(sr * durationSec);
    const buffer = ctx.createBuffer(1, length, sr);
    const data = buffer.getChannelData(0);

    let phase = 0;
    let lpFast = 0;
    let lpSlow = 0;

    for (let i = 0; i < length; i++) {
      const t = i / sr;
      // 380Hz -> 115Hz のピッチドロップで重みと識別性を出す
      const freq = 115 + 265 * Math.exp(-t * 60);
      phase += (2 * Math.PI * freq) / sr;
      const body = Math.sin(phase) * Math.exp(-t * 48) * 0.65;

      // 中域バンドパス風ノイズで「ズッ／パッ」とした質感を追加
      const noise = Math.random() * 2 - 1;
      lpFast += 0.28 * (noise - lpFast);
      lpSlow += 0.06 * (noise - lpSlow);
      const bandNoise = (lpFast - lpSlow) * Math.exp(-t * 42) * 1.15;

      data[i] = Math.max(-0.95, Math.min(0.95, body + bandNoise));
    }
    return buffer;
  }

  public playPreview(kind: 'key' | 'scratch'): void {
    const ctx = this.ensureContext();
    const buf = kind === 'scratch' ? this.scratchBuffer : this.keyBuffer;
    if (!buf) return;
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = buf;
    gain.gain.value = Math.max(0.1, this.volume);
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(ctx.currentTime);
  }

  public updateAudioConfig(enabled: boolean, volume: number, offsetMs: number): void {
    this.enabled = enabled;
    this.volume = Math.max(0, Math.min(1, volume));
    this.offsetMs = offsetMs;
  }

  public start(notes: ChartNote[], startFromMs: number, preRollMs = 0): void {
    const ctx = this.ensureContext();
    this.stopSchedulerOnly();

    this.notes = notes;
    this.targetStartMs = Math.max(0, startFromMs);
    this.pausedTimeMs = this.targetStartMs;
    this.playStartCtxTime = ctx.currentTime + preRollMs / 1000 - this.targetStartMs / 1000;
    this.playing = true;

    // 準備時間（プレロール）中の過去ノーツは鳴らさず、開始地点以降からスケジュール
    this.nextIndex = 0;
    while (this.nextIndex < notes.length && notes[this.nextIndex].timeMs < this.targetStartMs - 5) {
      this.nextIndex++;
    }

    this.scheduleAhead();
    this.timerId = window.setInterval(() => this.scheduleAhead(), 20);
  }

  public pause(): number {
    if (!this.playing) return this.pausedTimeMs;
    const raw = this.getCurrentTimeMs();
    // カウントダウン中に停止した場合は元の待機位置を維持
    this.pausedTimeMs = raw < this.targetStartMs ? this.targetStartMs : Math.max(0, raw);
    this.playing = false;
    this.stopSchedulerOnly();
    return this.pausedTimeMs;
  }

  public reset(): void {
    this.playing = false;
    this.targetStartMs = 0;
    this.pausedTimeMs = 0;
    this.nextIndex = 0;
    this.stopSchedulerOnly();
  }

  public seek(timeMs: number, notes: ChartNote[]): void {
    if (this.playing) {
      this.start(notes, timeMs, 0);
    } else {
      this.pausedTimeMs = Math.max(0, timeMs);
      this.targetStartMs = this.pausedTimeMs;
    }
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  // 準備時間中は startFromMs より手前の値（開始時は負の値）を返す
  public getCurrentTimeMs(): number {
    if (!this.playing || !this.ctx) return this.pausedTimeMs;
    return (this.ctx.currentTime - this.playStartCtxTime) * 1000;
  }

  public getCountdownMs(): number {
    if (!this.playing || !this.ctx) return 0;
    const rawMs = (this.ctx.currentTime - this.playStartCtxTime) * 1000;
    return Math.max(0, this.targetStartMs - rawMs);
  }

  private stopSchedulerOnly(): void {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  private scheduleAhead(): void {
    if (!this.playing || !this.ctx) return;
    const lookaheadSec = 0.1;
    const horizonTimeSec = this.ctx.currentTime + lookaheadSec;

    let lastKeyTriggerSec = -1;
    let lastScratchTriggerSec = -1;

    while (this.nextIndex < this.notes.length) {
      const note = this.notes[this.nextIndex];
      const targetSec = this.playStartCtxTime + (note.timeMs + this.offsetMs) / 1000;

      if (targetSec > horizonTimeSec) break;
      this.nextIndex++;

      if (!this.enabled || this.volume <= 0.001) continue;
      if (targetSec < this.ctx.currentTime - 0.015) continue;

      const isScratch = note.l === 0;
      if (isScratch) {
        if (Math.abs(targetSec - lastScratchTriggerSec) < 0.002) continue;
        lastScratchTriggerSec = targetSec;
      } else {
        if (Math.abs(targetSec - lastKeyTriggerSec) < 0.002) continue;
        lastKeyTriggerSec = targetSec;
      }

      const buf = isScratch ? this.scratchBuffer : this.keyBuffer;
      if (!buf) continue;

      const src = this.ctx.createBufferSource();
      const gain = this.ctx.createGain();
      src.buffer = buf;
      gain.gain.value = isScratch ? this.volume * 0.95 : this.volume * 0.85;

      src.connect(gain);
      gain.connect(this.ctx.destination);
      src.start(Math.max(this.ctx.currentTime, targetSec));
    }
  }
}