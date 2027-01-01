import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { TOOL_GUIDE } from '../../app/keyGuide';
import { pressFocus, turnFocus } from '../../app/focusNav';
import { TRAIT_GROUPS, TRAIT_LABELS } from '../../engine/chartTraits';
import type { ChartTraits, TraitTag } from '../../engine/chartTraits';
import { configBandLabel, getLevelMeta } from '../../engine/levels';
import type { ChartData, DifficultyLevel, GeneratorConfig } from '../../engine/types';
import { takeMenu } from '../../menuInput';
import { TraitTagList } from '../ChartTraits';
import { MAX_TARGET_TAGS, MEASURE_PRESETS } from '../settings/choices';
import { GameFrame } from './GameFrame';
import { ROW_GUIDE, RowMenu } from './RowMenu';
import type { MenuRow } from './RowMenu';

interface TrainingSetupProps {
  genConfig: GeneratorConfig;
  setGenConfig: (next: (prev: GeneratorConfig) => GeneratorConfig) => void;
  targetTags: readonly TraitTag[];
  toggleTargetTag: (tag: TraitTag) => void;
  handleSelectLevel: (level: DifficultyLevel) => void;
  rerollChart: () => void;
  /** 実際にできている譜面 */
  chart: ChartData;
  traits: ChartTraits;
  density: { avgDensity: number; peakDensity: number };
  /** くわしい条件（前の「譜面・16段階Lv」と、左右のバランス、保存） */
  details: () => ReactNode;
  onStart: () => void;
  onBack: () => void;
}

const BPM = { min: 60, max: 360, step: 5 };

/** 小節ごとのノーツ数だけの、小さなグラフ */
function DensityStrip({ chart }: { chart: ChartData }) {
  const stats = chart.measureStats.slice(0, 256);
  const most = Math.max(1, ...stats.map((s) => s.total));
  return <div className="density-strip" aria-label="小節ごとのノーツ数">{stats.map((s) => <i key={s.measure} style={{ height: `${(s.total / most) * 100}%` }} />)}</div>;
}

/** 自動生成の条件を選ぶ（SCR-006） */
export function TrainingSetup({ genConfig, setGenConfig, targetTags, toggleTargetTag, handleSelectLevel, rerollChart, chart, traits, density, details, onStart, onBack }: TrainingSetupProps) {
  const [page, setPage] = useState<'main' | 'traits' | 'details'>('main');
  useEffect(() => (page === 'details' ? takeMenu({ turn: turnFocus, key: (lane) => pressFocus(lane, () => setPage('main')) }) : undefined), [page]);

  const { level, bpm, measures, infinite, mode } = genConfig;
  const soflan = mode === 'soflan';
  const lengths = [...MEASURE_PRESETS, null] as const;
  const lengthAt = infinite ? lengths.length - 1 : Math.max(0, MEASURE_PRESETS.findLastIndex((m) => m <= measures));
  const rows: MenuRow[] = page === 'traits'
    ? [
        ...TRAIT_GROUPS.flatMap(({ label, tags }) => tags.map((tag): MenuRow => {
          const on = targetTags.includes(tag);
          return { key: tag, name: TRAIT_LABELS[tag], value: on ? '選択中' : '', on, disabled: !on && targetTags.length >= MAX_TARGET_TAGS, note: `${label}。傾向は${MAX_TARGET_TAGS}つまで選べます。もう一度押すと外れます。`, run: () => toggleTargetTag(tag) };
        })),
        { key: 'done', name: '傾向を決める', main: true, note: '条件の画面に戻ります。', run: () => setPage('main') },
      ]
    : [
        { key: 'start', name: 'この譜面で練習する', main: true, note: 'プレイ画面へ進みます。白鍵でもう一度押すと始まります。', run: onStart },
        { key: 'level', name: 'レベル', value: getLevelMeta(level).shortLabel, note: `参考: ${configBandLabel(genConfig)}。1〜16の16段階で、どの傾向でも同じものさしです。`, change: (by) => handleSelectLevel(Math.max(1, Math.min(16, level + by)) as DifficultyLevel) },
        { key: 'traits', name: '傾向', value: targetTags.length > 0 ? targetTags.map((t) => TRAIT_LABELS[t]).join('・') : 'おまかせ', note: `鍛えたい傾向を${MAX_TARGET_TAGS}つまで選びます。`, run: () => setPage('traits') },
        soflan
          ? { key: 'bpm', name: 'BPM', value: `${genConfig.soflanMinBpm}〜${genConfig.soflanMaxBpm}`, note: 'ソフランの範囲は「くわしい条件」で変えます。', disabled: true }
          : { key: 'bpm', name: 'BPM', value: bpm, note: `${BPM.step} ずつ変わります。1 ずつ変えるときは「くわしい条件」へ。`, change: (by) => setGenConfig((c) => ({ ...c, bpm: Math.max(BPM.min, Math.min(BPM.max, (by > 0 ? Math.floor(c.bpm / BPM.step) + 1 : Math.ceil(c.bpm / BPM.step) - 1) * BPM.step)) })) },
        { key: 'length', name: '長さ', value: infinite ? '無限' : `${measures} 小節`, note: '無限を選ぶと、止めるまで続きを作り続けます。', change: (by) => {
          const next = lengths[Math.max(0, Math.min(lengths.length - 1, lengthAt + by))];
          setGenConfig((c) => (next === null ? { ...c, infinite: true } : { ...c, infinite: false, measures: next }));
        } },
        { key: 'reroll', name: '別の譜面にする', note: '同じ条件で、譜面を引き直します。', run: rerollChart },
        { key: 'details', name: 'くわしい条件', note: '密度、使う鍵盤、CN の型、おすすめの設定、保存と共有など、細かい条件を決めます。', run: () => setPage('details') },
      ];
  const up = () => (page === 'main' ? onBack() : setPage('main'));

  if (page === 'details') return <GameFrame title="GENERATE" info="くわしい条件" guide={TOOL_GUIDE} onBack={up} tool><div className="home-stack" data-pad-scope>{details()}</div></GameFrame>;
  return (
    <GameFrame title="GENERATE" info={page === 'traits' ? '鍛えたい傾向を選びます' : '練習する譜面の条件を選びます'} guide={ROW_GUIDE} onBack={up} className="training-setup">
      <RowMenu key={page} name={`training-${page}`} rows={rows} onBack={up} />
      <div className="setup-chart">
        <div className="setup-level"><span>Lv.</span>{level}</div>
        <p className="setup-band">{configBandLabel(genConfig)}</p>
        <TraitTagList traits={traits} />
        <dl className="facts">
          <div><dt>ノーツ</dt><dd>{chart.notes.length}{infinite && '〜'}</dd></div>
          <div><dt>平均 / 最大</dt><dd>{density.avgDensity} / {density.peakDensity}<small>毎秒</small></dd></div>
          <div><dt>BPM</dt><dd>{soflan ? `${genConfig.soflanMinBpm}〜${genConfig.soflanMaxBpm}` : bpm}</dd></div>
        </dl>
        <DensityStrip chart={chart} />
      </div>
    </GameFrame>
  );
}
