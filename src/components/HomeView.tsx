import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { MENU_GUIDE, TOOL_GUIDE } from '../app/keyGuide';
import { isMenu, modeOf } from '../app/modes';
import type { Mode, Screen } from '../app/modes';
import type { Course } from '../engine/course';
import type { RunRecord } from '../engine/runTypes';
import type { DecodedShareResult } from '../engine/share';
import type { ChartData, CountermeasureLaunchSpec, DifficultyLevel, SavedChartItem } from '../engine/types';
import type { Arena } from '../useArena';
import type { RunHistory } from '../useRunHistory';
import { AnalyticsView } from './AnalyticsView';
import { ArenaView } from './ArenaView';
import type { ArenaSpec } from './ArenaView';
import { BmsSelectView } from './BmsSelectView';
import { ConfigView } from './ConfigView';
import type { ConfigViewProps } from './ConfigView';
import { EditorView, beginEdit, hasDraft } from './EditorView';
import { LibraryView } from './LibraryView';
import { RecommendView } from './RecommendView';
import { RivalView } from './RivalView';
import { SavedView } from './SavedView';
import { SongListView } from './SongListView';
import { FirstTableChoice } from './TableChooser';
import { TournamentPlay } from './TournamentPlay';
import type { TournamentAttempt } from './TournamentPlay';
import { TournamentView } from './TournamentView';
import { GameFrame } from './game/GameFrame';
import { ModeSelect, TitleScreen } from './game/ModeSelect';

interface HomeViewProps extends ConfigViewProps {
  screen: Screen;
  onOpen: (mode: Mode) => void;
  onGo: (screen: Screen, from?: Screen) => void;
  /** 1つ上の画面へ */
  onBack: () => void;
  currentLevel: DifficultyLevel;
  savedCharts: SavedChartItem[];
  runHistory: RunHistory;
  /** 保存してある記録のリザルトを開く */
  onOpenRun: (record: RunRecord) => void;
  onPlayBms: (chart: ChartData, from: Screen) => void;
  /** 区間の繰り返しなどを使う、練習のプレイ画面で開く */
  onPractice: (chart: ChartData, from: Screen) => void;
  onTestChart: (chart: ChartData, startMs: number) => void;
  onCourse: (course: Course, charts: ChartData[], from: Screen) => void;
  connectedGamepad: string | null;
  arena: Arena;
  arenaSpec: ArenaSpec;
  onLaunchSpec: (spec: CountermeasureLaunchSpec, from: Screen) => void;
  onLoadSavedChart: (item: SavedChartItem) => void;
  onLoadSharedChart: (decoded: DecodedShareResult) => void;
  onDeleteSavedChart: (id: string) => void;
  onTournamentAttempt: (attempt: TournamentAttempt | null) => void;
  onBorrowSetup: () => void;
  /** 自動生成の条件を選ぶ画面 */
  training: () => ReactNode;
  /** 判定・表示と、音と校正の設定 */
  panels: (tab: 'display' | 'sound') => ReactNode;
}

