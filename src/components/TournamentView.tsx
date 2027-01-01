import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { bmsSongs, loadOwnChart, sourceOfSong } from '../bmsSongs';
import { findEntry } from '../tableSongs';
import { useBmsTables } from './BmsTablePanel';
import { TableSongFetch } from './TableSongFetch';
import { ARENA_PLACEMENTS } from '../engine/arena/protocol';
import { GAUGE_LADDER } from '../engine/gaugeShift';
import { bmsToChart } from '../engine/bms/bmsChart';
import type { BmsSong } from '../engine/bms/bmsFile';
import { loadRunBundle } from '../engine/runStore';
import type { RunRecord } from '../engine/runTypes';
import type { ChartData, ChartSource, JudgeTiming, PlacementOption, PlaySettings } from '../engine/types';
import { nextDraw } from '../engine/versus/draws';
import { DEFAULT_RATES, STAGE_LABELS, scoreText } from '../engine/versus/clearRates';
import { cleanName, loadProfile, saveProfile } from '../engine/versus/profile';
import { loadTournaments, removeTournament, saveTournament } from '../engine/versus/rivalStore';
import type { StoredTournament } from '../engine/versus/rivalStore';
import { DEFAULT_DAYS, MAX_SONGS, PERIOD_DAYS, bestRuns, createTournament, hasGenerated, mergeEntry, needsDraw, ownEntry, parseEntry, parseTournament, serializeEntry, serializeTournament, songBase, songOf, standings } from '../engine/versus/tournament';
import type { TournamentSong } from '../engine/versus/tournament';
import { BmsPicker } from './BmsPicker';
import { FilePick } from './FilePick';
import { ClearRatesEditor, ratesText } from './ClearRatesEditor';
import { MatchGauge } from './MatchGauge';
import type { MatchGaugeChoice } from './MatchGauge';
import { PLACEMENT_LABELS } from './placementOptions';
import { GAUGE_LABELS, TIMING_LABELS } from './ruleLabels';
import { saveJson } from '../platform/files';

const when = (ms: number): string => new Date(ms).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

const findOwn = async (source: ChartSource): Promise<ChartData | null> => {
  const data = await loadOwnChart(source);
  return data && bmsToChart(data, source);
};
const baseOf = (song: TournamentSong): Promise<ChartData | null> => songBase(song, findOwn);

const songName = ({ level, title }: ChartSource): string => `${level ? `[${level}] ` : ''}${title}`;

/** 並びを自分で決められない大会の挑戦中 */
export interface TournamentAttempt {
  /** 挑戦している譜面。これ以外に移ったら、挑戦は終わり */
  target: ChartData;
  /** 次の配置の Seed を引く */
  draw: () => number;
}

