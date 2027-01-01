import { useState } from 'react';
import { sourceOfSong } from '../bmsSongs';
import { ARENA_PLACEMENTS } from '../engine/arena/protocol';
import type { BmsSong } from '../engine/bms/bmsFile';
import type { RunRecord } from '../engine/runTypes';
import type { JudgeTiming, PlacementOption, PlaySettings } from '../engine/types';
import { DEFAULT_RATES } from '../engine/versus/clearRates';
import { cleanName, loadProfile, saveProfile } from '../engine/versus/profile';
import type { StoredTournament } from '../engine/versus/rivalStore';
import { DEFAULT_DAYS, MAX_SONGS, PERIOD_DAYS, createTournament, hasGenerated, mergeEntry, parseEntry, parseTournament, serializeTournament, songOf } from '../engine/versus/tournament';
import type { TournamentSong } from '../engine/versus/tournament';
import { saveJson } from '../platform/files';
import { BmsPicker } from './BmsPicker';
import { ClearRatesEditor } from './ClearRatesEditor';
import { FilePick } from './FilePick';
import { PLACEMENT_LABELS } from './placementOptions';
import { TIMING_LABELS } from './ruleLabels';
import { RulesText, Standings, baseOf, findOwn, isOpen, songName, stateOf, useTournaments, when } from './tournamentParts';
import type { Run } from './tournamentParts';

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

function TournamentCard({ stored, now, run, onChange, onRemove, runs }: {
  stored: StoredTournament;
  now: number;
  run: Run;
  runs: readonly RunRecord[];
  onChange: (t: StoredTournament) => Promise<void>;
  onRemove: () => void;
}) {
  const { tournament: t, entries } = stored;
  const retired = hasGenerated(t);
  const receive = (file: File) => run(async () => {
    const entry = await parseEntry(await file.text(), t, baseOf);
    if (entry.player.id === loadProfile().id) return '自分の参加ファイルです。自分の記録は、読み込まなくても順位表に出ています。';
    await onChange({ ...stored, entries: mergeEntry(entries, entry, t.rules) });
    return entry.results.some((r) => r && !r.verified)
      ? `${entry.player.name} の記録を受け取りました。手元にない譜面は、点数を確かめていません。BMS フォルダを読み込んでから、もう一度読み込むと確かめられます。`
      : `${entry.player.name} の記録を受け取り、打鍵から採点し直して確かめました。`;
  });

  return (
    <section className="weak-card">
      <div className="bms-tools">
        <strong>{t.title}</strong>
        <span className={`hub-badge ${!retired && isOpen(t, now) ? '' : 'muted'}`}>{retired ? '対象外' : stateOf(t, now)}</span>
        <span>大会ID <strong>{t.id}</strong></span>
        <span className="panel-sub">主催 {t.host.name} ／ {when(t.startsAt)} 〜 {when(t.endsAt)}</span>
      </div>
      {/* 生成した譜面を課題曲にした、前の版の大会。記録は消さず、外すかどうかは使う人に任せる */}
      {retired ? <div className="panel-sub">生成した譜面が課題曲に入っています。大会の課題曲は BMS だけになったので、挑戦や参加ファイルのやり取りはできません。</div> : (
        <>
          <RulesText t={t} />
          <ol className="weak-retry">{t.songs.map((s) => <li key={s.chartHash}>{songName(s.source)}</li>)}</ol>
          <Standings stored={stored} runs={runs} />
        </>
      )}
      <div className="bms-tools">
        {!retired && <FilePick label="参加ファイルを読み込む" accept=".json,application/json" onPick={([f]) => void receive(f)} />}
        {!retired && <button className="btn btn-sm" onClick={() => saveJson(serializeTournament(t), `tournament-${t.id}.json`)}>大会ファイルを書き出す</button>}
        <button className="btn btn-sm" onClick={onRemove}>一覧から外す</button>
      </div>
    </section>
  );
}

/** 大会を開いて、集計する画面。挑戦は TournamentPlay */
export function TournamentView({ settings, runs }: { settings: PlaySettings; runs: readonly RunRecord[] }) {
  const [name, setName] = useState(() => loadProfile().name);
  const { stored, now, run, store, remove, told } = useTournaments();
  const add = (file: File) => run(async () => {
    const tournament = parseTournament(await file.text());
    if (stored.some((s) => s.id === tournament.id)) return 'この大会は、もう一覧にあります。';
    await store({ id: tournament.id, tournament, entries: [] });
    return `「${tournament.title}」を一覧に入れました。`;
  });
  return (
    <div className="panel">
      <div className="panel-header">
        <span>大会をひらく・集計する</span>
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
        <FilePick label="大会ファイルを読み込む" accept=".json,application/json" onPick={([f]) => void add(f)} />
      </div>
      {told}
      <CreateForm settings={settings} run={run} onCreated={store} />
      {stored.length === 0 && <p className="panel-sub">大会はまだありません。</p>}
      {stored.map((s) => <TournamentCard key={s.id} stored={s} now={now} run={run} runs={runs} onChange={store} onRemove={() => remove(s.id)} />)}
    </div>
  );
}
