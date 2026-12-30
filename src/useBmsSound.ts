import { useEffect } from 'react';
import type { RefObject } from 'react';
import { loadBmsSound } from './bmsSongs';
import type { HandclapEngine } from './engine/audio';
import type { BmsSound } from './engine/bms/bmsMixer';
import type { ChartSource, PlaySettings } from './engine/types';
import type { LiveStore } from './liveStore';

/** 最後に読んだ1譜面分。リプレイを開いたときに、読み直さずに済む */
let last: { bank: object; md5: string; sound: BmsSound | null; note: string } | null = null;

/** 音を読む譜面。合成した練習譜面には、もとの曲の音が合わない */
export const soundOf = (source: ChartSource | undefined): string | undefined => (source?.practiceOf ? undefined : source?.md5);

/** BMS を選んでいる間、その曲とキー音をエンジンに渡す。pending は読み込み中かどうか */
export function useBmsSound(
  engineRef: RefObject<HandclapEngine | null>,
  md5: string | undefined,
  settings: PlaySettings,
  status: LiveStore<string>,
  pending?: RefObject<boolean>
): void {
  const { bmsSoundEnabled: enabled, bmsKeyMode: keyMode, bmsBgmVolume: bgmVolume, bmsKeyVolume: keyVolume, judgeOffsetMs: pressOffsetMs } = settings;
  useEffect(() => {
    engineRef.current?.setBmsOptions({ keyMode, bgmVolume, keyVolume, pressOffsetMs });
  }, [engineRef, keyMode, bgmVolume, keyVolume, pressOffsetMs]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !md5 || !enabled) {
      status.set(md5 ? '手拍子と皿の音で流れます。' : '');
      return;
    }
    let canceled = false;
    const done = (loaded: { sound: BmsSound | null; note: string }) => {
      status.set(loaded.note);
      engine.setBmsSound(loaded.sound);
    };
    const out = engine.ensureOutput();
    if (last?.md5 === md5 && last.bank === out.bank && last.sound) done(last);
    else {
      last = null;
      if (pending) pending.current = true;
      status.set('音を読み込み中…');
      loadBmsSound(md5, out, () => canceled, (text) => !canceled && status.set(text))
        .catch(() => null)
        .then((loaded) => {
          if (canceled) return;
          if (loaded) last = { bank: out.bank, md5, ...loaded };
          done(loaded ?? { sound: null, note: '音を読めなかったので、手拍子と皿の音で流れます。' });
          if (pending) pending.current = false;
        });
    }
    return () => {
      canceled = true;
      if (pending) pending.current = false;
      engine.setBmsSound(null);
    };
  }, [engineRef, md5, enabled, status, pending]);
}
