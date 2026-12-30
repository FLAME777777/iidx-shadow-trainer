import type { RefObject } from 'react';
import { useEffect } from 'react';
import type { HandclapEngine } from '../engine/audio';
import type { PlaySettings } from '../engine/types';
import { input } from '../platform/input';

interface SoundSettingsInput {
  audioRef: RefObject<HandclapEngine | null>;
  settings: PlaySettings;
}

/** 音の設定をエンジンへ渡し、最初の操作で音の出口を用意する */
export function useSoundSettings({
  audioRef,
  settings,
}: SoundSettingsInput) {
  // 音声の初期化は 40ms ほどかかり、直後は時計も安定しない。再生より前の、最初の操作で済ませる
  useEffect(() => {
    const prepare = () => {
      audioRef.current?.ensureOutput();
      stop();
    };
    const stopKeys = input.listenKeys({ down: prepare });
    const stop = () => {
      window.removeEventListener('pointerdown', prepare);
      stopKeys();
    };
    window.addEventListener('pointerdown', prepare);
    return stop;
  }, [audioRef]);

  useEffect(() => {
    audioRef.current?.updateAudioConfig(
      settings.keySoundEnabled,
      settings.scratchSoundEnabled,
      settings.keySoundPreset,
      settings.scratchSoundPreset,
      settings.handclapVolume,
      settings.audioOffsetMs
    );
  }, [
    audioRef,
    settings.keySoundEnabled,
    settings.scratchSoundEnabled,
    settings.keySoundPreset,
    settings.scratchSoundPreset,
    settings.handclapVolume,
    settings.audioOffsetMs,
  ]);

  useEffect(() => {
    audioRef.current?.updateMetronomeConfig(
      settings.metronomeEnabled,
      settings.metronomeQuarterVolume,
      settings.metronomeEighthVolume,
      settings.metronomeOffbeatVolume
    );
  }, [
    audioRef,
    settings.metronomeEnabled,
    settings.metronomeQuarterVolume,
    settings.metronomeEighthVolume,
    settings.metronomeOffbeatVolume,
  ]);
}
