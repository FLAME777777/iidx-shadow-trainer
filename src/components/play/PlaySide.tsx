import type { ReactNode } from 'react';
import { HALT_GUIDE, PAUSE_GUIDE } from '../../app/playScreen';
import type { PlayParts } from '../../app/playScreen';
import type { ChartTraits } from '../../engine/chartTraits';
import type { StageScore } from '../../engine/course';
import type { ChartData } from '../../engine/types';
import { Live } from '../../liveStore';
import type { LiveStore } from '../../liveStore';
import { NotesRadar, TraitTagList } from '../ChartTraits';
import { KeyGuide } from '../game/GameFrame';

export interface CourseNow {
  name: string;
  titles: readonly string[];
  at: number;
  stages: readonly StageScore[];
}

interface PlaySideProps {
  parts: PlayParts;
  chart: ChartData;
  /** 曲のない譜面の、難しさの呼び名 */
  band: string;
  traits?: ChartTraits;
  density?: { avgDensity: number; peakDensity: number };
  measureStore: LiveStore<number>;
  course: CourseNow | null;
  /** 集中モード。曲名と進みだけにする */
  quiet: boolean;
  /** 今の譜面時刻。止まっているときに、途中かどうかを見分ける */
  nowMs: () => number;
  /** 止まっているか、始まる前の空白か */
  state: 'ready' | 'pausing' | 'playing';
  /** 映像・画像。なければ null */
  media: ReactNode;
  /** 自己ベストや相手のレーン */
  lanes: ReactNode;
  standings: ReactNode;
  measures: ReactNode;
}

/** 段位の、何曲目か */
function CourseStrip({ name, titles, at, stages }: CourseNow) {
  return (
    <div className="course-strip">
      <strong>{name}</strong><span className="course-at">{at + 1}<small>/{titles.length}</small></span>
      <ol>{titles.map((t, i) => <li key={i} className={i === at ? 'now' : i < at ? 'done' : ''}><span>{t}</span>{stages[i] && <b>{stages[i].gauge.toFixed(0)}%</b>}</li>)}</ol>
    </div>
  );
}

/** レーンと反対側。映像と曲の情報。練習では、小節のグラフと区間の繰り返しも出す */
export function PlaySide({ parts, chart, band, traits, density, measureStore, course, quiet, nowMs, state, media, lanes, standings, measures }: PlaySideProps) {
  const { source } = chart;
  const name = source?.title ?? '自動生成';
  return (
    <section className={`play-side ${quiet ? 'quiet' : ''}`}>
      {parts.course && course && <CourseStrip {...course} />}
      {parts.standings && standings}
      {!quiet && (
        <div className="play-stage">
          {parts.media && <div className="play-screen"><div className="play-plate"><span>{source?.level ?? ''}</span><strong>{name}</strong></div>{media}</div>}
          {!parts.media && !parts.standings && traits && density && (
            <div className="play-chart">
              <div>
                <TraitTagList traits={traits} />
                <dl>
                  <div><dt>平均密度</dt><dd>{density.avgDensity}<small>/秒</small></dd></div>
                  <div><dt>最大密度</dt><dd>{density.peakDensity}<small>/秒</small></dd></div>
                  <div><dt>ノーツ</dt><dd>{chart.config.infinite ? '∞' : chart.notes.length}</dd></div>
                </dl>
              </div>
              <NotesRadar radar={traits.radar} limits={null} />
            </div>
          )}
          {lanes}
        </div>
      )}
      {!quiet && measures}
      <div className="play-song">
        <div className="play-name"><strong>{name}</strong>{source?.artist && <span>{source.artist}</span>}</div>
        <span className="play-level">{source ? source.level : band}</span>
        <div className="play-progress">
          <div><Live store={measureStore}>{(m) => <i style={{ width: chart.config.infinite ? 0 : `${Math.min(100, (m / Math.max(1, chart.totalMeasures)) * 100)}%` }} />}</Live></div>
          <span><Live store={measureStore}>{(m) => `${m} / ${chart.config.infinite ? '∞' : chart.totalMeasures}`}</Live></span>
        </div>
      </div>
      {state !== 'playing' && (
        <Live store={measureStore} pick={() => nowMs() > 0}>{(halted) => {
          const items = state === 'pausing' ? PAUSE_GUIDE : halted ? (parts.loop ? HALT_GUIDE.button : HALT_GUIDE.keys) : parts.guide;
          return parts.guide.length > 0 && <KeyGuide items={items} />;
        }}</Live>
      )}
    </section>
  );
}
