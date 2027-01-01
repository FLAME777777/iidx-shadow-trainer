import { useEffect, useMemo, useState } from 'react';
import { generateChart } from '../engine/generator';
import { APP_NAME, SHARE_PREFIX } from '../engine/identity';
import { ALL_JUDGE_KINDS } from '../engine/mediaStore';
import { decodeShareCode, encodeShareCode } from '../engine/share';
import type { DecodedShareResult } from '../engine/share';
import type {
  CountermeasureLaunchSpec,
  CoverMediaAsset,
  DifficultyLevel,
  GeneratorConfig,
  JudgeKind,
  JudgeSkinAsset,
  PlaySettings,
  SavedChartItem,
} from '../engine/types';
import type { RunRecord } from '../engine/runTypes';
import type { ChartData } from '../engine/types';
import type { RunHistory } from '../useRunHistory';
import { analyzeGenerated } from '../engine/traitGenerator';
import { AnalyticsView } from './AnalyticsView';
import { BmsSelectView } from './BmsSelectView';
import { TraitTagList } from './ChartTraits';
import { NoteColorPanel } from './NoteColorPanel';
import { RecommendView } from './RecommendView';
import { ArenaView } from './ArenaView';
import type { ArenaSpec } from './ArenaView';
import type { Arena } from '../useArena';
import type { Course } from '../engine/course';
import { RivalView } from './RivalView';
import { FirstTableChoice } from './TableChooser';
import { TournamentView } from './TournamentView';
import type { TournamentAttempt } from './TournamentView';
import { NoteDesignPanel } from './NoteDesignPanel';
import { SongListView } from './SongListView';
import { copyText } from '../platform/files';
import { EditorView, beginEdit, hasDraft } from './EditorView';
import { FilePick } from './FilePick';

export type HomeTab = 'hub' | 'songs' | 'bms' | 'dan' | 'editor' | 'recommend' | 'rival' | 'arena' | 'tournament' | 'analytics' | 'saved' | 'config';

interface HomeViewProps {
  initialTab: HomeTab;
  /** 増えるたびに、モードを選ぶ画面へ戻る */
  back: number;
  settings: PlaySettings;
  currentLevel: DifficultyLevel;
  savedCharts: SavedChartItem[];
  runHistory: RunHistory;
  /** 保存してある記録のリザルトを開く */
  onOpenRun: (record: RunRecord) => void;
  onPlayBms: (chart: ChartData, from?: HomeTab) => void;
  onTestChart: (chart: ChartData, startMs: number) => void;
  onCourse: (course: Course, charts: ChartData[], from: HomeTab) => void;
  connectedGamepad: string | null;
  suddenMedia: CoverMediaAsset | null;
  liftMedia: CoverMediaAsset | null;
  judgeSkins: Partial<Record<JudgeKind, JudgeSkinAsset>>;
  mediaError: string | null;
  arena: Arena;
  arenaSpec: ArenaSpec;
  onStartTraining: () => void;
  onLaunchSpec: (spec: CountermeasureLaunchSpec) => void;
  onLoadSavedChart: (item: SavedChartItem) => void;
  onLoadSharedChart: (decoded: DecodedShareResult) => void;
  onDeleteSavedChart: (id: string) => void;
  onUpdateSettings: (updater: (prev: PlaySettings) => PlaySettings) => void;
  onTournamentAttempt: (attempt: TournamentAttempt | null) => void;
  onBorrowSetup: () => void;
  onOpenControllerModal: () => void;
  onUploadCoverMedia: (slot: 'sudden' | 'lift', file: File) => void;
  onClearCoverMedia: (slot: 'sudden' | 'lift') => void;
  onUploadJudgeSkin: (kind: JudgeKind, file: File) => void;
  onClearJudgeSkin: (kind: JudgeKind) => void;
}

