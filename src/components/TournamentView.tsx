import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { loadOwnChart, sourceOfSong } from '../bmsSongs';
import { chartOfSource } from '../engine/arena/chart';
import { ARENA_PLACEMENTS } from '../engine/arena/protocol';
import type { ArenaSource } from '../engine/arena/protocol';
import { bmsToChart } from '../engine/bms/bmsChart';
import type { BmsSong } from '../engine/bms/bmsFile';
import { GENERATOR_VERSION } from '../engine/limits';
import { downloadBlob } from '../engine/resultImage';
import { loadRunBundle } from '../engine/runStore';
import type { RunRecord } from '../engine/runTypes';
import type { ChartData, ChartSource, GaugeType, GeneratorConfig, JudgeTiming, PlacementOption, PlaySettings, SavedChartItem } from '../engine/types';
import { nextDraw } from '../engine/versus/draws';
import { cleanName, loadProfile, saveProfile } from '../engine/versus/profile';
import { loadTournaments, removeTournament, saveTournament } from '../engine/versus/rivalStore';
import type { StoredTournament } from '../engine/versus/rivalStore';
import { DEFAULT_DAYS, MAX_SONGS, PERIOD_DAYS, bestRuns, createTournament, mergeEntry, needsDraw, ownEntry, parseEntry, parseTournament, serializeEntry, serializeTournament, songBase, songOf, standings } from '../engine/versus/tournament';
import type { TournamentSong } from '../engine/versus/tournament';
import { BmsPicker } from './BmsPicker';
import { FileButton } from './FileButton';
import { PLACEMENT_LABELS } from './placementOptions';
import { GAUGE_LABELS, TIMING_LABELS } from './ruleLabels';

const save = (text: string, name: string): void => downloadBlob(new Blob([text], { type: 'application/json' }), name);
const when = (ms: number): string => new Date(ms).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

const findOwn = async (source: ChartSource): Promise<ChartData | null> => {
  const data = await loadOwnChart(source);
  return data && bmsToChart(data, source);
};
const baseOf = (song: TournamentSong): Promise<ChartData | null> => songBase(song, findOwn);

const songName = (source: ArenaSource): string =>
  source.kind === 'bms' ? `${source.level ? `[${source.level}] ` : ''}${source.title}` : `生成した譜面 Lv.${source.config.level} ${source.config.bpm} BPM（Seed ${source.config.seed}）`;

/** 並びを自分で決められない大会の挑戦中 */
export interface TournamentAttempt {
  /** 挑戦している譜面。これ以外に移ったら、挑戦は終わり */
  target: ChartData | GeneratorConfig;
  /** 次の配置の Seed を引く */
  draw: () => number;
}

interface TournamentViewProps {
  /** 今のトレーニング設定 */
  current: ArenaSource;
  settings: PlaySettings;
  runs: readonly RunRecord[];
  onPlayBms: (chart: ChartData) => void;
  onLoadSavedChart: (item: SavedChartItem) => void;
  onUpdateSettings: (updater: (prev: PlaySettings) => PlaySettings) => void;
  onAttempt: (attempt: TournamentAttempt | null) => void;
  /** 大会の設定に切り替える前に、いまの設定を取っておく */
  onBorrowSetup: () => void;
}

type Run = (task: () => Promise<ReactNode>) => Promise<void>;

function Pills<T extends string | number>({ label, options, text, isOn, onPick }: { label: string; options: readonly T[]; text: (v: T) => string; isOn: (v: T) => boolean; onPick: (v: T) => void }) {
  return (
    <div className="bms-tools" role="group" aria-label={label}>
      <span className="panel-sub">{label}</span>
      {options.map((o) => (
        <button key={o} className={`pill ${isOn(o) ? 'active' : ''}`} aria-pressed={isOn(o)} onClick={() => onPick(o)}>{text(o)}</button>
      ))}
    </div>
  );
}

