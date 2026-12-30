import type { Dispatch, SetStateAction } from 'react';
import { useEffect, useState } from 'react';
import type { TournamentAttempt } from '../components/TournamentView';
import type { TraitTag } from '../engine/chartTraits';
import { savePlaySettings } from '../engine/share';
import type { ChartData, GeneratorConfig, PlaySettings } from '../engine/types';
import { pickBorrowed } from '../ownSetup';
import type { OwnSetup } from '../ownSetup';

interface OwnSetupInput {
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
    // 部屋や大会の設定で遊んでいる間に閉じても、次に開いたときは自分の設定に戻る
    savePlaySettings(ownSetup ? { ...settings, ...ownSetup.settings } : settings);
  }, [settings, ownSetup]);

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

  return { giveBackSetup, borrowSetup };
}
