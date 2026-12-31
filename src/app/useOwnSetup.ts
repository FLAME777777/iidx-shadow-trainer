import type { Dispatch, RefObject, SetStateAction } from 'react';
import { useEffect, useState } from 'react';
import type { TournamentAttempt } from '../components/TournamentView';
import type { TraitTag } from '../engine/chartTraits';
import { clampGreen } from '../engine/limits';
import { loadPlaySettings, savePlaySettings } from '../engine/share';
import type { ChartData, GeneratorConfig, PlaySettings } from '../engine/types';
import { pickBorrowed } from '../ownSetup';
import type { OwnSetup } from '../ownSetup';

interface OwnSetupInput {
  isPlaying: boolean;
  playedGreenRef: RefObject<number | null>;
  settings: PlaySettings;
  genConfig: GeneratorConfig;
  bmsChart: ChartData | null;
  targetTags: TraitTag[];
  selectedPresetId: string;
  setSettings: Dispatch<SetStateAction<PlaySettings>>;
  setGenConfig: (next: GeneratorConfig | ((prev: GeneratorConfig) => GeneratorConfig)) => void;
  setBmsChart: Dispatch<SetStateAction<ChartData | null>>;
  setTargetTags: Dispatch<SetStateAction<TraitTag[]>>;
  setSelectedPresetId: Dispatch<SetStateAction<string>>;
  setAttempt: Dispatch<SetStateAction<TournamentAttempt | null>>;
}

/** 部屋や大会の設定で遊ぶ間、自分の設定を取っておき、終わったら戻す */
export function useOwnSetup({
  isPlaying,
  playedGreenRef,
  settings,
  genConfig,
  bmsChart,
  targetTags,
  selectedPresetId,
  setSettings,
  setGenConfig,
  setBmsChart,
  setTargetTags,
  setSelectedPresetId,
  setAttempt,
}: OwnSetupInput) {
  /** アリーナ・大会の設定に切り替える前の、自分の設定。終わったら戻す */
  const [ownSetup, setOwnSetup] = useState<OwnSetup | null>(null);

  useEffect(() => {
    // 途中で止めたまま閉じても、次に開いたときは、そのときの緑数字から始まる
    const now = playedGreenRef.current === null ? settings : { ...settings, greenNumber: clampGreen(playedGreenRef.current) };
    // 部屋や大会の設定で遊んでいる間に閉じても、次に開いたときは自分の設定に戻る
    savePlaySettings(ownSetup ? { ...now, ...ownSetup.settings } : now);
  }, [settings, ownSetup, isPlaying, playedGreenRef]);

  useEffect(() => {
    if (!isPlaying) return;
    // 引き継ぎで設定を入れ替えて開き直すこともあるので、緑数字のほかは、保存してあるものに触らない
    const leave = () => {
      if (playedGreenRef.current !== null) savePlaySettings({ ...loadPlaySettings(), greenNumber: clampGreen(playedGreenRef.current) });
    };
    window.addEventListener('pagehide', leave);
    return () => window.removeEventListener('pagehide', leave);
  }, [isPlaying, playedGreenRef]);

  /** いまの設定を取っておく。続けて遊ぶときは、最初に取っておいたものを使う */
  const borrowSetup = () => setOwnSetup((own) => own ?? { settings: pickBorrowed(settings), genConfig, bmsChart, targetTags, presetId: selectedPresetId });
  const giveBackSetup = () => {
    if (!ownSetup) return;
    setOwnSetup(null);
    setSettings((s) => ({ ...s, ...ownSetup.settings }));
    setGenConfig(ownSetup.genConfig);
    setBmsChart(ownSetup.bmsChart);
    setTargetTags(ownSetup.targetTags);
    setSelectedPresetId(ownSetup.presetId);
    setAttempt(null);
  };

  return { giveBackSetup, borrowSetup, borrowed: ownSetup !== null };
}
