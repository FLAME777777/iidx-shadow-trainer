import { MAX_AUDIO_FILE_BYTES, RATE_MAX, RATE_MIN } from './limits';
import type { ChartNote, KeySoundPreset, ScratchSoundPreset } from './types';

export class HandclapEngine {
  private ctx: AudioContext | null = null;
  private keyPresets = new Map<KeySoundPreset, AudioBuffer>();
  private scratchPresets = new Map<ScratchSoundPreset, AudioBuffer>();
  private timerId: number | null = null;
  private scheduledNodes = new Set<AudioBufferSourceNode>();

  private notes: ChartNote[] = [];
  private nextIndex = 0;
  private anchorCtxTime = 0;
  private anchorChartTimeMs = 0;
  private targetStartMs = 0;
  private pausedTimeMs = 0;
  private playbackRate = 1.0;
  private playing = false;

  // 先読み窓の境界を跨いでも 2ms 以内の同種発音を正しく統合するための継続状態
  private lastKeyTriggerSec = -1;
  private lastScratchTriggerSec = -1;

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

  public async loadCustomAudioBuffer(
    kind: 'key' | 'scratch',
    arrayBuffer: ArrayBuffer
  ): Promise<void> {
    if (arrayBuffer.byteLength > MAX_AUDIO_FILE_BYTES) {
      throw new Error('音声ファイルは5MB以下にしてください。');
    }
    const ctx = this.ensureContext();
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    if (kind === 'key') {
      this.keyPresets.set('custom', decoded);
    } else {
      this.scratchPresets.set('custom', decoded);
    }
  }

  public async loadCustomSound(kind: 'key' | 'scratch', file: File): Promise<void> {
    if (file.size > MAX_AUDIO_FILE_BYTES) {
      throw new Error('音声ファイルは5MB以下にしてください。');
    }
    const arrayBuffer = await file.arrayBuffer();
    await this.loadCustomAudioBuffer(kind, arrayBuffer);
    if (kind === 'key') {
      this.keyPreset = 'custom';
    } else {
      this.scratchPreset = 'custom';
    }
  }