export function HomeView({
  initialTab,
  back,
  settings,
  currentLevel,
  savedCharts,
  runHistory,
  onOpenRun,
  onPlayBms,
  onCourse,
  onTestChart,
  connectedGamepad,
  suddenMedia,
  liftMedia,
  judgeSkins,
  mediaError,
  arena,
  arenaSpec,
  onStartTraining,
  onLaunchSpec,
  onLoadSavedChart,
  onLoadSharedChart,
  onDeleteSavedChart,
  onUpdateSettings,
  onTournamentAttempt,
  onBorrowSetup,
  onOpenControllerModal,
  onUploadCoverMedia,
  onClearCoverMedia,
  onUploadJudgeSkin,
  onClearJudgeSkin,
}: HomeViewProps) {
  const [tab, setTab] = useState<HomeTab>(initialTab);
  const { completeRuns, bmsRuns } = runHistory;
  const allRuns = useMemo(() => [...completeRuns, ...bmsRuns], [completeRuns, bmsRuns]);
  const [editing, setEditing] = useState(hasDraft);
  const [importCode, setImportCode] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);
  const [shownBack, setShownBack] = useState(back);
  if (shownBack !== back) {
    setShownBack(back);
    setTab('hub');
  }

  const handleImportSubmit = () => {
    setImportError(null);
    try {
      const decoded = decodeShareCode(importCode);
      onLoadSharedChart(decoded);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '共有コードの読み込みに失敗しました。');
    }
  };

  const handleCopySavedCode = async (item: SavedChartItem) => {
    const code = encodeShareCode(item.config, item.title, item.comment, {
      placement: item.placement,
      placementSeed: item.placementSeed,
      playbackRate: item.playbackRate,
    });
    try {
      await copyText(code);
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      window.prompt('共有コードをコピーしてください:', code);
    }
  };

  return (
    <div className={`home-container ${tab === 'songs' || tab === 'bms' || tab === 'dan' || tab === 'editor' ? 'wide' : ''}`}>
      <FirstTableChoice />
      <div className="home-hero">
        <div>
          <h1 className="home-title">{APP_NAME}</h1>
          <p className="home-sub">
            曲ファイル不要・16段階レベル自動譜面生成＆打鍵判定・系統別分析トレーニング機（PHOENIXWAN+ / LMT 対応・非公式ファンメイドツール）
          </p>
        </div>
        <div className="inline-row">
          <button
            className={`pill ${tab === 'hub' ? 'active' : ''}`}
            onClick={() => setTab('hub')}
          >
            ホーム
          </button>
          <button
            className={`pill ${tab === 'songs' ? 'active' : ''}`}
            onClick={() => setTab('songs')}
          >
            選曲リスト
          </button>
          <button
            className={`pill ${tab === 'bms' ? 'active' : ''}`}
            onClick={() => setTab('bms')}
          >
            BMS 選曲
          </button>
          <button
            className={`pill ${tab === 'dan' ? 'active' : ''}`}
            onClick={() => setTab('dan')}
          >
            段位認定
          </button>
          <button
            className={`pill ${tab === 'editor' ? 'active' : ''}`}
            onClick={() => setTab('editor')}
          >
            譜面創作
          </button>
          <button
            className={`pill ${tab === 'recommend' ? 'active' : ''}`}
            onClick={() => setTab('recommend')}
          >
            リコメンド
          </button>
          <button
            className={`pill ${tab === 'rival' ? 'active' : ''}`}
            onClick={() => setTab('rival')}
          >
            ライバル
          </button>
          <button
            className={`pill ${tab === 'arena' ? 'active' : ''}`}
            onClick={() => setTab('arena')}
          >
            アリーナ
          </button>
          <button
            className={`pill ${tab === 'tournament' ? 'active' : ''}`}
            onClick={() => setTab('tournament')}
          >
            大会
          </button>
          <button
            className={`pill ${tab === 'analytics' ? 'active' : ''}`}
            onClick={() => setTab('analytics')}
          >
            分析・弱点対策 ({runHistory.entries.length})
          </button>
          <button
            className={`pill ${tab === 'saved' ? 'active' : ''}`}
            onClick={() => setTab('saved')}
          >
            保存・共有譜面 ({savedCharts.length})
          </button>
          <button
            className={`pill ${tab === 'config' ? 'active' : ''}`}
            onClick={() => setTab('config')}
          >
            全体コンフィグ
          </button>
        </div>
      </div>

      {tab === 'hub' && (
        <div className="home-grid" data-pad-first>
          <div className="hub-card primary" role="button" tabIndex={0} onClick={onStartTraining}>
            <div className="hub-badge">自動生成</div>
            <h2>1. 自動生成トレーニング</h2>
            <p>
              乱打・階段・ガチ押し・同時押し・皿複合・連皿・CN・S乱・ズレ・ソフラン・軸・パターン練習・総合Mixを、リアルタイム打鍵判定＆仮想ゲージ付きで練習します。
            </p>
            <div className="hub-cta">プレイ画面へ進む →</div>
          </div>

          <div className="hub-card" role="button" tabIndex={0} onClick={() => setTab('arena')}>
            <div className="hub-badge">NEW</div>
            <h2>2. アリーナ</h2>
            <p>
              選んだ BMS や生成した譜面を、4人（最大16人）が同じ時刻に始めて EX スコアを競います。曲ごとに1位は2点、2位は1点が入り、合計点で順位が決まります。相手のレーンも見られます。譜面を持っていない人には、部屋から届きます。
            </p>
            <div className="hub-cta">アリーナを開く →</div>
          </div>

          <div className="hub-card" role="button" tabIndex={0} onClick={() => setTab('dan')}>
            <div className="hub-badge">NEW</div>
            <h2>3. 段位認定</h2>
            <p>
              読み込んだ難易度表に入っている段位コースに挑戦します。4曲を、ゲージとコンボを引き継いで続けて遊びます。持っていない曲は、その場で取得できます。
            </p>
            <div className="hub-cta">段位を選ぶ →</div>
          </div>

          <div className="hub-card" role="button" tabIndex={0} onClick={() => setTab('tournament')}>
            <div className="hub-badge">PLAY</div>
            <h2>4. カジュアル大会</h2>
            <p>
              BMS の課題曲とルールを決めて、誰でも大会を開けます。期間中は何度でも挑戦でき、曲ごとのベストで順位が決まります。
            </p>
            <div className="hub-cta">大会を見る →</div>
          </div>

          <div className="hub-card" role="button" tabIndex={0} onClick={() => setTab('bms')}>
            <div className="hub-badge">NEW</div>
            <h2>5. BMSモード</h2>
            <p>
              手元の BMS フォルダを読み込んで、難易度表やノーツレーダーを見ながら選び、難易度表の曲は、持っていなくても取得してそのまま遊べます。
            </p>
            <div className="hub-cta">BMS 選曲を開く →</div>
          </div>

          <div className="hub-card" role="button" tabIndex={0} onClick={() => setTab('analytics')}>
            <div className="hub-badge">BPIM2風 系統分析 ＆ 7選メニュー</div>
            <h2>6. 系統別分析・弱点対策</h2>
            <p>
              完走履歴から12系統別の得意・不得意バーグラフを自動算出し、苦手系統や「悩み別おすすめメニュー7選」からワンクリックで対策譜面を開始できます。
            </p>
            <div className="hub-cta">分析・対策メニューを開く →</div>
          </div>

          <div className="hub-card" role="button" tabIndex={0} onClick={() => setTab('saved')}>
            <div className="hub-badge">ローカル保存 ＆ コード共有</div>
            <h2>7. 保存済み・共有譜面</h2>
            <p>
              お気に入り譜面の保存リストや、サーバー不要の共有コード（{SHARE_PREFIX}...）から設定・配置・速度倍率をまとめて再現できます。
            </p>
            <div className="hub-cta">マイ譜面・コード読込を開く →</div>
          </div>

          <div className="hub-card" role="button" tabIndex={0} onClick={() => setTab('config')}>
            <div className="hub-badge">カスタマイズ</div>
            <h2>8. 全体コンフィグ</h2>
            <p>
              1P/2P切替、PHOENIXWAN設定、壁カバー（SUDDEN+ / LIFT）画像・動画、自作判定画像スキン、色覚配慮パレット・ノーツ配色を行えます。
            </p>
            <div className="hub-cta">設定を開く →</div>
          </div>

          <div className="hub-card" role="button" tabIndex={0} onClick={() => setTab('recommend')}>
            <div className="hub-badge">NEW</div>
            <h2>9. リコメンド</h2>
            <p>
              beatoraja・LR2 のプレイ記録や IIDX のスコアデータ（CSV）から、今の地力と得意・不得意を推定し、ランプを更新できそうな譜面を選びます。
            </p>
            <div className="hub-cta">リコメンドを開く →</div>
          </div>

          <div className="hub-card" role="button" tabIndex={0} onClick={() => setTab('rival')}>
            <div className="hub-badge">NEW</div>
            <h2>10. ライバル</h2>
            <p>
              記録のカードを渡し合って、ランプ・スコア・傾向別に比べます。生成した譜面を送って、同じ譜面で勝負もできます。
            </p>
            <div className="hub-cta">ライバルを開く →</div>
          </div>

          <div className="hub-card" role="button" tabIndex={0} onClick={() => setTab('editor')}>
            <div className="hub-badge">NEW</div>
            <h2>11. 譜面創作モード</h2>
            <p>
              持っている BMS の曲や、難易度表の曲に、自分の譜面を作ります。元の曲の音がそのまま鳴り、作った途中でも、好きな小節から試しに遊べます。
            </p>
            <div className="hub-cta">曲を選んで作る →</div>
          </div>

        </div>
      )}

      {tab === 'songs' && <SongListView runs={runHistory.bmsRuns} practiceRuns={completeRuns} onPlay={(chart) => onPlayBms(chart, 'songs')} onLaunchSpec={onLaunchSpec} />}
      {(tab === 'bms' || tab === 'dan') && <BmsSelectView key={tab} top={tab === 'dan' ? 'dan' : 'root'} onPlay={(chart) => onPlayBms(chart, tab)} onCourse={(course, charts) => onCourse(course, charts, tab)} runs={runHistory.bmsRuns} onOpenRun={onOpenRun} />}
      {tab === 'editor' && (editing
        ? <EditorView onTest={onTestChart} onClose={() => setEditing(false)} />
        : <BmsSelectView key="editor" onPick={async (song) => {
            await beginEdit(song);
            setEditing(true);
          }} onPlay={onPlayBms} onCourse={(course, charts) => onCourse(course, charts, 'dan')} runs={runHistory.bmsRuns} onOpenRun={onOpenRun} />)}
      {tab === 'arena' && <ArenaView arena={arena} current={arenaSpec} savedCharts={savedCharts} settings={settings} />}
      {tab === 'rival' && (
        <RivalView runs={runHistory.completeRuns} onLoadSavedChart={onLoadSavedChart} onUpdateSettings={onUpdateSettings} />
      )}
      {tab === 'tournament' && (
        <TournamentView
          settings={settings}
          runs={allRuns}
          onPlayBms={(chart) => onPlayBms(chart, 'tournament')}
          onUpdateSettings={onUpdateSettings}
          onAttempt={onTournamentAttempt}
          onBorrowSetup={onBorrowSetup}
        />
      )}
      {tab === 'recommend' && <RecommendView runs={completeRuns} onLaunchSpec={onLaunchSpec} />}

      {tab === 'analytics' && (
        <AnalyticsView
          runHistory={runHistory}
          onOpenRun={onOpenRun}
          currentLevel={currentLevel}
          judgeTiming={settings.judgeTiming}
          onLaunchSpec={onLaunchSpec}
        />
      )}

      {tab === 'saved' && (
        <div className="home-stack">
          <div className="panel">
            <div className="panel-header">
              <h2 className="panel-title">共有コード（{SHARE_PREFIX}...）から譜面を読み込む</h2>
              <span className="panel-sub">個人情報・ログイン不要／配置・速度倍率も再現</span>
            </div>
            <div className="inline-row">
              <input
                type="text"
                className="text-input"
                placeholder={`${SHARE_PREFIX}... の共有コードをここに貼り付け`}
                value={importCode}
                onChange={(e) => setImportCode(e.target.value)}
              />
              <button className="btn btn-primary" onClick={handleImportSubmit}>
                読み込んでプレイ
              </button>
            </div>
            {importError && <div className="error-text">{importError}</div>}
          </div>

          <div className="panel">
            <div className="panel-header">
              <h2 className="panel-title">保存済みマイ譜面一覧（ブラウザ内ローカル保存）</h2>
              <button className="btn btn-sm btn-primary" onClick={onStartTraining}>
                プレイ画面で新しく保存する
              </button>
            </div>
            {savedCharts.length === 0 ? (
              <p className="panel-sub">
                まだ保存された譜面はありません。プレイ画面の「4. 保存・共有コード」タブから登録できます。
              </p>
            ) : (
              <div className="saved-list">
                {savedCharts.map((item) => (
                  <div key={item.id} className="saved-item">
                    <div>
                      <div className="saved-title">{item.title}</div>
                      <SavedChartTags config={item.config} />
                      {item.comment && <div className="saved-comment">{item.comment}</div>}
                      <div className="saved-meta">
                        Lv.{item.config.level} / BPM {item.config.bpm} / 密度 {item.config.density} n/s
                        {item.placement ? ` / ${item.placement.toUpperCase()}` : ''}
                        {item.playbackRate ? ` / ${item.playbackRate.toFixed(2)}x` : ''}
                        {' / '}Seed {item.config.seed}
                      </div>
                    </div>
                    <div className="inline-row">
                      <button
                        className="btn btn-sm btn-primary"
                        onClick={() => onLoadSavedChart(item)}
                      >
                        ロードして練習
                      </button>
                      <button
                        className="btn btn-sm"
                        onClick={() => void handleCopySavedCode(item)}
                      >
                        {copiedId === item.id ? 'コピー完了!' : '共有コードコピー'}
                      </button>
                      <button
                        className="btn btn-sm btn-danger"
                        onClick={() => onDeleteSavedChart(item.id)}
                      >
                        削除
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'config' && (
        <div className="home-stack">
          <div className="two-col-panels">
            <div className="panel">
              <div className="panel-header">
                <h2 className="panel-title">基本プレイ環境・コントローラー</h2>
              </div>
              <div className="sound-row">
                <span>デフォルトプレイサイド</span>
                <div className="inline-row">
                  {(['1P', '2P'] as const).map((side) => (
                    <button
                      key={side}
                      className={`pill ${settings.side === side ? 'active' : ''}`}
                      style={{ padding: '5px 14px' }}
                      onClick={() => onUpdateSettings((s) => ({ ...s, side }))}
                    >
                      {side}（{side === '1P' ? '左レーン' : '右レーン'}）
                    </button>
                  ))}
                </div>
              </div>

              <div className="sound-row">
                <div>
                  <div>PHOENIXWAN+ / LMT 接続</div>
                  <div className="bind-desc">
                    {connectedGamepad ?? '未接続（USB接続後にどれかボタンを押すと自動認識）'}
                  </div>
                </div>
                <button className="btn btn-sm btn-primary" onClick={onOpenControllerModal}>
                  ボタン設定を開く
                </button>
              </div>
            </div>

            <div className="panel">
              <div className="panel-header">
                <h2 className="panel-title">壁型 SUDDEN+ / LIFT 背景（画像・動画対応）</h2>
                <span className="panel-sub">ローカル IndexedDB 保存</span>
              </div>

              <div className="sound-row">
                <div>
                  <div>SUDDEN+ 壁カバー</div>
                  <div className="bind-desc">
                    {suddenMedia
                      ? `${suddenMedia.kind === 'video' ? '[動画]' : '[画像]'} ${suddenMedia.name}`
                      : '標準ダークシャッター'}
                  </div>
                </div>
                <div className="inline-row">
                  <FilePick focusable label="画像/動画を選択" accept="image/*,video/mp4,video/webm" onPick={([file]) => onUploadCoverMedia('sudden', file)} />
                  {suddenMedia && (
                    <button
                      className="btn btn-sm btn-danger"
                      onClick={() => onClearCoverMedia('sudden')}
                    >
                      解除
                    </button>
                  )}
                </div>
              </div>

              <div className="sound-row">
                <div>
                  <div>LIFT 壁カバー</div>
                  <div className="bind-desc">
                    {liftMedia
                      ? `${liftMedia.kind === 'video' ? '[動画]' : '[画像]'} ${liftMedia.name}`
                      : '標準ダーク土台'}
                  </div>
                </div>
                <div className="inline-row">
                  <FilePick focusable label="画像/動画を選択" accept="image/*,video/mp4,video/webm" onPick={([file]) => onUploadCoverMedia('lift', file)} />
                  {liftMedia && (
                    <button
                      className="btn btn-sm btn-danger"
                      onClick={() => onClearCoverMedia('lift')}
                    >
                      解除
                    </button>
                  )}
                </div>
              </div>

              {mediaError && <div className="error-text">{mediaError}</div>}
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <h2 className="panel-title">自作判定文字スキン（透過PNG / WebP・IndexedDB保存）</h2>
              <span className="panel-sub">
                プレイ画面タブ2で「自作画像スキン」を選ぶと反映（未登録項目はテキスト表示）
              </span>
            </div>
            <div className="color-grid">
              {ALL_JUDGE_KINDS.map((kind) => {
                const asset = judgeSkins[kind];
                return (
                  <div key={kind} className="sound-row" style={{ marginBottom: 0 }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{kind}</div>
                      <div className="bind-desc">{asset ? asset.name : '未登録（テキスト）'}</div>
                    </div>
                    <div className="inline-row">
                      <FilePick focusable label="読込" accept="image/png,image/webp,image/gif,image/jpeg" onPick={([file]) => onUploadJudgeSkin(kind, file)} />
                      {asset && (
                        <button
                          className="btn btn-sm btn-danger"
                          onClick={() => onClearJudgeSkin(kind)}
                        >
                          削除
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <h2 className="panel-title">ノーツのデザイン・配色 ＆ 色覚多様性プリセット（自動保存）</h2>
            </div>
            <NoteDesignPanel
              settings={settings}
              onChange={(patch) => onUpdateSettings((prev) => ({ ...prev, ...patch }))}
            />
            <NoteColorPanel
              settings={settings}
              onChange={(patch) => onUpdateSettings((prev) => ({ ...prev, ...patch }))}
            />
            <div className="info-hint" style={{ marginTop: 8 }}>
              ※ 押している間は「光」の色になり、途中で離したり始点を逃したりすると、暗い色で残ります。同じ設定は、トレーニング画面の「2. 判定・表示・詳細」にもあります。
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** 選曲用のタグは、配置・倍率に左右されない正規配置・1.00倍で求める。 */
function SavedChartTags({ config }: { config: GeneratorConfig }) {
  const traits = useMemo(() => analyzeGenerated(generateChart(config)), [config]);
  return <TraitTagList traits={traits} />;
}
