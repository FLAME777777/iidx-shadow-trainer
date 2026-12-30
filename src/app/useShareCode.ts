import { useEffect, useState } from 'react';
import { formatTags } from '../components/ChartTraits';
import type { ChartTraits } from '../engine/chartTraits';
import { SHARE_PREFIX } from '../engine/identity';
import { configBandLabel, configLevelLabel } from '../engine/levels';
import { encodeShareCode, loadSavedCharts, saveSavedCharts } from '../engine/share';
import type { GeneratorConfig, PlaySettings, SavedChartItem } from '../engine/types';
import { copyText } from '../platform/files';

interface ShareCodeInput {
  genConfig: GeneratorConfig;
  traits: ChartTraits;
  settings: PlaySettings;
}

/** 今の譜面の保存と、共有コードの発行 */
export function useShareCode({
  genConfig,
  traits,
  settings,
}: ShareCodeInput) {
  const [savedCharts, setSavedCharts] = useState<SavedChartItem[]>(() => loadSavedCharts());

  const [saveTitle, setSaveTitle] = useState('');
  const [saveComment, setSaveComment] = useState('');
  const [generatedShareCode, setGeneratedShareCode] = useState('');
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);

  useEffect(() => {
    saveSavedCharts(savedCharts);
  }, [savedCharts]);

  const handleSaveCurrentChart = () => {
    const title =
      saveTitle.trim() || `${configLevelLabel(genConfig)}(${configBandLabel(genConfig)}) ${formatTags(traits)} BPM${genConfig.bpm}`;
    const item: SavedChartItem = {
      id: `${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      title: title.slice(0, 60),
      comment: saveComment.trim().slice(0, 140),
      createdAt: new Date().toLocaleDateString('ja-JP'),
      config: { ...genConfig },
      placement: settings.placement,
      placementSeed: settings.placementSeed,
      playbackRate: settings.playbackRate,
    };
    setSavedCharts((prev) => [item, ...prev]);
    setShareFeedback(
      'マイ譜面リストへ保存しました！（配置・速度倍率も含めてホームから復元できます）'
    );
    window.setTimeout(() => setShareFeedback(null), 4000);
  };

  const handleCopyShareCode = async () => {
    const title =
      saveTitle.trim() || `${configLevelLabel(genConfig)}(${configBandLabel(genConfig)}) ${formatTags(traits)} BPM${genConfig.bpm}`;
    const code = encodeShareCode(genConfig, title, saveComment, {
      placement: settings.placement,
      placementSeed: settings.placementSeed,
      playbackRate: settings.playbackRate,
    });
    setGeneratedShareCode(code);
    try {
      await copyText(code);
      setShareFeedback(
        `共有コード（${SHARE_PREFIX}：配置・倍率同梱）を発行し、コピーしました！（${code.length}文字）`
      );
      window.setTimeout(() => setShareFeedback(null), 4000);
    } catch {
      setShareFeedback('下の枠に共有コードを発行しました。全選択してコピーしてください。');
    }
  };

  return { savedCharts, setSavedCharts, saveTitle, setSaveTitle, saveComment, setSaveComment, handleSaveCurrentChart, handleCopyShareCode, shareFeedback, generatedShareCode };
}
