import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { askAbility } from '../engine/ability/client';
import { difficultyLabel } from '../engine/ability/difficulty';
import { BMS_AXIS_LABELS } from '../engine/bms/bmsRadar';
import { libraryChanged } from '../engine/bms/library';
import { loadRunBundle } from '../engine/runStore';
import type { RunRecord } from '../engine/runTypes';
import type { PlaySettings, SavedChartItem } from '../engine/types';
import { challengeChart, challengeResult, parseChallenge, serializeChallenge } from '../engine/versus/challenge';
import type { Challenge } from '../engine/versus/challenge';
import { cleanName, loadProfile, saveProfile } from '../engine/versus/profile';
import { parseCard } from '../engine/versus/rivalCard';
import type { RivalReport, Tally } from '../engine/versus/rivalCard';
import { loadChallenges, removeChallenge, removeRival, saveChallenge, saveRival } from '../engine/versus/rivalStore';
import { useAbility } from '../useAbility';
import { useLibraryStatus } from '../useBmsLibrary';

const RECENT_RUNS = 20;

function download(text: string, name: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const date = (v: number | string): string => new Date(v).toLocaleDateString('ja-JP');

function FileButton({ label, onFile, primary }: { label: string; onFile: (file: File) => void; primary?: boolean }) {
  return (
    <label className={`btn btn-sm ${primary ? 'btn-primary' : ''}`}>
      {label}
      <input
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFile(file);
          e.target.value = '';
        }}
      />
    </label>
  );
}

function Score({ label, tally }: { label: string; tally: Tally }) {
  return (
    <span className="versus-score">
      <span className="panel-sub">{label}</span> <strong>{tally.win}</strong> 勝 <strong>{tally.lose}</strong> 敗 {tally.draw} 分
    </span>
  );
}

const steps = (v: number | null): string => (v === null ? '推定中' : `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}段`);