/** プレイ以外の画面。どれを出すかは app/modes.ts の階層で決まる */
export function HomeView(props: HomeViewProps) {
  const { screen, onOpen, onGo, onBack, settings, runHistory, onOpenRun, onPlayBms, onPractice, onCourse, onUpdateSettings } = props;
  const { completeRuns, bmsRuns } = runHistory;
  const allRuns = useMemo(() => [...completeRuns, ...bmsRuns], [completeRuns, bmsRuns]);
  const [editing, setEditing] = useState(hasDraft);

  if (screen === 'title') return <><TitleScreen connectedGamepad={props.connectedGamepad} onStart={() => onGo('mode')} /><FirstTableChoice /></>;
  if (isMenu(screen)) return <><ModeSelect key={screen} menu={screen} look={settings.menuStyle} onOpen={onOpen} onBack={onBack} /><FirstTableChoice /></>;
  if (screen === 'bms' || screen === 'dan') {
    return (
      <BmsSelectView
        key={screen}
        top={screen === 'dan' ? 'dan' : 'root'}
        settings={settings}
        onPlay={(chart) => onPlayBms(chart, screen)}
        onPractice={(chart) => onPractice(chart, screen)}
        onCourse={(course, charts) => onCourse(course, charts, screen)}
        runs={bmsRuns}
        onOpenRun={onOpenRun}
        onLibrary={() => onGo('library', screen)}
        onExit={onBack}
      />
    );
  }
  if (screen === 'editor' && !editing) {
    return (
      <BmsSelectView
        key="editor"
        settings={settings}
        pick={{
          title: 'CREATE', info: '譜面を作る曲を選んでください。白鍵で、選んだ譜面から作り始めます。',
          run: async (song) => {
            await beginEdit(song);
            setEditing(true);
          },
        }}
        onPlay={(chart) => onPlayBms(chart, screen)}
        onPractice={(chart) => onPractice(chart, screen)}
        onCourse={(course, charts) => onCourse(course, charts, 'dan')}
        runs={bmsRuns}
        onOpenRun={onOpenRun}
        onLibrary={() => onGo('library', screen)}
        onExit={onBack}
      />
    );
  }
  if (screen === 'training') return props.training();
  if (screen === 'arena') return <ArenaView arena={props.arena} current={props.arenaSpec} savedCharts={props.savedCharts} settings={settings} onBack={onBack} onLibrary={() => onGo('library', screen)} />;

  if (screen === 'tournament') {
    return (
      <TournamentPlay
        settings={settings}
        runs={allRuns}
        onPlayBms={(chart) => onPlayBms(chart, 'tournament')}
        onUpdateSettings={onUpdateSettings}
        onAttempt={props.onTournamentAttempt}
        onBorrowSetup={props.onBorrowSetup}
        onBack={onBack}
      />
    );
  }

  const mode = modeOf(screen);
  return (
    <GameFrame title={mode?.en ?? ''} info={mode?.name} guide={screen === 'songs' ? MENU_GUIDE : TOOL_GUIDE} onBack={onBack} tool className={screen === 'songs' || screen === 'editor' ? 'wide' : ''}>
      {screen === 'editor' && <EditorView onTest={props.onTestChart} onClose={() => setEditing(false)} />}
      {screen === 'songs' && <SongListView runs={bmsRuns} practiceRuns={completeRuns} onPlay={(chart) => onPlayBms(chart, 'songs')} onLaunchSpec={(spec) => props.onLaunchSpec(spec, screen)} onExit={onBack} />}
      {screen === 'rival' && <RivalView runs={completeRuns} onLoadSavedChart={props.onLoadSavedChart} onUpdateSettings={onUpdateSettings} />}
      {screen === 'tournament-admin' && <TournamentView settings={settings} runs={allRuns} />}
      {screen === 'recommend' && <RecommendView runs={completeRuns} onLaunchSpec={(spec) => props.onLaunchSpec(spec, screen)} onPlayBms={(chart) => onPlayBms(chart, screen)} />}
      {(screen === 'weak' || screen === 'analytics') && (
        <AnalyticsView part={screen === 'weak' ? 'weak' : 'records'} runHistory={runHistory} onOpenRun={onOpenRun} currentLevel={props.currentLevel} judgeTiming={settings.judgeTiming} onLaunchSpec={(spec) => props.onLaunchSpec(spec, screen)} />
      )}
      {screen === 'saved' && <SavedView savedCharts={props.savedCharts} onStartTraining={() => onGo('training')} onLoadSavedChart={props.onLoadSavedChart} onLoadSharedChart={props.onLoadSharedChart} onDeleteSavedChart={props.onDeleteSavedChart} />}
      {screen === 'config' && <ConfigView {...props} />}
      {screen === 'library' && <LibraryView />}
      {(screen === 'detail' || screen === 'sound') && props.panels(screen === 'detail' ? 'display' : 'sound')}
    </GameFrame>
  );
}
