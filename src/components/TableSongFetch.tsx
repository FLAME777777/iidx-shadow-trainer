import { useSyncExternalStore } from 'react';
import { megabytes } from '../engine/arena/songParts';
import type { TableEntry } from '../engine/bms/difficultyTable';
import { linkLabel } from '../engine/bms/songLink';
import { answerFetch, cancelFetch, fetchEntry, keyOf, percentOf, searchUrl, tableFetches } from '../tableSongs';

/** 難易度表の、持っていない譜面を手に入れる。進み具合・確認・失敗の理由と、やり直し（LINK-005〜007） */
export function TableSongFetch({ entry, label = '取得する', onStart }: { entry: TableEntry; label?: string; onStart?: () => void }) {
  const f = useSyncExternalStore(tableFetches.subscribe, tableFetches.get).get(keyOf(entry));
  const start = onStart ?? (() => void fetchEntry(entry).catch(() => undefined));
  const key = keyOf(entry);
  if (!f) return <button className="btn btn-primary" onClick={start}>{label}</button>;
  const percent = percentOf(f);
  return (
    <div className="song-fetch">
      {f.state === 'failed' ? (
        <>
          <div className="error-text" role="alert">「{entry.title}」を取得できませんでした: {f.text}</div>
          <div className="bms-tools">
            <button className="btn btn-sm" onClick={start}>やり直す</button>
            <button className="btn btn-sm" onClick={() => cancelFetch(key)}>閉じる</button>
            {f.links.map((l) => <a key={l.url} href={l.url} target="_blank" rel="noreferrer noopener">{l.text === '配布元のページ' ? l.text : linkLabel(l)}</a>)}
            <a href={searchUrl(entry)} target="_blank" rel="noreferrer noopener">検索する</a>
          </div>
          <p className="hint-text">ブラウザで保存できたら、「保存した書庫を開く」で読み込めます。</p>
        </>
      ) : f.state === 'drive' ? (
        <>
          <div role="alert">Google Drive からの確認:「{f.text || entry.title}」は大きいため、Google ではウイルスを調べられません。読み込みますか？</div>
          <p className="hint-text">このアプリは、書庫の中の譜面と音だけを取り出し、プログラムは取り出しません。</p>
          <div className="bms-tools">
            <button className="btn btn-sm btn-primary" onClick={() => answerFetch(key, 'yes')}>読み込む</button>
            <button className="btn btn-sm" onClick={() => answerFetch(key, 'always')}>今後も聞かずに読み込む</button>
            <button className="btn btn-sm" onClick={() => cancelFetch(key)}>やめる</button>
          </div>
        </>
      ) : f.state === 'choose' ? (
        <>
          <div role="alert">配布ページに書庫がいくつかあり、「{entry.title}」がどれか分かりません。選んでください。</div>
          <ul className="weak-retry">
            {f.links.map((l) => <li key={l.url}>{linkLabel(l)} <button className="btn btn-sm" onClick={() => answerFetch(key, l)}>これを読み込む</button></li>)}
          </ul>
          <button className="btn btn-sm" onClick={() => answerFetch(key, null)}>この中にはない</button>
        </>
      ) : (
        <>
          <div className="bms-tools">
            <span role="status">「{entry.title}」 {f.text}{f.state === 'loading' && f.done > 0 && ` ${percent === null ? '' : `${percent}%`}（${megabytes(f.done)}${f.total ? ` / ${megabytes(f.total)}` : ''}）`}</span>
            <button className="btn btn-sm" onClick={() => cancelFetch(key)}>やめる</button>
          </div>
          {percent !== null && <div className="theater-progress-track" role="progressbar" aria-label="曲の取得" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}><div className="theater-progress-fill" style={{ width: `${percent}%` }} /></div>}
        </>
      )}
    </div>
  );
}