interface TournamentViewProps {
  /** play は挑戦する人、host は開いて集計する人の画面 */
  part: 'play' | 'host';
  settings: PlaySettings;
  runs: readonly RunRecord[];
  onPlayBms: (chart: ChartData) => void;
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

function CreateForm({ settings, run, onCreated }: { settings: PlaySettings; run: Run; onCreated: (t: StoredTournament) => Promise<void> }) {
  const [title, setTitle] = useState('');
  const [days, setDays] = useState<number>(DEFAULT_DAYS);
  const [judgeTiming, setTiming] = useState<JudgeTiming>(settings.judgeTiming);
  const [placements, setPlacements] = useState<PlacementOption[]>([...ARENA_PLACEMENTS]);
  const [freeOrder, setFreeOrder] = useState(false);
  const [rates, setRates] = useState({ on: false, values: DEFAULT_RATES });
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
  const create = () => run(async () => {
    const host = loadProfile();
    if (host.name === '') throw new Error('先に、名前を決めてください');
    const tournament = createTournament({ title, host, startsAt: Date.now(), days, rules: { judgeTiming, placements, freeOrder, ...(rates.on ? { clearRates: rates.values } : {}) }, songs });
    await onCreated({ id: tournament.id, tournament, entries: [] });
    saveJson(serializeTournament(tournament), `tournament-${tournament.id}.json`);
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
      <ClearRatesEditor on={rates.on} rates={rates.values} onChange={(on, values) => setRates({ on, values })} />
      <div>課題曲（BMS、{songs.length} / {MAX_SONGS}）</div>
      <ol className="weak-retry">
        {songs.map((s) => (
          <li key={s.chartHash}>{songName(s.source)} <button className="btn btn-sm" onClick={() => setSongs(songs.filter((x) => x !== s))}>外す</button></li>
        ))}
      </ol>
      <BmsPicker shared={[]} onPick={(s) => void addBms(s)} />
      <button className="btn btn-sm btn-primary" disabled={songs.length === 0 || title.trim() === ''} onClick={() => void create()}>大会IDを発行する</button>
    </details>
  );
}

function TournamentCard({ part, stored, now, run, onChange, onRemove, runs, settings, onPlayBms, onUpdateSettings, onAttempt, onBorrowSetup }: TournamentViewProps & {
  stored: StoredTournament;
  now: number;
  run: Run;
  onChange: (t: StoredTournament) => Promise<void>;
  onRemove: () => void;
}) {
  const { tournament: t, entries } = stored;
  const { gaugeType: fixedGauge, gaugeRates, clearRates } = t.rules;
  const weighed = Boolean(gaugeRates ?? clearRates);
  const [gauge, setGauge] = useState<MatchGaugeChoice>({ gaugeType: settings.gaugeType, gaugeShift: 'freeze' });
  const me = loadProfile();
  const best = useMemo(() => bestRuns(t, runs, me.id), [t, runs, me.id]);
  // 自分の記録は保存せず、いつも手元の履歴から出す
  const table = standings([...entries.filter((e) => e.player.id !== me.id), ownEntry({ id: me.id, name: me.name || 'あなた' }, best)], t.rules);
  const open = now >= t.startsAt && now < t.endsAt;
  const owned = useSyncExternalStore(bmsSongs.subscribe, bmsSongs.get);
  const { tables } = useBmsTables();
  const entryOf = (md5: string) => findEntry(tables, md5);

  const play = (song: TournamentSong) => run(async () => {
    const base = await baseOf(song);
    if (!base) throw new Error('この譜面が手元にありません。課題曲の横の「取得する」か、「曲と難易度表」でのフォルダの読み込みで用意してください');
    const placement = t.rules.placements.includes(settings.placement) ? settings.placement : t.rules.placements[0];
    const draw = needsDraw(t, placement) ? () => nextDraw(t.id, song.chartHash, me.id) : null;
    const seed = draw?.();
    onBorrowSetup();
    onUpdateSettings((s) => ({ ...s, placement, ...(seed === undefined ? {} : { placementSeed: seed }), ...(fixedGauge ? { gaugeType: fixedGauge, gaugeShift: 'continue' as const } : gauge), judgeTiming: t.rules.judgeTiming, playbackRate: 1, judgeEnabled: true }));
    onPlayBms(base);
    onAttempt(draw && { target: base, draw });
    return null;
  });
  const exportEntry = () => run(async () => {
    if (me.name === '') throw new Error('先に、名前を決めてください');
    saveJson(await serializeEntry(t, me, best, loadRunBundle, baseOf), `entry-${t.id}-${me.name}.json`);
    return '参加ファイルを書き出しました。開催者に渡してください。';
  });
  const receive = (file: File) => run(async () => {
    const entry = await parseEntry(await file.text(), t, baseOf);
    if (entry.player.id === me.id) return '自分の参加ファイルです。自分の記録は、読み込まなくても順位表に出ています。';
    await onChange({ ...stored, entries: mergeEntry(entries, entry, t.rules) });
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
        ゲージ {fixedGauge ? `${GAUGE_LABELS[fixedGauge]}（主催者が決める、前の版の大会。なくなっても最後まで反応する）` : '参加者が選ぶ'} ／ {clearRates && `倍率 ${ratesText(clearRates)} ／ `}{gaugeRates && `倍率（前の版の決まり。終わったときのゲージで掛ける） ${GAUGE_LADDER.map((g) => `${GAUGE_LABELS[g]} ×${(gaugeRates[g] / 100).toFixed(2)}`).join('・')} ／ `} 判定幅 {TIMING_LABELS[t.rules.judgeTiming]} ／ 等倍 ／ 配置 {t.rules.placements.map((p) => PLACEMENT_LABELS[p]).join('・')}
        {t.rules.freeOrder === undefined ? '（並びの指定を制限しない、前の版の大会）' : t.rules.freeOrder ? '（並びの指定を認める）' : '（並びは挑戦ごとに自動で決まる）'}
      </div>
      {part === 'play' && !fixedGauge && <MatchGauge value={gauge} disabled={!open} onChange={setGauge} />}
      <ol className="weak-retry">
        {t.songs.map((s, i) => (
          <li key={s.chartHash}>
            {songName(s.source)} <span className="panel-sub">{best[i] ? `自己ベスト EX ${best[i].digest.exScore}（${best[i].entry.clearLamp}）` : '未プレイ'}</span>{' '}
            {part === 'play' && <button className="btn btn-sm btn-primary" disabled={!open} onClick={() => void play(s)}>挑戦する</button>}
            {s.source.kind === 'bms' && !owned.has(s.source.md5) && entryOf(s.source.md5) && <TableSongFetch entry={entryOf(s.source.md5)!} label="持っていないので、難易度表から取得する" />}
          </li>
        ))}
      </ol>
      {table.length > 0 && (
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
      )}
      <div className="bms-tools">
        {part === 'play'
          ? <button className="btn btn-sm btn-primary" disabled={best.every((r) => r === null)} onClick={() => void exportEntry()}>参加ファイルを書き出す</button>
          : (
            <>
              <FilePick label="参加ファイルを読み込む" accept=".json,application/json" onPick={([f]) => void receive(f)} />
              <button className="btn btn-sm" onClick={() => saveJson(serializeTournament(t), `tournament-${t.id}.json`)}>大会ファイルを書き出す</button>
            </>
          )}
        <button className="btn btn-sm" onClick={onRemove}>一覧から外す</button>
      </div>
    </section>
  );
}

/** 生成した譜面を課題曲にした、前の版の大会。記録は消さず、外すかどうかは使う人に任せる */
function RetiredCard({ stored: { tournament: t }, onRemove }: { stored: StoredTournament; onRemove: () => void }) {
  return (
    <section className="weak-card">
      <div className="bms-tools">
        <strong>{t.title}</strong>
        <span className="hub-badge muted">対象外</span>
        <span>大会ID <strong>{t.id}</strong></span>
      </div>
      <div className="panel-sub">生成した譜面が課題曲に入っています。大会の課題曲は BMS だけになったので、挑戦や参加ファイルのやり取りはできません。</div>
      <div className="bms-tools">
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
        <span>{props.part === 'play' ? '大会に挑戦' : '大会をひらく・集計する'}</span>
        <span className="panel-sub">ファイルを渡し合って開きます。どこにも送信しません</span>
      </div>
      <p className="panel-sub">
        開催者が大会ファイルを配り、参加者は期間中に何度でも挑戦して、参加ファイルを返します。順位は、曲ごとのベスト EX スコア（主催者が倍率を決めた大会では、それを掛けた点数）の合計だけで決め、同点なら同じ順位です。受け取った成績は、打鍵から採点し直して確かめます。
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
        {props.part === 'play' && <FilePick look="btn-sm btn-primary" label="大会ファイルを読み込んで参加する" accept=".json,application/json" onPick={([f]) => void join(f)} />}
      </div>
      {error && <div className="error-text" role="alert">{error}</div>}
      {message && <div className="panel-sub" role="status">{message}</div>}
      {props.part === 'host' && <CreateForm settings={props.settings} run={run} onCreated={store} />}
      {stored.length === 0 && <p className="panel-sub">参加している大会はありません。</p>}
      {stored.map((s) => {
        const remove = () => void removeTournament(s.id).then(refresh);
        return hasGenerated(s.tournament)
          ? <RetiredCard key={s.id} stored={s} onRemove={remove} />
          : <TournamentCard key={s.id} {...props} stored={s} now={now} run={run} onChange={store} onRemove={remove} />;
      })}
    </div>
  );
}
