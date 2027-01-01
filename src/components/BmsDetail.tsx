import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import { bmsToChart, readBmsChart } from '../engine/bms/bmsChart';
import type { BmsChartData } from '../engine/bms/bmsChart';
import { analyzeBmsSong } from '../engine/bms/bmsFile';
import type { BmsDetail, BmsSong } from '../engine/bms/bmsFile';
import { BMS_OPTION_LABELS } from '../engine/bms/bmsPlay';
import type { ChartHistory } from '../engine/bms/bmsPlay';
import type { TableEntry } from '../engine/bms/difficultyTable';
import type { RunRecord } from '../engine/runTypes';
import type { ChartData, ChartSource } from '../engine/types';
import { keyOf } from '../tableSongs';
import { BmsRadar } from './BmsRadar';
import { TraitTagList } from './ChartTraits';
import { SongPractice } from './SongPractice';
import { TableSongFetch } from './TableSongFetch';

/** 持っていない譜面。取得して、そのまま遊ぶ */
export function MissingPanel({ entry, history, onFetch }: { entry: TableEntry; history?: ChartHistory; onFetch: () => void }) {
  return (
    <div className="bms-detail">
      <h2 className="bms-title">{entry.title}</h2>
      <span className="panel-sub">{entry.artist}</span>
      {history && <PlayRecord history={history} />}
      <span className="panel-sub">{entry.url || entry.urlDiff ? 'この譜面は手元にありません。難易度表のリンクから取得して、そのまま遊べます。' : 'この譜面は手元になく、表に入手先も書かれていません。同じ曲がほかの表にあれば、そのリンクから探します。'}</span>
      <TableSongFetch key={keyOf(entry)} entry={entry} label="取得して遊ぶ（1鍵）" onStart={onFetch} />
      {entry.url && <a href={entry.url} target="_blank" rel="noreferrer noopener">曲の配布ページを開く（5鍵）</a>}
      {entry.urlDiff && <a href={entry.urlDiff} target="_blank" rel="noreferrer noopener">差分の配布ページを開く（7鍵）</a>}
    </div>
  );
}

type Detail = { md5: string; result?: BmsDetail; error?: string };

function PlayRecord({ history }: { history: ChartHistory }) {
  const { best } = history;
  return (
    <dl className="bms-record">
      <dt>ランプ</dt>
      <dd>{best.lamp}{best.achievedAt !== null && `（${new Date(best.achievedAt).toLocaleDateString('ja-JP')}）`}</dd>
      <dt>最小BP</dt>
      <dd>{history.bestBp ?? '-'}</dd>
      <dt>EXスコア</dt>
      <dd>{history.bestExScore ?? '-'}</dd>
      <dt>MAXコンボ</dt>
      <dd>{history.maxCombo ?? '-'}</dd>
      <dt>プレイ回数</dt>
      <dd>{history.playCount}{history.lastPlayedAt !== null && `（最後 ${new Date(history.lastPlayedAt).toLocaleDateString('ja-JP')}）`}</dd>
      <dt>オプション</dt>
      <dd>{history.lastOption ? BMS_OPTION_LABELS[history.lastOption] : '-'}</dd>
    </dl>
  );
}

/** このアプリでのプレイ */
function OwnRuns({ runs, onOpenRun }: { runs: readonly RunRecord[]; onOpenRun: (record: RunRecord) => void }) {
  return (
    <div>
      <h4 className="analysis-sub">このアプリでの記録（{runs.length} 回）</h4>
      <ul className="weak-retry">
        {runs.slice(0, 5).map((r) => (
          <li key={r.id}>
            {new Date(r.startedAt).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} {r.entry.clearLamp} EX {r.digest.exScore} BP {r.digest.counts.BAD + r.digest.counts.POOR}{' '}
            <button className="btn btn-sm" onClick={() => onOpenRun(r)}>リザルト</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

interface BmsDetailProps {
  /** このアプリで通しで遊んだ記録 */
  runs: readonly RunRecord[];
  onPlay: (chart: ChartData) => void;
  onOpenRun: (record: RunRecord) => void;
  /** 難所の練習を開いているか */
  practice: boolean;
  onPractice: (open: boolean) => void;
  playLabel?: string;
  song: BmsSong;
  history?: ChartHistory;
}

export function BmsDetailPanel({ song, history, runs, onPlay, onOpenRun, practice, onPractice, playLabel = 'この譜面で遊ぶ（1鍵）' }: BmsDetailProps) {
  const [playError, setPlayError] = useState<string | null>(null);
  const [practiceData, setPracticeData] = useState<BmsChartData | null>(null);
  const source = useMemo((): ChartSource => ({ kind: 'bms', md5: song.md5, title: song.title, artist: song.artist, level: song.level }), [song]);
  const withData = async (then: (data: BmsChartData) => void) => {
    try {
      const { data } = readBmsChart(new Uint8Array(await song.file.arrayBuffer()));
      then(data);
    } catch (e) {
      setPlayError(e instanceof Error ? e.message : String(e));
    }
  };
  const readPractice = useEffectEvent(() => void withData(setPracticeData));
  useEffect(() => {
    if (practice) readPractice();
  }, [practice, song]);
  const [detail, setDetail] = useState<Detail | null>(null);
  useEffect(() => {
    let alive = true;
    analyzeBmsSong(song)
      .then((result) => alive && setDetail({ md5: song.md5, result }))
      .catch((e: unknown) => alive && setDetail({ md5: song.md5, error: e instanceof Error ? e.message : String(e) }));
    return () => {
      alive = false;
    };
  }, [song]);
  const shown = detail?.md5 === song.md5 ? detail : null;
  return (
    <div className="bms-detail">
      <h2 className="bms-title">{song.title}</h2>
      <span className="panel-sub">{song.artist}</span>
      {history && <PlayRecord history={history} />}
      {!shown && <span className="panel-sub">計算中…</span>}
      {shown?.error && <div className="error-text">この譜面は読めません: {shown.error}</div>}
      {shown?.result && (
        <>
          <button className="btn btn-primary" onClick={() => void withData((data) => onPlay(bmsToChart(data, source)))}>{playLabel}</button>
          {practice ? (
            <div data-pad-scope>
              <button className="btn btn-sm" onClick={() => onPractice(false)}>← 選曲へ戻る（2鍵）</button>
              {practiceData && <SongPractice data={practiceData} source={source} onPlay={onPlay} />}
            </div>
          ) : <button className="btn" onClick={() => onPractice(true)}>難所を調べて、専用の練習譜面を作る（3鍵）</button>}
          {playError && <div className="error-text" role="alert">{playError}</div>}
          <BmsRadar radar={shown.result.radar} />
          <div>
            <TraitTagList traits={shown.result.traits} />
          </div>
          <span className="panel-sub">
            {shown.result.noteCount} ノーツ。値は譜面から計算した本アプリ独自の目安で、上限はありません
          </span>
          {runs.length > 0 && <OwnRuns runs={runs} onOpenRun={onOpenRun} />}
          {shown.result.warnings.map((w) => (
            <span key={w} className="panel-sub">{w}</span>
          ))}
        </>
      )}
    </div>
  );
}
