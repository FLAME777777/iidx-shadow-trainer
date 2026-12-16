import type { ChartNote, KeySoundPreset, ScratchSoundPreset } from './types';

const MAX_AUDIO_FILE_BYTES = 5 * 1024 * 1024;

export class HandclapEngine {
  private ctx: AudioContext | null = null;
  private keyPresets = new Map<KeySoundPreset, AudioBuffer>();
  private scratchPresets = new Map<ScratchSoundPreset, AudioBuffer>();
  private timerId: number | null = null;

  private notes: ChartNote[] = [];
  private nextIndex = 0;
  private playStartCtxTime = 0;
  private targetStartMs = 0;
  private pausedTimeMs = 0;
  private playing = false;

  private keyEnabled = true;
  private scratchEnabled = true;
  private keyPreset: KeySoundPreset = 'light-click';
  private scratchPreset: ScratchSoundPreset = 'deep-perc';
  private volume = 0.75;
  private offsetMs = 0;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.keyPresets.set('light-click', this.buildLightClick(this.ctx));
      this.keyPresets.set('crisp-clap', this.buildCrispClap(this.ctx));
      this.keyPresets.set('wood-tick', this.buildWoodTick(this.ctx));

      this.scratchPresets.set('deep-perc', this.buildDeepPerc(this.ctx));
      this.scratchPresets.set('vinyl-zip', this.buildVinylZip(this.ctx));
      this.scratchPresets.set('low-thud', this.buildLowThud(this.ctx));
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private buildLightClick(ctx: AudioContext): AudioBuffer {
    const sr = ctx.sampleRate;
    const length = Math.floor(sr * 0.032);
    const buffer = ctx.createBuffer(1, length, sr);
    const data = buffer.getChannelData(0);
    let prevNoise = 0;
    for (let i = 0; i < length; i++) {
      const t = i / sr;
      const tone =
        Math.sin(2 * Math.PI * 2350 * t) * 0.42 +
        Math.sin(2 * Math.PI * 4700 * t) * 0.22;
      const noise = Math.random() * 2 - 1;
      const hiNoise = noise - prevNoise * 0.85;
      prevNoise = noise;
      data[i] = Math.max(
        -0.9,
        Math.min(0.9, tone * Math.exp(-t * 175) + hiNoise * Math.exp(-t * 230) * 0.32)
      );
    }
    return buffer;
  }

  private buildCrispClap(ctx: AudioContext): AudioBuffer {
    const sr = ctx.sampleRate;
    const length = Math.floor(sr * 0.048);
    const buffer = ctx.createBuffer(1, length, sr);
    const data = buffer.getChannelData(0);
    let prev = 0;
    for (let i = 0; i < length; i++) {
      const t = i / sr;
      const noise = Math.random() * 2 - 1;
      const hp = noise - prev * 0.72;
      prev = noise;
      const burst = 1 + 0.45 * Math.exp(-Math.pow((t - 0.008) / 0.003, 2));
      data[i] = Math.max(-0.9, Math.min(0.9, hp * Math.exp(-t * 95) * burst * 0.8));
    }
    return buffer;
  }

