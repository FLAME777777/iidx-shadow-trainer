import type { Dispatch, RefObject, SetStateAction } from 'react';
import { useEffect, useRef, useState } from 'react';
import type { HandclapEngine } from '../engine/audio';
import { deleteCoverMedia, deleteCustomSoundFile, deleteJudgeSkinImage, disposeCoverMedia, disposeJudgeSkinAsset, loadAllJudgeSkins, loadCoverMedia, loadCustomSoundFile, saveCoverMedia, saveCustomSoundFile, saveJudgeSkinImage } from '../engine/mediaStore';
import type { CoverMediaAsset, JudgeKind, JudgeSkinAsset, PlaySettings } from '../engine/types';

interface SkinsInput {
  audioRef: RefObject<HandclapEngine | null>;
  setSettings: Dispatch<SetStateAction<PlaySettings>>;
}

/** カバーの画像・判定文字の画像・自作の音。端末に残し、次に開いたときに戻す */
export function useSkins({
  audioRef,
  setSettings,
}: SkinsInput) {
  const [customKeyFileName, setCustomKeyFileName] = useState<string | null>(null);
  const [customScratchFileName, setCustomScratchFileName] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);

  const [suddenMedia, setSuddenMedia] = useState<CoverMediaAsset | null>(null);
  const [liftMedia, setLiftMedia] = useState<CoverMediaAsset | null>(null);
  const [judgeSkins, setJudgeSkins] = useState<Partial<Record<JudgeKind, JudgeSkinAsset>>>({});
  const [mediaError, setMediaError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    void Promise.all([
      loadCoverMedia('sudden'),
      loadCoverMedia('lift'),
      loadCustomSoundFile('key'),
      loadCustomSoundFile('scratch'),
      loadAllJudgeSkins(),
    ]).then(async ([s, l, keySound, scratchSound, loadedSkins]) => {
      if (!mounted) {
        disposeCoverMedia(s);
        disposeCoverMedia(l);
        Object.values(loadedSkins).forEach((a) => disposeJudgeSkinAsset(a));
        return;
      }
      setSuddenMedia(s);
      setLiftMedia(l);
      setJudgeSkins(loadedSkins);

      let keyRestored = false;
      if (keySound && audioRef.current) {
        try {
          await audioRef.current.loadCustomAudioBuffer('key', keySound.buffer);
          if (mounted) {
            setCustomKeyFileName(keySound.name);
            keyRestored = true;
          }
        } catch {
          keyRestored = false;
        }
      }

      let scratchRestored = false;
      if (scratchSound && audioRef.current) {
        try {
          await audioRef.current.loadCustomAudioBuffer('scratch', scratchSound.buffer);
          if (mounted) {
            setCustomScratchFileName(scratchSound.name);
            scratchRestored = true;
          }
        } catch {
          scratchRestored = false;
        }
      }

      if (mounted && (!keyRestored || !scratchRestored)) {
        setSettings((prev) => {
          const nextKey =
            !keyRestored && prev.keySoundPreset === 'custom'
              ? 'light-click'
              : prev.keySoundPreset;
          const nextScratch =
            !scratchRestored && prev.scratchSoundPreset === 'custom'
              ? 'deep-perc'
              : prev.scratchSoundPreset;
          if (nextKey === prev.keySoundPreset && nextScratch === prev.scratchSoundPreset) {
            return prev;
          }
          return { ...prev, keySoundPreset: nextKey, scratchSoundPreset: nextScratch };
        });
      }
    });
    return () => {
      mounted = false;
    };
  }, [audioRef, setSettings]);

  const suddenMediaRef = useRef(suddenMedia);
  suddenMediaRef.current = suddenMedia;
  const liftMediaRef = useRef(liftMedia);
  liftMediaRef.current = liftMedia;
  const judgeSkinsRef = useRef(judgeSkins);
  judgeSkinsRef.current = judgeSkins;

  const handleImportAudio = async (kind: 'key' | 'scratch', file: File) => {
    if (!audioRef.current) return;
    setAudioError(null);
    try {
      await audioRef.current.loadCustomSound(kind, file);
      await saveCustomSoundFile(kind, file);
      if (kind === 'key') {
        setCustomKeyFileName(file.name);
        setSettings((s) => ({ ...s, keySoundPreset: 'custom', keySoundEnabled: true }));
      } else {
        setCustomScratchFileName(file.name);
        setSettings((s) => ({ ...s, scratchSoundPreset: 'custom', scratchSoundEnabled: true }));
      }
      audioRef.current.playPreview(kind);
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : '音声ファイルの読み込みに失敗しました。');
    }
  };

  const handleDeleteCustomAudio = async (kind: 'key' | 'scratch') => {
    await deleteCustomSoundFile(kind);
    audioRef.current?.clearCustomSound(kind);
    if (kind === 'key') {
      setCustomKeyFileName(null);
      setSettings((s) => ({
        ...s,
        keySoundPreset: s.keySoundPreset === 'custom' ? 'light-click' : s.keySoundPreset,
      }));
    } else {
      setCustomScratchFileName(null);
      setSettings((s) => ({
        ...s,
        scratchSoundPreset: s.scratchSoundPreset === 'custom' ? 'deep-perc' : s.scratchSoundPreset,
      }));
    }
  };

  const handleUploadCoverMedia = async (
    slot: 'sudden' | 'lift',
    file: File
  ) => {
    setMediaError(null);
    try {
      const nextAsset = await saveCoverMedia(slot, file);
      if (slot === 'sudden') {
        disposeCoverMedia(suddenMediaRef.current);
        setSuddenMedia(nextAsset);
      } else {
        disposeCoverMedia(liftMediaRef.current);
        setLiftMedia(nextAsset);
      }
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'メディアの保存に失敗しました。');
    }
  };

  const handleClearCoverMedia = async (slot: 'sudden' | 'lift') => {
    await deleteCoverMedia(slot);
    if (slot === 'sudden') {
      disposeCoverMedia(suddenMediaRef.current);
      setSuddenMedia(null);
    } else {
      disposeCoverMedia(liftMediaRef.current);
      setLiftMedia(null);
    }
  };

  const handleUploadJudgeSkin = async (kind: JudgeKind, file: File) => {
    setMediaError(null);
    try {
      const nextAsset = await saveJudgeSkinImage(kind, file);
      setJudgeSkins((prev) => {
        disposeJudgeSkinAsset(prev[kind]);
        return { ...prev, [kind]: nextAsset };
      });
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : '判定スキンの保存に失敗しました。');
    }
  };

  const handleClearJudgeSkin = async (kind: JudgeKind) => {
    await deleteJudgeSkinImage(kind);
    setJudgeSkins((prev) => {
      disposeJudgeSkinAsset(prev[kind]);
      const next = { ...prev };
      delete next[kind];
      return next;
    });
  };

  return { judgeSkins, suddenMediaRef, liftMediaRef, judgeSkinsRef, suddenMedia, liftMedia, mediaError, handleUploadCoverMedia, handleClearCoverMedia, handleUploadJudgeSkin, handleClearJudgeSkin, customKeyFileName, handleImportAudio, handleDeleteCustomAudio, customScratchFileName, audioError };
}
