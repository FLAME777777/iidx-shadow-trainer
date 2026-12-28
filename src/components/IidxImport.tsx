import { useEffect, useState } from 'react';
import { libraryChanged } from '../engine/bms/library';
import { clearIidx, loadRadars, loadSnapshots, saveRadars, saveSnapshot } from '../engine/iidx/iidxStore';
import { radarFinder, readRadarCsv } from '../engine/iidx/radarCsv';
import type { IidxRadar } from '../engine/iidx/radarCsv';
import { readScoreCsv } from '../engine/iidx/scoreCsv';
import type { IidxSnapshot, ScoreCsvResult } from '../engine/iidx/scoreCsv';
import { useLibraryStatus } from '../useBmsLibrary';

/** これより大きいファイルは読まない。公式のスコアデータは 0.5MB ほど */
const MAX_BYTES = 20_000_000;
const SHOWN = 20;

type Report = { text: string; error?: boolean; failed?: ScoreCsvResult['failed'] };

const date = (ms: number): string => new Date(ms).toLocaleDateString('ja-JP');
const bytesOf = async (file: File): Promise<Uint8Array> => {
  if (file.size > MAX_BYTES) throw new Error('ファイルが大きすぎます');
  return new Uint8Array(await file.arrayBuffer());
};

/** ファイル名には ID が入っているので、画面には「1つ目」のように出す */
async function importScores(files: readonly File[], radars: readonly IidxRadar[]): Promise<Report[]> {
  const find = radarFinder(radars);
  const reports: Report[] = [];
  for (const [i, file] of files.entries()) {
    const name = files.length > 1 ? `${i + 1}つ目のファイル: ` : '';
    try {
      if (/_dp_/i.test(file.name)) throw new Error('DP のスコアデータです。SP のものを選んでください');
      const { snapshot, songs, failed } = readScoreCsv(await bytesOf(file));
      await saveSnapshot(snapshot);
      const scores = snapshot.scores.filter((s) => s.difficulty !== 'BEGINNER');
      const own = scores.filter((s) => s.playedAt !== null).length;
      const carried = scores.filter((s) => s.playedAt === null && s.lamp !== 'NO PLAY').length;
      const matched = radars.length > 0 ? `。レーダー値と対応した譜面 ${scores.filter((s) => find(s.title, s.difficulty, s.level)).length} / ${scores.length}` : '';
      reports.push({
        text: `${name}${snapshot.work} の成績（${date(snapshot.takenAt)} 時点）を取り込みました。${songs} 曲 ${scores.length} 譜面。この作品で遊んだ譜面 ${own}、前作までから引き継いだランプ ${carried}、読めなかった行 ${failed.length}${matched}。`,
        failed,
      });
    } catch (e) {
      reports.push({ text: `${name}${e instanceof Error ? e.message : String(e)}`, error: true });
    }
  }
  return reports;
}