function RivalCardView({ report, onRemove }: { report: RivalReport; onRemove: () => void }) {
  return (
    <section className="weak-card">
      <div className="bms-tools">
        <strong>{report.name}</strong>
        <span className="hub-badge">{report.mutual ? '相互ライバル' : '片方向'}</span>
        <span className="panel-sub">{date(report.exportedAt)} のカード／両方が遊んだ {report.shared} 譜面／成績は自己申告</span>
        <button className="btn btn-sm" onClick={onRemove}>外す</button>
      </div>
      <div className="bms-tools">
        <Score label="ランプ" tally={report.lamps} />
        <Score label="スコア" tally={report.scores} />
      </div>
      <details>
        <summary>傾向別の勝敗</summary>
        <div style={{ overflowX: 'auto' }}>
          <table className="lane-table">
            <thead>
              <tr><th>傾向</th><th>ランプの勝敗（濃い譜面）</th><th>あなた</th><th>{report.name}</th></tr>
            </thead>
            <tbody>
              {report.traits.map((t) => (
                <tr key={t.axis}>
                  <td>{BMS_AXIS_LABELS[t.axis]}</td>
                  <td>{t.lamps.win} 勝 {t.lamps.lose} 敗 {t.lamps.draw} 分</td>
                  <td>{steps(t.mine)}</td>
                  <td>{steps(t.theirs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <details open>
        <summary>挑戦状フォルダ（{report.challenges.length}）</summary>
        {report.challenges.length === 0 && <p className="panel-sub">相手が上で、今のあなたに届きそうな譜面はありません。</p>}
        <ul className="folder-list">
          {report.challenges.map((c) => (
            <li key={c.chart.key} className="folder-row">
              <span className="bms-level">{c.chart.features.levelLabel ?? `≒${difficultyLabel(c.chart.features.difficulty)}`}</span>
              <div className="folder-main">
                <span><strong>{c.chart.title}</strong> <span className="panel-sub">{c.chart.artist}</span></span>
                <span className="folder-why">{c.why}</span>
              </div>
              <div className="folder-chance">
                <span className="panel-sub">{c.chart.best} → {c.behind === 'lamp' ? c.lamp : 'スコア'}</span>
                {c.behind === 'lamp' && <strong>{Math.round(c.chance * 100)}%</strong>}
              </div>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

const OUTCOMES = { win: '勝ち', lose: '負け', draw: '引き分け' } as const;

interface RivalViewProps {
  runs: readonly RunRecord[];
  onLoadSavedChart: (item: SavedChartItem) => void;
  onUpdateSettings: (updater: (prev: PlaySettings) => PlaySettings) => void;
}

export function RivalView({ runs, onLoadSavedChart, onUpdateSettings }: RivalViewProps) {
  const [player, setPlayer] = useState(loadProfile);
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [message, setMessage] = useState<ReactNode>(null);
  const [error, setError] = useState<string | null>(null);
  const { revision } = useLibraryStatus();
  const rivals = useAbility('rivals', { myId: player.id });

  const refresh = useCallback(() => loadChallenges().then((all) => setChallenges(all.sort((a, b) => b.receivedAt - a.receivedAt))), []);
  useEffect(() => void refresh().catch(() => {}), [refresh]);

  /** 失敗の理由を画面に出す */
  const run = async (task: () => Promise<ReactNode>) => {
    setError(null);
    setMessage(null);
    try {
      setMessage(await task());
    } catch (e) {
      setError(messageOf(e));
    }
  };
  const requireName = () => {
    if (player.name === '') throw new Error('先に、相手に見せる名前を決めてください');
  };

  const exportCard = () => run(async () => {
    requireName();
    download(await askAbility('card', player, revision), `rival-card-${player.name}.json`);
    return 'ライバルカードを書き出しました。相手に渡してください。';
  });
  const importCard = (file: File) => run(async () => {
    const card = parseCard(await file.text());
    if (card.id === player.id) throw new Error('自分のカードです');
    await saveRival(card);
    libraryChanged();
    return `${card.name} のカードを読み込みました（${card.records.length} 譜面）。`;
  });
  const sendRun = (record: RunRecord) => run(async () => {
    requireName();
    const bundle = await loadRunBundle(record);
    if (!bundle) throw new Error('打鍵の記録が残っていません');
    download(serializeChallenge(bundle, player), `challenge-${player.name}-${record.id.slice(0, 8)}.json`);
    return '挑戦状を書き出しました。相手が読み込むと、同じ譜面で挑めます。';
  });
  const receive = (file: File) => run(async () => {
    const challenge = parseChallenge(await file.text());
    await saveChallenge(challenge);
    await refresh();
    return `${challenge.from.name} からの挑戦状を受け取りました。打鍵から採点し直して、成績を確かめました。`;
  });
  const accept = (c: Challenge) => {
    // 判定幅とゲージも相手に合わせる
    onUpdateSettings((s) => ({ ...s, judgeTiming: c.record.judgeTiming?.id ?? 'normal', gaugeType: c.record.initialGaugeType, judgeEnabled: true }));
    onLoadSavedChart(challengeChart(c));
  };

  return (
    <div className="panel">
      <div className="panel-header">
        <span>ライバル</span>
        <span className="panel-sub">ファイルを渡し合って比べます。どこにも送信しません</span>
      </div>
      <div className="bms-tools">
        <label className="panel-sub">
          相手に見せる名前{' '}
          <input
            type="text"
            value={player.name}
            maxLength={24}
            onChange={(e) => setPlayer({ ...player, name: e.target.value })}
            onBlur={() => {
              const next = { ...player, name: cleanName(player.name) };
              saveProfile(next);
              setPlayer(next);
            }}
          />
        </label>
      </div>
      {error && <div className="error-text" role="alert">{error}</div>}
      {message && <div className="panel-sub" role="status">{message}</div>}

      <h3 className="folder-heading">BMS の記録で比べる</h3>
      <p className="panel-sub">
        カードには、譜面ごとのランプ・EX スコア・BP・回数・オプションと、得意・不得意、ここに登録した相手の ID が入ります。お互いのカードを読み込むと、相互ライバルになります。
      </p>
      <div className="bms-tools">
        <button className="btn btn-sm btn-primary" onClick={() => void exportCard()}>自分のカードを書き出す</button>
        <FileButton label="相手のカードを読み込む" onFile={(f) => void importCard(f)} />
      </div>
      {rivals.error && <div className="error-text" role="alert">{rivals.error}</div>}
      {rivals.data?.map((r) => (
        <RivalCardView key={r.id} report={r} onRemove={() => void removeRival(r.id).then(libraryChanged)} />
      ))}

      <h3 className="folder-heading">生成譜面で勝負する（挑戦状）</h3>
      <p className="panel-sub">
        自分が通したプレイを、打鍵ごと相手に送ります。相手はまったく同じ譜面・配置・速度・判定幅で挑めます。受け取った成績は、打鍵から採点し直して確かめます。勝敗は EX スコアで決まります。
      </p>
      <div className="bms-tools">
        <FileButton primary label="挑戦状を読み込む" onFile={(f) => void receive(f)} />
      </div>
      {challenges.map((c) => {
        const result = challengeResult(c, runs);
        const { digest, entry } = c.record;
        return (
          <section key={c.id} className="weak-card">
            <div className="bms-tools">
              <strong>{c.from.name}</strong>
              <span>Lv.{entry.level} {entry.bpm} BPM ／ EX {digest.exScore}（{entry.clearLamp}）</span>
              <span className="panel-sub">検証済み</span>
              {c.check.notes.map((n) => <span key={n} className="error-text">{n}</span>)}
            </div>
            <div className="bms-tools">
              <span>{result ? `あなた EX ${result.mine.digest.exScore} — ${OUTCOMES[result.outcome]}` : 'まだ挑んでいません'}</span>
              <button className="btn btn-sm btn-primary" onClick={() => accept(c)}>{result ? 'もう一度挑む' : 'この譜面で挑む'}</button>
              {result && <button className="btn btn-sm" onClick={() => void sendRun(result.mine as RunRecord)}>結果を送り返す</button>}
              <button className="btn btn-sm" onClick={() => void removeChallenge(c.id).then(refresh)}>外す</button>
            </div>
          </section>
        );
      })}
      <details>
        <summary>最近のプレイから挑戦状を作る（{Math.min(RECENT_RUNS, runs.length)}）</summary>
        {runs.length === 0 && <p className="panel-sub">最後まで通したプレイがありません。</p>}
        <ul className="weak-retry">
          {runs.slice(0, RECENT_RUNS).map((r) => (
            <li key={r.id}>
              {date(r.startedAt)} Lv.{r.entry.level} {r.entry.bpm} BPM EX {r.digest.exScore}（{r.entry.clearLamp}）{' '}
              <button className="btn btn-sm" onClick={() => void sendRun(r)}>挑戦状にする</button>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
