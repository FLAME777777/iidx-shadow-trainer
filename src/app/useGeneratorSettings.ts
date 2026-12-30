import type { Dispatch, SetStateAction } from 'react';
import { useCallback, useRef, useState } from 'react';
import type { ScratchKeysSetting } from '../components/ScratchKeysPicker';
import { LONG_CHART_MEASURES } from '../components/settings/choices';
import type { TraitTag } from '../engine/chartTraits';
import { applyLevelScaling, rescaleLevelKeepingEdits } from '../engine/generator';
import { randomSeed } from '../engine/prng';
import { tallied } from '../engine/refitStats';
import { DEFAULT_GENERATOR_CONFIG } from '../engine/share';
import { configForTraits, reseedForTraits } from '../engine/traitGenerator';
import type { ChartData, DifficultyLevel, GeneratorConfig, MixableMode, RensaraStyle } from '../engine/types';

interface GeneratorSettingsInput {
  setBmsChart: Dispatch<SetStateAction<ChartData | null>>;
  bmsChart: ChartData | null;
}

/** 生成の設定。傾向・レベル・型を選ぶと、それが出るように決め直す */
export function useGeneratorSettings({
  setBmsChart,
  bmsChart,
}: GeneratorSettingsInput) {
  const [genConfig, setGenConfigOnly] = useState<GeneratorConfig>(() => ({
    ...DEFAULT_GENERATOR_CONFIG,
  }));
  /** 生成の設定を触ったら、生成した譜面に戻る */
  const setGenConfig = useCallback((next: GeneratorConfig | ((prev: GeneratorConfig) => GeneratorConfig)) => {
    setBmsChart(null);
    setGenConfigOnly(next);
  }, [setBmsChart]);
  const [selectedPresetId, setSelectedPresetId] = useState<string>('');
  /** 利用者が「鍛えたい」と選んだ傾向。実際に出た傾向は traits.tags */
  const [targetTags, setTargetTags] = useState<TraitTag[]>([]);
  const [wantSlope, setWantSlope] = useState(false);

  const [isGenerating, setIsGenerating] = useState(false);

  const pendingChangesRef = useRef(0);

  /** 生成に時間がかかる長い譜面では、先に「生成中」を画面に出してから変える */
  const changeChart = (apply: () => void) => {
    if (genConfig.infinite || genConfig.measures <= LONG_CHART_MEASURES) return apply();
    pendingChangesRef.current++;
    setIsGenerating(true);
    requestAnimationFrame(() =>
      setTimeout(() => {
        pendingChangesRef.current--;
        apply();
        if (pendingChangesRef.current === 0) setIsGenerating(false);
      })
    );
  };

  const rerollChart = () => {
    // BMS を選んでいる間に E4 に触れても、生成した譜面に変えない
    if (bmsChart) return;
    const seed = randomSeed();
    changeChart(() => setGenConfig((c) => tallied(reseedForTraits(c, targetTags, seed, wantSlope), targetTags).config));
  };

  const toggleTargetTag = (tag: TraitTag) => changeChart(() => applyTargetTag(tag));
  const applyTargetTag = (tag: TraitTag) => {
    const next = targetTags.includes(tag)
      ? targetTags.filter((t) => t !== tag)
      : [...targetTags, tag];
    // 階段を選び直したら「おまかせ」に戻す
    const slope = tag === 'stairs' ? false : wantSlope;
    setTargetTags(next);
    setWantSlope(slope);
    setSelectedPresetId('');
    // 皿の傾向を外したら、皿絡みの指定も外す
    const dropsScratch =
      (tag === 'scratch' || tag === 'rensara') &&
      !next.includes('scratch') &&
      !next.includes('rensara');
    setGenConfig((c) => {
      const base = dropsScratch ? { ...c, scratchKeys: undefined, scratchOverlap: undefined } : c;
      return next.length > 0 ? tallied(configForTraits(base, base.level, next, slope), next).config : base;
    });
  };

  const changeSlope = (slope: boolean) => {
    setWantSlope(slope);
    setSelectedPresetId('');
    setGenConfig((c) => tallied(configForTraits(c, c.level, targetTags, slope), targetTags).config);
  };

  /** 鍵盤や皿絡みの指定を変える。傾向を選んでいれば、その傾向が出るように作り直す */
  const changeKeySettings = (patch: Pick<GeneratorConfig, 'keyLanes'> | ScratchKeysSetting) => {
    setGenConfig((c) => {
      const next = { ...c, ...patch };
      return targetTags.length > 0
        ? tallied(configForTraits(next, next.level, targetTags, wantSlope), targetTags).config
        : next;
    });
  };

  /** 連皿の型を変える。型によって合う BPM と密度が違うので、設定を決め直す */
  const changeRensaraStyles = (rensaraStyles: RensaraStyle[] | undefined) => {
    setGenConfig((c) => {
      const next = { ...c, rensaraStyles };
      return targetTags.length > 0
        ? tallied(configForTraits(next, next.level, targetTags, wantSlope), targetTags).config
        : applyLevelScaling(next, next.level, selectedPresetId || undefined);
    });
  };

  const handleSelectPreset = (presetId: string) => {
    setSelectedPresetId(presetId);
    if (!presetId) return;
    setTargetTags([]);
    setGenConfig((prev) => ({
      ...applyLevelScaling(prev, prev.level, presetId),
      seed: randomSeed(),
    }));
  };

  const changeLevel = (pick: (prev: GeneratorConfig) => GeneratorConfig) => changeChart(() => {
    const seed = randomSeed();
    setGenConfig((prev) => {
      const next = pick(prev);
      return targetTags.length > 0
        ? tallied(configForTraits({ ...next, seed }, next.level, targetTags, wantSlope), targetTags).config
        : { ...rescaleLevelKeepingEdits(next, next.level, selectedPresetId || undefined), seed };
    });
  });
  const handleSelectLevel = (level: DifficultyLevel) => changeLevel((prev) => ({ ...prev, level }));
  const handleSelectCnRange = (cnRange: GeneratorConfig['cnRange']) => changeLevel((prev) => ({ ...prev, cnRange }));

  const toggleMixMode = (mode: MixableMode) => {
    setGenConfig((prev) => {
      const exists = prev.mixModes.includes(mode);
      if (exists && prev.mixModes.length <= 1) return prev;
      return {
        ...prev,
        mixModes: exists ? prev.mixModes.filter((m) => m !== mode) : [...prev.mixModes, mode],
      };
    });
  };

  return { genConfig, changeKeySettings, targetTags, selectedPresetId, setGenConfig, setTargetTags, setSelectedPresetId, pendingChangesRef, rerollChart, isGenerating, wantSlope, changeRensaraStyles, toggleTargetTag, changeSlope, handleSelectCnRange, handleSelectLevel, handleSelectPreset, toggleMixMode };
}