function CreateForm({ current, settings, run, onCreated }: { current: ArenaSource; settings: PlaySettings; run: Run; onCreated: (t: StoredTournament) => Promise<void> }) {
  const [title, setTitle] = useState('');
  const [days, setDays] = useState<number>(DEFAULT_DAYS);
  const [gaugeType, setGauge] = useState<GaugeType>(settings.gaugeType);
  const [judgeTiming, setTiming] = useState<JudgeTiming>(settings.judgeTiming);
  const [placements, setPlacements] = useState<PlacementOption[]>([...ARENA_PLACEMENTS]);
  const [freeOrder, setFreeOrder] = useState(false);
  const [songs, setSongs] = useState<TournamentSong[]>([]);

  const add = (song: TournamentSong) => {
    if (songs.length >= MAX_SONGS) throw new Error(`課題曲は${MAX_SONGS}曲までです`);
    if (songs.some((s) => s.chartHash === song.chartHash)) throw new Error('その譜面は、もう入っています');
    setSongs([...songs, song]);
  };
  const addBms = (picked: BmsSong) => run(async () => {
    const source = await sourceOfSong(picked);
    const base = await findOwn(source);
    if (!base) throw new Error('この譜面を読めません');
    add(songOf(source, base));
    return null;
  });
  const addCurrent = () => run(async () => {
    if (current.kind === 'generated' && current.config.infinite) throw new Error('エンドレスの譜面は課題曲にできません');
    add(songOf(current, chartOfSource(current)));
    return null;
  });
  const create = () => run(async () => {
    const host = loadProfile();
    if (host.name === '') throw new Error('先に、名前を決めてください');
    const tournament = createTournament({ title, host, startsAt: Date.now(), days, rules: { gaugeType, judgeTiming, placements, freeOrder }, songs });
    await onCreated({ id: tournament.id, tournament, entries: [] });
    save(serializeTournament(tournament), `tournament-${tournament.id}.json`);
    setTitle('');
    setSongs([]);
    return `大会ID ${tournament.id} を発行し、大会ファイルを書き出しました。参加する人に渡してください。`;
  });

  return (
    <details>
      <summary>大会を開く</summary>
      <div className="bms-tools">
        <label className="panel-sub">大会の名前 <input type="text" value={title} maxLength={24} onChange={(e) => setTitle(e.target.value)} /></label>
      </div>
      <Pills label="開催期間" options={PERIOD_DAYS} text={(d) => `${d}日`} isOn={(d) => d === days} onPick={setDays} />
      <Pills label="ゲージ" options={['normal', 'hard', 'ex-hard'] as const} text={(g) => GAUGE_LABELS[g]} isOn={(g) => g === gaugeType} onPick={setGauge} />
      <Pills label="判定幅" options={['easy', 'normal', 'hard'] as const} text={(j) => TIMING_LABELS[j]} isOn={(j) => j === judgeTiming} onPick={setTiming} />
      <Pills
        label="使ってよい配置"
        options={ARENA_PLACEMENTS}
        text={(p) => PLACEMENT_LABELS[p]}
        isOn={(p) => placements.includes(p)}
        onPick={(p) => setPlacements(placements.includes(p) ? placements.filter((x) => x !== p) : [...placements, p])}
      />
      <Pills label="並びの指定（Random Trainer）" options={[0, 1]} text={(v) => (v ? '認める' : '認めない')} isOn={(v) => (v === 1) === freeOrder} onPick={(v) => setFreeOrder(v === 1)} />
      <div className="panel-sub">認めない大会では、RANDOM などの配置は挑戦のたびに自動で決まり、同じ配置をもう一度遊んだ記録は数えません。</div>
      <div>課題曲（{songs.length} / {MAX_SONGS}）</div>
      <ol className="weak-retry">
        {songs.map((s) => (
          <li key={s.chartHash}>{songName(s.source)} <button className="btn btn-sm" onClick={() => setSongs(songs.filter((x) => x !== s))}>外す</button></li>
        ))}
      </ol>
      <div className="bms-tools">
        <button className="btn btn-sm" onClick={() => void addCurrent()}>今のトレーニング設定の譜面を足す</button>
      </div>
      <BmsPicker shared={[]} onPick={(s) => void addBms(s)} />
      <button className="btn btn-sm btn-primary" disabled={songs.length === 0 || title.trim() === ''} onClick={() => void create()}>大会IDを発行する</button>
    </details>
  );
}