  private buildWoodTick(ctx: AudioContext): AudioBuffer {
    const sr = ctx.sampleRate;
    const length = Math.floor(sr * 0.04);
    const buffer = ctx.createBuffer(1, length, sr);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      const t = i / sr;
      const body =
        Math.sin(2 * Math.PI * 1120 * t) * 0.65 +
        Math.sin(2 * Math.PI * 1680 * t) * 0.35;
      data[i] = Math.max(-0.9, Math.min(0.9, body * Math.exp(-t * 135)));
    }
    return buffer;
  }

  private buildDeepPerc(ctx: AudioContext): AudioBuffer {
    const sr = ctx.sampleRate;
    const length = Math.floor(sr * 0.085);
    const buffer = ctx.createBuffer(1, length, sr);
    const data = buffer.getChannelData(0);
    let phase = 0;
    let lpFast = 0;
    let lpSlow = 0;
    for (let i = 0; i < length; i++) {
      const t = i / sr;
      const freq = 115 + 265 * Math.exp(-t * 60);
      phase += (2 * Math.PI * freq) / sr;
      const body = Math.sin(phase) * Math.exp(-t * 48) * 0.65;
      const noise = Math.random() * 2 - 1;
      lpFast += 0.28 * (noise - lpFast);
      lpSlow += 0.06 * (noise - lpSlow);
      const bandNoise = (lpFast - lpSlow) * Math.exp(-t * 42) * 1.15;
      data[i] = Math.max(-0.95, Math.min(0.95, body + bandNoise));
    }
    return buffer;
  }

  private buildVinylZip(ctx: AudioContext): AudioBuffer {
    const sr = ctx.sampleRate;
    const length = Math.floor(sr * 0.075);
    const buffer = ctx.createBuffer(1, length, sr);
    const data = buffer.getChannelData(0);
    let phase = 0;
    for (let i = 0; i < length; i++) {
      const t = i / sr;
      const freq = 320 + 980 * Math.sin(Math.min(1, t / 0.055) * Math.PI);
      phase += (2 * Math.PI * freq) / sr;
      const saw = ((phase / Math.PI) % 2) - 1;
      const env = Math.sin(Math.min(1, t / 0.075) * Math.PI) * Math.exp(-t * 18);
      data[i] = Math.max(-0.9, Math.min(0.9, saw * env * 0.55));
    }
    return buffer;
  }

  private buildLowThud(ctx: AudioContext): AudioBuffer {
    const sr = ctx.sampleRate;
    const length = Math.floor(sr * 0.09);
    const buffer = ctx.createBuffer(1, length, sr);
    const data = buffer.getChannelData(0);
    let phase = 0;
    for (let i = 0; i < length; i++) {
      const t = i / sr;
      const freq = 68 + 180 * Math.exp(-t * 52);
      phase += (2 * Math.PI * freq) / sr;
      data[i] = Math.max(-0.95, Math.min(0.95, Math.sin(phase) * Math.exp(-t * 36) * 0.92));
    }
    return buffer;
  }

  public async loadCustomSound(kind: 'key' | 'scratch', file: File): Promise<void> {
    if (file.size > MAX_AUDIO_FILE_BYTES) {
      throw new Error('音声ファイルは5MB以下にしてください。');
    }
    const ctx = this.ensureContext();
    const arrayBuffer = await file.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    if (kind === 'key') {
      this.keyPresets.set('custom', decoded);
      this.keyPreset = 'custom';
    } else {
      this.scratchPresets.set('custom', decoded);
      this.scratchPreset = 'custom';
    }
  }

  private resolveBuffer(kind: 'key' | 'scratch'): AudioBuffer | null {
    if (kind === 'key') {
      return this.keyPresets.get(this.keyPreset) ?? this.keyPresets.get('light-click') ?? null;
    }
    return this.scratchPresets.get(this.scratchPreset) ?? this.scratchPresets.get('deep-perc') ?? null;
  }

  public playPreview(kind: 'key' | 'scratch'): void {
    const ctx = this.ensureContext();
    const buf = this.resolveBuffer(kind);
    if (!buf) return;
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = buf;
    gain.gain.value = Math.max(0.1, this.volume);
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(ctx.currentTime);
  }

  public updateAudioConfig(
    keyEnabled: boolean,
    scratchEnabled: boolean,
    keyPreset: KeySoundPreset,
    scratchPreset: ScratchSoundPreset,
    volume: number,
    offsetMs: number
  ): void {
    this.keyEnabled = keyEnabled;
    this.scratchEnabled = scratchEnabled;
    this.keyPreset = keyPreset;
    this.scratchPreset = scratchPreset;
    this.volume = Math.max(0, Math.min(1, volume));
    this.offsetMs = offsetMs;
  }

  // 無限モードで配列末尾にノーツが追加された際に参照を最新化
  public updateNotes(notes: ChartNote[]): void {
    this.notes = notes;
  }

  public start(notes: ChartNote[], startFromMs: number, preRollMs = 0): void {
    const ctx = this.ensureContext();
    this.stopSchedulerOnly();

    this.notes = notes;
    this.targetStartMs = Math.max(0, startFromMs);
    this.pausedTimeMs = this.targetStartMs;
    this.playStartCtxTime = ctx.currentTime + preRollMs / 1000 - this.targetStartMs / 1000;
    this.playing = true;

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

      if (this.volume <= 0.001) continue;
      if (targetSec < this.ctx.currentTime - 0.015) continue;

      const isScratch = note.l === 0;
      if (isScratch && !this.scratchEnabled) continue;
      if (!isScratch && !this.keyEnabled) continue;

      if (isScratch) {
        if (Math.abs(targetSec - lastScratchTriggerSec) < 0.002) continue;
        lastScratchTriggerSec = targetSec;
      } else {
        if (Math.abs(targetSec - lastKeyTriggerSec) < 0.002) continue;
        lastKeyTriggerSec = targetSec;
      }

      const buf = this.resolveBuffer(isScratch ? 'scratch' : 'key');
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