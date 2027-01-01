import { useEffect, useRef, useState } from 'react';
import { megabytes } from '../engine/arena/songParts';
import type { StoredFile } from '../engine/bms/songStore';
import { linkLabel } from '../engine/bms/songLink';
import { openLink, openSaved } from '../storedSongs';
import type { LinkResult } from '../storedSongs';
import { FilePick } from './FilePick';

interface Props {
  /** 読み込めたとき */
  onAdded?: () => void;
}

/** 配布元のリンクか、保存した書庫から、曲を読み込む（LINK-001〜004） */
export function SongLinkPanel({ onAdded }: Props) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ text: string; url: string | null } | null>(null);
  const [result, setResult] = useState<LinkResult | null>(null);
  /** 先に読んだ差分。次に読むものを、元の曲とみなす */
  const [diff, setDiff] = useState<StoredFile[] | null>(null);
  const [question, setQuestion] = useState<{ name: string; answer: (yes: boolean) => void } | null>(null);
  const aliveRef = useRef(true);
  const stopRef = useRef<AbortController | null>(null);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      stopRef.current?.abort();
    };
  }, []);

  const run = async (from: string | null, task: () => Promise<LinkResult>) => {
    stopRef.current = new AbortController();
    setBusy('読み込んでいます…');
    setProblem(null);
    setResult(null);
    try {
      const next = await task();
      if (next.kind === 'added') onAdded?.();
      if (!aliveRef.current) return;
      setResult(next);
      if (next.kind === 'need-base') setDiff(next.diff);
      if (next.kind === 'added') setDiff(null);
    } catch (e) {
      if (aliveRef.current) setProblem({ text: e instanceof Error ? e.message : String(e), url: from });
    } finally {
      if (aliveRef.current) {
        setBusy(null);
        setQuestion(null);
      }
    }
  };
  const open = (at: string) =>
    void run(at, () => openLink(at, (done, total) => aliveRef.current && setBusy(`読み込んでいます… ${megabytes(done)}${total ? ` / ${megabytes(total)}` : ''}`), (name) => new Promise((answer) => {
      stopRef.current?.signal.addEventListener('abort', () => answer(false));
      setQuestion({ name, answer });
    }), diff, stopRef.current?.signal));

  return (
    <div className="song-link">
      <div className="bms-tools">
        <input type="url" size={48} value={text} placeholder="https://…（zip などの配布リンク）" aria-label="曲の配布リンク" onChange={(e) => setText(e.target.value)} />
        <button className="btn btn-sm" disabled={busy !== null || text.trim() === ''} onClick={() => open(text)}>リンクから読み込む</button>
        <FilePick label="保存した書庫を開く" accept=".zip,.rar,.7z,.lzh,.bms,.bme,.bml" disabled={busy !== null} onPick={([file]) => void run(null, () => openSaved(file, diff))} />
      </div>
      {busy && <div className="bms-tools"><span className="panel-sub" role="status">{busy}</span><button className="btn btn-sm" onClick={() => stopRef.current?.abort()}>やめる</button></div>}
      {question && (
        <div className="bms-tools" role="alert">
          <span>Google Drive からの確認:「{question.name}」は大きいため、Google ではウイルスを調べられません。読み込みますか？</span>
          <button className="btn btn-sm btn-primary" onClick={() => { question.answer(true); setQuestion(null); }}>読み込む</button>
        </div>
      )}
      {diff && (
        <div className="bms-tools">
          <span role="status">差分の譜面だけでした。続けて、元の曲を読み込んでください（リンク・書庫のどちらでも）。</span>
          <button className="btn btn-sm" onClick={() => setDiff(null)}>差分を取り消す</button>
        </div>
      )}
      {problem && (
        <div className="error-text" role="alert">
          {problem.text} {problem.url && <a href={problem.url} target="_blank" rel="noreferrer noopener">ブラウザで開く</a>}
        </div>
      )}
      {result?.kind === 'added' && <div role="status">{result.charts.length} 譜面を読み込みました: {result.charts.slice(0, 3).map((c) => c.title).join('、')}{result.charts.length > 3 && ' ほか'}{result.silent && '（音のファイルは入っていませんでした）'}</div>}
      {result?.kind === 'page' && (
        <div>
          <p className="panel-sub">
            ここは配布ページでした。{result.links.length > 0 ? '読み込むものを選んでください。' : '書庫へのリンクは見つかりませんでした。'} <a href={result.url} target="_blank" rel="noreferrer noopener">ページをブラウザで開く</a>
          </p>
          <ul className="weak-retry">
            {result.links.map((l) => (
              <li key={l.url}>
                {linkLabel(l)}{' '}
                {l.direct
                  ? <button className="btn btn-sm" disabled={busy !== null} onClick={() => open(l.url)}>これを読み込む</button>
                  : <a href={l.url} target="_blank" rel="noreferrer noopener">ブラウザで開いて保存する</a>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="hint-text">押したときだけ、配布元から1つずつ読みます。読み込んだ曲はこのアプリの中に置きます。使い方や再配布の条件は、配布元の説明に従ってください。</p>
    </div>
  );
}