function TournamentCard({ stored, now, run, onChange, onRemove, runs, settings, onPlayBms, onLoadSavedChart, onUpdateSettings, onAttempt, onBorrowSetup }: Omit<TournamentViewProps, 'current'> & {
  stored: StoredTournament;
  now: number;
  run: Run;
  onChange: (t: StoredTournament) => Promise<void>;
  onRemove: () => void;
}) {
  const { tournament: t, entries } = stored;
  const me = loadProfile();
  const best = useMemo(() => bestRuns(t, runs, me.id), [t, runs, me.id]);
  // 自分の記録は保存せず、いつも手元の履歴から出す
  const table = standings([...entries.filter((e) => e.player.id !== me.id), ownEntry({ id: me.id, name: me.name || 'あなた' }, best)]);
  const open = now >= t.startsAt && now < t.endsAt;
  const stale = t.generator !== GENERATOR_VERSION && t.songs.some((s) => s.source.kind === 'generated');

  const play = (song: TournamentSong) => run(async () => {
    const base = await baseOf(song);
    if (!base) throw new Error(song.source.kind === 'bms' ? 'この譜面が手元にありません。「BMS 選曲」でフォルダを読み込んでください' : 'アプリの版が違うため、同じ譜面を作れません');
    const placement = t.rules.placements.includes(settings.placement) ? settings.placement : t.rules.placements[0];
    const draw = needsDraw(t, placement) ? () => nextDraw(t.id, song.chartHash, me.id) : null;
    const seed = draw?.();
    onBorrowSetup();
    onUpdateSettings((s) => ({ ...s, placement, ...(seed === undefined ? {} : { placementSeed: seed }), gaugeType: t.rules.gaugeType, judgeTiming: t.rules.judgeTiming, playbackRate: 1, judgeEnabled: true }));
    if (song.source.kind === 'bms') onPlayBms(base);
    else onLoadSavedChart({ id: t.id, title: t.title, comment: '', createdAt: new Date(t.startsAt).toISOString(), config: song.source.config, placement, ...(seed === undefined ? {} : { placementSeed: seed }), playbackRate: 1 });
    onAttempt(draw && { target: song.source.kind === 'bms' ? base : song.source.config, draw });
    return null;
  });
  const exportEntry = () => run(async () => {
    if (me.name === '') throw new Error('先に、名前を決めてください');
    save(await serializeEntry(t, me, best, loadRunBundle, baseOf), `entry-${t.id}-${me.name}.json`);
    return '参加ファイルを書き出しました。開催者に渡してください。';
  });
  const receive = (file: File) => run(async () => {
    const entry = await parseEntry(await file.text(), t, baseOf);
    if (entry.player.id === me.id) return '自分の参加ファイルです。自分の記録は、読み込まなくても順位表に出ています。';
    await onChange({ ...stored, entries: mergeEntry(entries, entry) });
    return entry.results.some((r) => r && !r.verified)
      ? `${entry.player.name} の記録を受け取りました。手元にない譜面は、点数を確かめていません。BMS フォルダを読み込んでから、もう一度読み込むと確かめられます。`
      : `${entry.player.name} の記録を受け取り、打鍵から採点し直して確かめました。`;
  });

  return (
    <section className="weak-card">
      <div className="bms-tools">
        <strong>{t.title}</strong>
        <span className={`hub-badge ${open ? '' : 'muted'}`}>{open ? '開催中' : now < t.startsAt ? '開催前' : '終了'}</span>
        <span>大会ID <strong>{t.id}</strong></span>
        <span className="panel-sub">主催 {t.host.name} ／ {when(t.startsAt)} 〜 {when(t.endsAt)}</span>
      </div>
      <div className="panel-sub">
        ゲージ {GAUGE_LABELS[t.rules.gaugeType]} ／ 判定幅 {TIMING_LABELS[t.rules.judgeTiming]} ／ 等倍 ／ 配置 {t.rules.placements.map((p) => PLACEMENT_LABELS[p]).join('・')}
        {t.rules.freeOrder === undefined ? '（並びの指定を制限しない、前の版の大会）' : t.rules.freeOrder ? '（並びの指定を認める）' : '（並びは挑戦ごとに自動で決まる）'}
      </div>
      {stale && <div className="error-text">この大会は、違う版のアプリで開かれました。生成した課題曲では、同じ譜面を作れないことがあります。</div>}
      <ol className="weak-retry">
        {t.songs.map((s, i) => (
          <li key={s.chartHash}>
            {songName(s.source)} <span className="panel-sub">{best[i] ? `自己ベスト EX ${best[i].digest.exScore}（${best[i].entry.clearLamp}）` : '未プレイ'}</span>{' '}
            <button className="btn btn-sm btn-primary" disabled={!open} onClick={() => void play(s)}>挑戦する</button>
          </li>
        ))}
      </ol>
      {table.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table className="lane-table">
            <thead>
              <tr><th>順位</th><th>名前</th><th>合計 EX</th><th>合計 BP</th>{t.songs.map((s, i) => <th key={s.chartHash}>{i + 1}曲目</th>)}<th>確認</th></tr>
            </thead>
            <tbody>
              {table.map((e) => (
                <tr key={e.player.id} className={e.player.id === me.id ? 'mine' : ''}>
                  <td>{e.rank}</td>
                  <td>{e.player.name}</td>
                  <td>{e.exScore}</td>
                  <td>{e.bp}</td>
                  {e.results.map((r, i) => <td key={t.songs[i].chartHash}>{r ? `${r.exScore}（${PLACEMENT_LABELS[r.placement]}${r.draw ? ` ${r.draw}回目` : ''}）` : '—'}</td>)}
                  <td title={e.results.flatMap((r) => r?.notes ?? []).join('、')}>{!e.verified ? '自己申告' : e.results.some((r) => r?.notes.length) ? '要確認' : '採点済み'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="bms-tools">
        <button className="btn btn-sm btn-primary" disabled={best.every((r) => r === null)} onClick={() => void exportEntry()}>参加ファイルを書き出す</button>
        <FileButton label="参加ファイルを読み込む" onFile={(f) => void receive(f)} />
        <button className="btn btn-sm" onClick={() => save(serializeTournament(t), `tournament-${t.id}.json`)}>大会ファイルを書き出す</button>
        <button className="btn btn-sm" onClick={onRemove}>一覧から外す</button>
      </div>
    </section>
  );
}

export function TournamentView(props: TournamentViewProps) {
  const [name, setName] = useState(() => loadProfile().name);
  const [stored, setStored] = useState<StoredTournament[]>([]);
  const [message, setMessage] = useState<ReactNode>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const refresh = useCallback(() => loadTournaments().then((all) => setStored(all.sort((a, b) => b.tournament.endsAt - a.tournament.endsAt))), []);
  useEffect(() => {
    void refresh().catch(() => setError('大会の一覧を読み込めませんでした'));
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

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
  const join = (file: File) => run(async () => {
    const tournament = parseTournament(await file.text());
    if (stored.some((s) => s.id === tournament.id)) return 'この大会には、もう参加しています。';
    await store({ id: tournament.id, tournament, entries: [] });
    return `「${tournament.title}」に参加しました。期間中は何度でも挑戦でき、曲ごとのベストが使われます。`;
  });

  return (
    <div className="panel">
      <div className="panel-header">
        <span>カジュアル大会</span>
        <span className="panel-sub">ファイルを渡し合って開きます。どこにも送信しません</span>
      </div>
      <p className="panel-sub">
        開催者が大会ファイルを配り、参加者は期間中に何度でも挑戦して、参加ファイルを返します。順位は、曲ごとのベスト EX スコアの合計です。受け取った成績は、打鍵から採点し直して確かめます。
      </p>
      <div className="bms-tools">
        <label className="panel-sub">
          順位表に出す名前{' '}
          <input
            type="text"
            value={name}
            maxLength={24}
            onChange={(e) => {
              setName(e.target.value);
              saveProfile({ ...loadProfile(), name: cleanName(e.target.value) });
            }}
          />
        </label>
        <FileButton primary label="大会ファイルを読み込んで参加する" onFile={(f) => void join(f)} />
      </div>
      {error && <div className="error-text" role="alert">{error}</div>}
      {message && <div className="panel-sub" role="status">{message}</div>}
      <CreateForm current={props.current} settings={props.settings} run={run} onCreated={store} />
      {stored.length === 0 && <p className="panel-sub">参加している大会はありません。</p>}
      {stored.map((s) => (
        <TournamentCard key={s.id} {...props} stored={s} now={now} run={run} onChange={store} onRemove={() => void removeTournament(s.id).then(refresh)} />
      ))}
    </div>
  );
}