function Picker({ label, multiple = false, disabled, onPick }: { label: string; multiple?: boolean; disabled: boolean; onPick: (files: File[]) => void }) {
  return (
    <label className="btn btn-sm btn-primary" aria-disabled={disabled}>
      {label}
      <input
        type="file"
        accept=".csv,text/csv"
        hidden
        multiple={multiple}
        disabled={disabled}
        onChange={(e) => {
          onPick([...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />
    </label>
  );
}

/** IIDX の公式スコアデータと、レーダー値の一覧を取り込む。ファイルは端末の中だけで読む */
export function IidxImport({ analyzed }: { analyzed: number }) {
  const { revision } = useLibraryStatus();
  const [stored, setStored] = useState<{ snapshots: IidxSnapshot[]; radars: IidxRadar[] } | null>(null);
  const [reports, setReports] = useState<Report[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    Promise.all([loadSnapshots(), loadRadars()]).then(
      ([snapshots, radars]) => alive && setStored({ snapshots: snapshots.sort((a, b) => b.takenAt - a.takenAt), radars }),
      () => alive && setReports([{ text: '保存領域を開けませんでした', error: true }])
    );
    return () => {
      alive = false;
    };
  }, [revision]);

  const run = async (work: () => Promise<Report[]>) => {
    setBusy(true);
    setReports(await work().catch((e): Report[] => [{ text: e instanceof Error ? e.message : String(e), error: true }]));
    setBusy(false);
    libraryChanged();
  };
  const { snapshots, radars } = stored ?? { snapshots: [], radars: [] };

  return (
    <>
      <details className="bms-tables" open={stored !== null && (snapshots.length === 0 || radars.length === 0) ? true : undefined}>
        <summary>スコアデータの取り込み（{snapshots.length}）</summary>
        <p className="panel-sub">
          公式サイトの「スコアデータ ダウンロード」で保存した SP の CSV を選びます。過去の作品のものもまとめて選ぶと、いつ取ったランプかがより正確になります。
          ファイルは端末の外に送りません。同じファイルを何度取り込んでも増えません。
        </p>
        <div className="bms-tools">
          <Picker label="スコアデータ（CSV）を選ぶ" multiple disabled={busy} onPick={(files) => files.length > 0 && void run(() => importScores(files, radars))} />
          <Picker
            label="レーダー値の一覧（CSV）を選ぶ"
            disabled={busy}
            onPick={([file]) =>
              file && void run(async () => {
                const { rows, skipped } = readRadarCsv(await bytesOf(file));
                await saveRadars(rows);
                return [{ text: `${rows.length} 譜面のレーダー値を取り込みました${skipped > 0 ? `（値のない ${skipped} 行は飛ばしました）` : ''}。` }];
              })
            }
          />
          {(snapshots.length > 0 || radars.length > 0) && (
            <button
              className="btn btn-sm btn-danger"
              disabled={busy}
              onClick={() => {
                if (window.confirm('取り込んだ IIDX の成績とレーダー値をすべて消しますか？（元のファイルは変わりません）')) void run(async () => clearIidx().then(() => []));
              }}
            >
              取り込んだデータを消す
            </button>
          )}
        </div>
        <p className="panel-sub">
          レーダー値の一覧は、ViaNotes の SP の CSV に対応しています。値はこのアプリに入っていないので、お持ちのファイルを選んでください。なくても使えますが、得意・不得意は出ません。
        </p>
        {snapshots.map((s) => (
          <div key={s.id} className="panel-sub">{s.work}（{date(s.takenAt)} 時点）</div>
        ))}
        {radars.length > 0 && <div className="panel-sub">レーダー値 {radars.length} 譜面</div>}
      </details>
      {busy && <div className="panel-sub" role="status">読み込み中…</div>}
      {reports.map((r) => (
        <div key={r.text} className={r.error ? 'error-text' : 'hint-text'} role={r.error ? 'alert' : 'status'}>
          {r.text}
          {r.failed && r.failed.length > 0 && (
            <details open>
              <summary>読めなかった行</summary>
              <ul>
                {r.failed.slice(0, SHOWN).map((f) => <li key={f.line}>{f.line} 行目 {f.title}: {f.reason}</li>)}
                {r.failed.length > SHOWN && <li>ほか {r.failed.length - SHOWN} 行</li>}
              </ul>
            </details>
          )}
        </div>
      ))}
      {stored && snapshots.length === 0 && <p className="hint-text">スコアデータを取り込むと、あなたの地力に合わせて IIDX の譜面を選びます。</p>}
      {snapshots.length > 0 && analyzed === 0 && <p className="hint-text">レーダー値の一覧がないので、公式レベルだけで難しさを見ています。取り込むと、☆12 の中の難しさと得意・不得意も使います。</p>}
      <details className="bms-tables">
        <summary>CPI などの地力の指標との違い</summary>
        <p className="panel-sub">
          CPI などは、大勢の記録から譜面の難しさを決め、地力を1つの数で表します。ここでは総合の地力とは別に、物量・同時押し・皿・ソフラン・CN などの傾向を独立した軸として、あなたの得意・不得意を推定します。
          同じ地力でも「皿の多い譜面だけ見込みが下がる」といった差が出ます。使うのはあなたの記録だけなので、譜面1つずつの難しさは、大勢の記録を使う指標の方が正確です。
        </p>
      </details>
    </>
  );
}
