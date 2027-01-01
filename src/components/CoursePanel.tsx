import { constraintText } from '../engine/course';
import type { Course, CourseRecord, CourseResult } from '../engine/course';
import type { TableEntry } from '../engine/bms/difficultyTable';
import { TableSongFetch } from './TableSongFetch';
import { keyOf, tableFetches } from '../tableSongs';
import { useSyncExternalStore } from 'react';

const TROPHIES: Record<string, string> = { bronzemedal: '銅', silvermedal: '銀', goldmedal: '金' };
const trophyText = (names: readonly string[]): string => names.map((n) => TROPHIES[n] ?? n).join('・');
const rate = (ex: number, max: number) => (max > 0 ? `${((ex / max) * 100).toFixed(1)}%` : '-');

/** 選んでいるコースの、曲と制約と成績 */
export function CoursePanel({ course, entries, owned, record, onStart }: { course: Course; entries: readonly TableEntry[]; owned: (e: TableEntry) => boolean; record?: CourseRecord; onStart: () => void }) {
  const fetches = useSyncExternalStore(tableFetches.subscribe, tableFetches.get);
  const missing = entries.filter((e) => !owned(e));
  return (
    <div className="bms-detail">
      <h2 className="bms-title">{course.name}</h2>
      <span className="panel-sub">{constraintText(course)}</span>
      <ol className="course-songs">
        {entries.map((e, i) => <li key={i}>{e.level && <span className="bms-level">{e.level}</span>} {e.title}{!owned(e) && <span className="panel-sub">　{e.url || e.urlDiff ? '未取得' : '入手先なし'}</span>}</li>)}
      </ol>
      {course.trophies.map((t) => <span key={t.name} className="panel-sub">{trophyText([t.name])}: BP {t.missrate}% 以下・スコア {t.scorerate}% 以上</span>)}
      {record && (
        <dl className="bms-record">
          <dt>成績</dt><dd>{record.passed ? `合格${record.trophies.length > 0 ? `（${trophyText(record.trophies)}）` : ''}` : '不合格'}</dd>
          <dt>EXスコア</dt><dd>{record.bestEx}（{rate(record.bestEx, record.maxEx)}）</dd>
          <dt>最小BP</dt><dd>{record.minBp}</dd>
          <dt>挑戦</dt><dd>{record.plays}回</dd>
        </dl>
      )}
      {missing.filter((e) => fetches.has(keyOf(e))).map((e) => <TableSongFetch key={keyOf(e)} entry={e} />)}
      <button className="btn btn-primary" onClick={onStart}>{missing.length > 0 ? `足りない ${missing.length} 曲を取得して始める（白鍵）` : '段位認定を始める（白鍵）'}</button>
    </div>
  );
}

/** コースの成績。曲ごとと、合計 */
export function CourseResultView({ result, onClose }: { result: CourseResult; onClose: () => void }) {
  return (
    <div className="modal-backdrop">
      <div className="modal-card" role="dialog" aria-label="段位認定の結果">
        <h2 className={`course-verdict ${result.passed ? 'passed' : 'failed'}`}>{result.name}　{result.passed ? '合格' : '不合格'}</h2>
        {result.trophies.length > 0 && <p>メダル: {trophyText(result.trophies)}</p>}
        <table className="lane-table">
          <thead><tr><th>曲</th><th>EXスコア</th><th>BP</th><th>ゲージ</th></tr></thead>
          <tbody>
            {result.stages.map((s, i) => <tr key={i}><td>{i + 1}. {s.title}</td><td>{s.exScore}（{rate(s.exScore, s.maxEx)}）</td><td>{s.bp}</td><td>{s.gauge.toFixed(0)}%</td></tr>)}
            <tr><th>合計</th><td>{result.exScore}（{rate(result.exScore, result.maxEx)}）</td><td>{result.bp}</td><td>MAXコンボ {result.maxCombo}</td></tr>
          </tbody>
        </table>
        <p className="panel-sub">どの鍵盤でも、選曲へ戻ります</p>
        <button className="btn btn-primary" onClick={onClose}>選曲へ戻る</button>
      </div>
    </div>
  );
}
