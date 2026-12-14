import type { ChartNote } from './types';

export class HandclapEngine {
  private ctx: AudioContext | null = null;
  private keyBuffer: AudioBuffer | null = null;
  private scratchBuffer: AudioBuffer | null = null;
  private timerId: number | null = null;

  private notes: ChartNote[] = [];
  private nextIndex = 0;
  private playStartCtxTime = 0;
  private pausedTimeMs = 0;
  private playing = false;

  private enabled = true;
  private volume = 0.75;
  private offsetMs = 0;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.keyBuffer = this.buildClapBuffer(this.ctx, 1350, 0.045);
      this.scratchBuffer = this.buildClapBuffer(this.ctx, 2600, 0.038);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  // 鍵盤/皿用のキレの良いハンドクラップ音をプログラム合成
  private buildClapBuffer(ctx: AudioContext, centerFreq: number, durationSec: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    let prev = 0;
    const alpha = Math.min(0.95, (2 * Math.PI * centerFreq) / ctx.sampleRate);

    for (let i = 0; i < length; i++) {
      const t = i / ctx.sampleRate;
      const noise = Math.random() * 2 - 1;
      // 簡易ハイパス＋急速減衰エンベロープで歯切れよいクラップ音を作成
      const hp = noise - prev * (1 - alpha);
      prev = noise;
      const env = Math.exp(-t * 95);
      data[i] = hp * env * 0.9;
    }
    return buffer;
  }

  public updateAudioConfig(enabled: boolean, volume: number, offsetMs: number): void {
    this.enabled = enabled;
    this.volume = Math.max(0, Math.min(1, volume));
    this.offsetMs = offsetMs;
  }

  public start(notes: ChartNote[], startFromMs: number): void {
    const ctx = this.ensureContext();
    this.stopSchedulerOnly();

    this.notes = notes;
    this.pausedTimeMs = Math.max(0, startFromMs);
    this.playStartCtxTime = ctx.currentTime - this.pausedTimeMs / 1000;
    this.playing = true;

    // 再生開始位置より後の最初のノーツ位置を検索
    this.nextIndex = 0;
    while (this.nextIndex < notes.length && notes[this.nextIndex].timeMs < this.pausedTimeMs - 5) {
      this.nextIndex++;
    }

    this.scheduleAhead();
    this.timerId = window.setInterval(() => this.scheduleAhead(), 20);
  }

  public pause(): number {
    if (!this.playing) return this.pausedTimeMs;
    this.pausedTimeMs = this.getCurrentTimeMs();
    this.playing = false;
    this.stopSchedulerOnly();
    return this.pausedTimeMs;
  }

  public reset(): void {
    this.playing = false;
    this.pausedTimeMs = 0;
    this.nextIndex = 0;
    this.stopSchedulerOnly();
  }

  public seek(timeMs: number, notes: ChartNote[]): void {
    if (this.playing) {
      this.start(notes, timeMs);
    } else {
      this.pausedTimeMs = Math.max(0, timeMs);
    }
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  public getCurrentTimeMs(): number {
    if (!this.playing || !this.ctx) return this.pausedTimeMs;
    return Math.max(0, (this.ctx.currentTime - this.playStartCtxTime) * 1000);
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
      // 同時押しによる音割れを防ぐため2ms以内の同種発音は1回に統合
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
      gain.gain.value = isScratch ? this.volume * 0.85 : this.volume;

      src.connect(gain);
      gain.connect(this.ctx.destination);
      src.start(Math.max(this.ctx.currentTime, targetSec));
    }
  }
}