  public clearCustomSound(kind: 'key' | 'scratch'): void {
    if (kind === 'key') {
      this.keyPresets.delete('custom');
      if (this.keyPreset === 'custom') this.keyPreset = 'light-click';
    } else {
      this.scratchPresets.delete('custom');
      if (this.scratchPreset === 'custom') this.scratchPreset = 'deep-perc';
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

  public setPlaybackRate(rate: number): void {
    const safeRate = Math.max(RATE_MIN, Math.min(RATE_MAX, Number(rate.toFixed(2))));
    if (Math.abs(safeRate - this.playbackRate) < 0.001) return;

    if (this.playing && this.ctx) {
      const nowChartMs = this.getCurrentTimeMs();
      this.anchorChartTimeMs = nowChartMs;
      this.anchorCtxTime = this.ctx.currentTime;
      this.playbackRate = safeRate;
      this.cancelScheduledNodes();
      this.lastKeyTriggerSec = -1;
      this.lastScratchTriggerSec = -1;
      this.rewindIndexTo(Math.max(this.targetStartMs, nowChartMs));
      this.scheduleAhead();
    } else {
      this.playbackRate = safeRate;
    }
  }

  public getPlaybackRate(): number {
    return this.playbackRate;
  }

  public updateNotes(notes: ChartNote[]): void {
    this.notes = notes;
  }

  public start(notes: ChartNote[], startFromMs: number, preRollMs = 0, rate?: number): void {
    const ctx = this.ensureContext();
    this.stopSchedulerAndNodes();

    if (rate !== undefined) {
      this.playbackRate = Math.max(RATE_MIN, Math.min(RATE_MAX, Number(rate.toFixed(2))));
    }

    this.notes = notes;
    this.targetStartMs = Math.max(0, startFromMs);
    this.pausedTimeMs = this.targetStartMs;
    this.anchorChartTimeMs = this.targetStartMs;
    this.anchorCtxTime = ctx.currentTime + preRollMs / 1000;
    this.lastKeyTriggerSec = -1;
    this.lastScratchTriggerSec = -1;
    this.playing = true;

    this.rewindIndexTo(this.targetStartMs);
    this.scheduleAhead();
    this.timerId = window.setInterval(() => this.scheduleAhead(), 20);
  }

  public pause(): number {
    if (!this.playing) return this.pausedTimeMs;
    const raw = this.getCurrentTimeMs();
    this.pausedTimeMs = raw < this.targetStartMs ? this.targetStartMs : Math.max(0, raw);
    this.playing = false;
    this.lastKeyTriggerSec = -1;
    this.lastScratchTriggerSec = -1;
    this.stopSchedulerAndNodes();
    return this.pausedTimeMs;
  }

  public reset(): void {
    this.playing = false;
    this.targetStartMs = 0;
    this.pausedTimeMs = 0;
    this.anchorChartTimeMs = 0;
    this.nextIndex = 0;
    this.lastKeyTriggerSec = -1;
    this.lastScratchTriggerSec = -1;
    this.stopSchedulerAndNodes();
  }

  public seek(timeMs: number, notes: ChartNote[], preRollMs = 0): void {
    if (this.playing) {
      this.start(notes, timeMs, preRollMs);
    } else {
      this.pausedTimeMs = Math.max(0, timeMs);
      this.targetStartMs = this.pausedTimeMs;
      this.anchorChartTimeMs = this.pausedTimeMs;
    }
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  public getCurrentTimeMs(): number {
    if (!this.playing || !this.ctx) return this.pausedTimeMs;
    const elapsedSec = this.ctx.currentTime - this.anchorCtxTime;
    return this.anchorChartTimeMs + elapsedSec * 1000 * this.playbackRate;
  }

  public getCountdownMs(): number {
    if (!this.playing || !this.ctx) return 0;
    const remainSec = this.anchorCtxTime - this.ctx.currentTime;
    return remainSec > 0 && this.anchorChartTimeMs <= this.targetStartMs + 1
      ? remainSec * 1000
      : 0;
  }

  private rewindIndexTo(chartTimeMs: number): void {
    let idx = 0;
    while (idx < this.notes.length && this.notes[idx].timeMs < chartTimeMs - 5) {
      idx++;
    }
    this.nextIndex = idx;
  }

  private cancelScheduledNodes(): void {
    for (const node of this.scheduledNodes) {
      try {
        node.stop();
      } catch {
        // すでに終了済み
      }
    }
    this.scheduledNodes.clear();
  }

  private stopSchedulerAndNodes(): void {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    this.cancelScheduledNodes();
  }

  private scheduleAhead(): void {
    if (!this.playing || !this.ctx) return;
    const lookaheadSec = 0.1;
    const horizonTimeSec = this.ctx.currentTime + lookaheadSec;

    while (this.nextIndex < this.notes.length) {
      const note = this.notes[this.nextIndex];
      const deltaChartSec = (note.timeMs + this.offsetMs - this.anchorChartTimeMs) / 1000;
      const targetSec = this.anchorCtxTime + deltaChartSec / this.playbackRate;

      if (targetSec > horizonTimeSec) break;
      this.nextIndex++;

      if (this.volume <= 0.001) continue;
      if (targetSec < this.ctx.currentTime - 0.015) continue;

      const isScratch = note.l === 0;
      if (isScratch && !this.scratchEnabled) continue;
      if (!isScratch && !this.keyEnabled) continue;

      if (isScratch) {
        if (this.lastScratchTriggerSec >= 0 && Math.abs(targetSec - this.lastScratchTriggerSec) < 0.002) {
          continue;
        }
        this.lastScratchTriggerSec = targetSec;
      } else {
        if (this.lastKeyTriggerSec >= 0 && Math.abs(targetSec - this.lastKeyTriggerSec) < 0.002) {
          continue;
        }
        this.lastKeyTriggerSec = targetSec;
      }

      const buf = this.resolveBuffer(isScratch ? 'scratch' : 'key');
      if (!buf) continue;

      const src = this.ctx.createBufferSource();
      const gain = this.ctx.createGain();
      src.buffer = buf;
      gain.gain.value = isScratch ? this.volume * 0.95 : this.volume * 0.85;

      src.connect(gain);
      gain.connect(this.ctx.destination);
      this.scheduledNodes.add(src);
      src.onended = () => {
        this.scheduledNodes.delete(src);
      };
      src.start(Math.max(this.ctx.currentTime, targetSec));
    }
  }
}