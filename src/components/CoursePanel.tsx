import { constraintText } from '../engine/course';
import type { Course, CourseRecord, CourseResult } from '../engine/course';
import type { TableEntry } from '../engine/bms/difficultyTable';
import { TableSongFetch } from './TableSongFetch';
import { fetchMark, keyOf, tableFetches } from '../tableSongs';
import { GameFrame } from './game/GameFrame';
import { useSyncExternalStore } from 'react';

const TROPHIES: Record<string, string> = { bronzemedal: '銅', silvermedal: '銀', goldmedal: '金' };
const trophyText = (names: readonly string[]): string => names.map((n) => TROPHIES[n] ?? n).join('・');
const rate = (ex: number, max: number) => (max > 0 ? `${((ex / max) * 100).toFixed(1)}%` : '-');

/** 選んでいるコースの、曲と制約と成績 */
export function CoursePanel({ course, entries, owned, record }: { course: Course; entries: readonly TableEntry[]; owned: (e: TableEntry) => boolean; record?: CourseRecord; }) {
  const fetches = useSyncExternalStore(tableFetches.subscribe, tableFetches.get);
  const missing = entries.filter((e) => !owned(e));
  return (
    <div className="course-card">
      <h2>{course.name}</h2>
      <p>{constraintText(course)}</p>
      <ol className="course-songs">
        {entries.map((e, i) => <li key={i} className={owned(e) ? '' : 'missing'}><b>{e.level}</b><span>{e.title}</span>{!owned(e) && <em>{fetchMark(fetches.get(keyOf(e))) || (e.url || e.urlDiff ? '未取得' : '入手先なし')}</em>}</li>)}
      </ol>
      {missing.length > 0 && <p className="course-missing">足りない {missing.length} 曲は、始めるときに取得します。</p>}
      {missing.filter((e) => fetches.has(keyOf(e))).map((e) => <TableSongFetch key={keyOf(e)} entry={e} />)}
      {course.trophies.length > 0 && <ul className="course-medals">{course.trophies.map((t) => <li key={t.name} className={record?.trophies.includes(t.name) ? 'on' : ''}><b>{trophyText([t.name])}</b>BP {t.missrate}% 以下・スコア {t.scorerate}% 以上</li>)}</ul>}
      <dl className="facts">
        <div><dt>成績</dt><dd className={record ? (record.passed ? 'good' : 'bad') : ''}>{record ? (record.passed ? '合格' : '不合格') : '未挑戦'}</dd></div>
        {record && <><div><dt>スコア</dt><dd>{rate(record.bestEx, record.maxEx)}</dd></div><div><dt>最小BP</dt><dd>{record.minBp}</dd></div><div><dt>挑戦</dt><dd>{record.plays}<small>回</small></dd></div></>}
      </dl>
    </div>
  );
}

/** 段位の結果の画面（SCR-009）。合否、曲ごとの成績と合計 */
export function CourseResultView({ result, onClose }: { result: CourseResult; onClose: () => void }) {
  return (
    <div className="modal-backdrop result-page">
      <div className="modal-card" role="dialog" aria-label="段位認定の結果">
        <GameFrame title="COURSE RESULT" info={result.name} guide={[{ keys: '鍵盤', text: '段位を選ぶ画面へ' }]} onBack={onClose} className="course-result">
          <div className={`course-verdict ${result.passed ? 'passed' : 'failed'}`}>
            <strong>{result.passed ? '合格' : '不合格'}</strong>
            <span>{result.name}</span>
            {result.trophies.length > 0 && <em>メダル {trophyText(result.trophies)}</em>}
          </div>
          <table>
            <thead><tr><th>曲</th><th>EXスコア</th><th>BP</th><th>ゲージ</th></tr></thead>
            <tbody>{result.stages.map((s, i) => <tr key={i} className={s.passed ? '' : 'failed'}><td>{i + 1}. {s.title}</td><td>{s.exScore}<small>{rate(s.exScore, s.maxEx)}</small></td><td>{s.bp}</td><td>{s.gauge.toFixed(0)}%</td></tr>)}</tbody>
            <tfoot><tr><th>合計　MAXコンボ {result.maxCombo}</th><td>{result.exScore}<small>{rate(result.exScore, result.maxEx)}</small></td><td>{result.bp}</td><td /></tr></tfoot>
          </table>
        </GameFrame>
      </div>
    </div>
  );
}
