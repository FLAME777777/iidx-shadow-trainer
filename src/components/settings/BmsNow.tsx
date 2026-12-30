import type { Dispatch, SetStateAction } from 'react';
import { randomSeed } from '../../engine/prng';
import type { ChartData, ChartSource, PlaySettings } from '../../engine/types';
import { Live } from '../../liveStore';
import type { LiveStore } from '../../liveStore';
import type { Arena } from '../../useArena';
import { BmsSoundSettings } from '../BmsSoundSettings';
import type { HomeTab } from '../HomeView';
import { PLACEMENT_OPTIONS } from '../placementOptions';
import { RandomTrainer } from '../RandomTrainer';
import { RANDOM_PLACEMENTS } from './choices';

interface BmsNowProps {
  source: ChartSource;
  bmsSoundStatus: LiveStore<string>;
  settings: PlaySettings;
  setSettings: Dispatch<SetStateAction<PlaySettings>>;
  arena: Arena;
  drawPlacement: (() => number) | null;
  chart: ChartData;
  handleLeaveToHome: (targetTab?: HomeTab) => void;
  pickedFrom: HomeTab;
  setBmsChart: Dispatch<SetStateAction<ChartData | null>>;
}

/** 選んでいる BMS と、その音・並びの設定 */
export function BmsNow({
  source,
  bmsSoundStatus,
  settings,
  setSettings,
  arena,
  drawPlacement,
  chart,
  handleLeaveToHome,
  pickedFrom,
  setBmsChart,
}: BmsNowProps) {
  return (
    <div className="bms-now">
      <span>
        <strong>{source.title}</strong> <span className="panel-sub">{source.artist}</span>
      </span>
      {source.practiceOf && <span className="panel-sub">元の譜面のノーツは使わず、傾向と統計の値だけから新しく合成した練習譜面です。手拍子と皿の音で流れます。</span>}
      <Live store={bmsSoundStatus}>{(text) => <span className="panel-sub" role="status">{text}</span>}</Live>
      {!source.practiceOf && <BmsSoundSettings settings={settings} onChange={(patch) => setSettings((s) => ({ ...s, ...patch }))} />}
      <div className="inline-row">
        {PLACEMENT_OPTIONS.map((o) => (
          <button
            key={o.id}
            className={`pill ${settings.placement === o.id ? 'active' : ''}`}
            disabled={arena.state.room?.phase === 'playing'}
            onClick={() => setSettings((s) => ({ ...s, placement: o.id, placementSeed: RANDOM_PLACEMENTS.includes(o.id) ? randomSeed() : s.placementSeed }))}
          >
            {o.label}
          </button>
        ))}
      </div>
      {drawPlacement && <div className="panel-sub">大会の挑戦中です。並びは自動で決まり、やり直すたびに次の配置になります。</div>}
      {settings.placement === 'random' && !drawPlacement && arena.state.room?.phase !== 'playing' && (
        <RandomTrainer config={chart.config} seed={settings.placementSeed} onSeed={(seed) => setSettings((s) => ({ ...s, placementSeed: seed }))} />
      )}
      <div className="inline-row">
        <button className="btn btn-sm" onClick={() => handleLeaveToHome(pickedFrom)}>選曲に戻る</button>
        <button className="btn btn-sm" onClick={() => setBmsChart(null)}>生成した譜面に戻る</button>
      </div>
    </div>
  );
}
