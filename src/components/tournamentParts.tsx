import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { loadOwnChart } from '../bmsSongs';
import { GAUGE_LADDER } from '../engine/gaugeShift';
import { bmsToChart } from '../engine/bms/bmsChart';
import type { RunRecord } from '../engine/runTypes';
import type { ChartData, ChartSource } from '../engine/types';
import { STAGE_LABELS, scoreText } from '../engine/versus/clearRates';
import { loadProfile } from '../engine/versus/profile';
import { loadTournaments, removeTournament, saveTournament } from '../engine/versus/rivalStore';
import type { StoredTournament } from '../engine/versus/rivalStore';
import { bestRuns, ownEntry, songBase, standings } from '../engine/versus/tournament';
import type { Tournament, TournamentSong } from '../engine/versus/tournament';
import { ratesText } from './ClearRatesEditor';
import { PLACEMENT_LABELS } from './placementOptions';
import { GAUGE_LABELS, TIMING_LABELS } from './ruleLabels';

/** 大会の、挑戦する画面（TournamentPlay）と、開いて集計する画面（TournamentView）が、どちらも使うもの */
export const when = (ms: number): string => new Date(ms).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export const findOwn = async (source: ChartSource): Promise<ChartData | null> => {
  const data = await loadOwnChart(source);
  return data && bmsToChart(data, source);
};
export const baseOf = (song: TournamentSong): Promise<ChartData | null> => songBase(song, findOwn);

export const songName = ({ level, title }: ChartSource): string => `${level ? `[${level}] ` : ''}${title}`;

export const isOpen = (t: Tournament, now: number): boolean => now >= t.startsAt && now < t.endsAt;
export const stateOf = (t: Tournament, now: number): string => (isOpen(t, now) ? '開催中' : now < t.startsAt ? '開催前' : '終了');

export type Run = (task: () => Promise<ReactNode>) => Promise<void>;

/** しまってある大会と、操作の結果の知らせ */
export function useTournaments() {
  const [stored, setStored] = useState<StoredTournament[] | null>(null);
  const [message, setMessage] = useState<ReactNode>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const refresh = useCallback(() => loadTournaments().then((all) => setStored(all.sort((a, b) => b.tournament.endsAt - a.tournament.endsAt))), []);
  useEffect(() => {
    void refresh().catch(() => setError('大会の一覧を読み込めませんでした'));
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [refresh]);
  /** 失敗の理由を画面に出す */
  const run: Run = async (task) => {
    setError(null);
    setMessage(null);
    try {
      setMessage(await task());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const store = async (t: StoredTournament) => {
    await saveTournament(t);
    setNow(Date.now());
    await refresh();
  };
  const remove = (id: string) => void removeTournament(id).then(refresh);
  const told = (
    <>
      {error && <div className="error-text" role="alert">{error}</div>}
      {message && <div className="panel-sub" role="status">{message}</div>}
    </>
  );
  return { stored: stored ?? [], loaded: stored !== null, now, run, store, remove, told };
}

export function RulesText({ t }: { t: Tournament }) {
  const { gaugeType: fixedGauge, gaugeRates, clearRates } = t.rules;
  return (
      <div className="panel-sub">
        ゲージ {fixedGauge ? `${GAUGE_LABELS[fixedGauge]}（主催者が決める、前の版の大会。なくなっても最後まで反応する）` : '参加者が選ぶ'} ／ {clearRates && `倍率 ${ratesText(clearRates)} ／ `}{gaugeRates && `倍率（前の版の決まり。終わったときのゲージで掛ける） ${GAUGE_LADDER.map((g) => `${GAUGE_LABELS[g]} ×${(gaugeRates[g] / 100).toFixed(2)}`).join('・')} ／ `} 判定幅 {TIMING_LABELS[t.rules.judgeTiming]} ／ 等倍 ／ 配置 {t.rules.placements.map((p) => PLACEMENT_LABELS[p]).join('・')}
        {t.rules.freeOrder === undefined ? '（並びの指定を制限しない、前の版の大会）' : t.rules.freeOrder ? '（並びの指定を認める）' : '（並びは挑戦ごとに自動で決まる）'}
      </div>
  );
}

/** 順位表。自分の記録は保存せず、いつも手元の履歴から出す */
export function Standings({ stored, runs }: { stored: StoredTournament; runs: readonly RunRecord[] }) {
  const { tournament: t, entries } = stored;
  const { gaugeRates, clearRates } = t.rules;
  const weighed = Boolean(gaugeRates ?? clearRates);
  const me = loadProfile();
  const best = useMemo(() => bestRuns(t, runs, me.id), [t, runs, me.id]);
  const table = standings([...entries.filter((e) => e.player.id !== me.id), ownEntry({ id: me.id, name: me.name || 'あなた' }, best)], t.rules);
  return table.length > 0 && (
      <div style={{ overflowX: 'auto' }}>
        <table className="lane-table">
          <thead>
            <tr><th>順位</th><th>名前</th>{weighed && <th>合計点</th>}<th>合計 EX</th><th>合計 BP</th>{t.songs.map((s, i) => <th key={s.chartHash}>{i + 1}曲目</th>)}<th>確認</th></tr>
          </thead>
          <tbody>
            {table.map((e) => (
              <tr key={e.player.id} className={e.player.id === me.id ? 'mine' : ''}>
                <td>{e.rank}</td>
                <td>{e.player.name}</td>
                {weighed && <td>{scoreText(e.score)}</td>}
                <td>{e.exScore}</td>
                <td>{e.bp}</td>
                {e.results.map((r, i) => <td key={t.songs[i].chartHash}>{r ? `${r.exScore}（${clearRates && r.stage ? `${STAGE_LABELS[r.stage]} ` : gaugeRates && r.gauge ? `${GAUGE_LABELS[r.gauge]} ` : ''}${PLACEMENT_LABELS[r.placement]}${r.draw ? ` ${r.draw}回目` : ''}）` : '—'}</td>)}
                <td title={e.results.flatMap((r) => r?.notes ?? []).join('、')}>{!e.verified ? '自己申告' : e.results.some((r) => r?.notes.length) ? '要確認' : '採点済み'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
  );
}
