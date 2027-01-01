import { useMemo, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { bmsSongs } from '../bmsSongs';
import { fetchEntry, findEntry, keyOf, tableFetches } from '../tableSongs';
import { MATCH_SHIFTS, SELECT_GAUGES } from '../engine/gaugeShift';
import { loadRunBundle } from '../engine/runStore';
import type { RunRecord } from '../engine/runTypes';
import type { ChartData, MatchShift, PlaySettings, SelectGauge } from '../engine/types';
import { nextDraw } from '../engine/versus/draws';
import { cleanName, loadProfile, saveProfile } from '../engine/versus/profile';
import type { StoredTournament } from '../engine/versus/rivalStore';
import { bestRuns, hasGenerated, needsDraw, parseTournament, serializeEntry } from '../engine/versus/tournament';
import type { TournamentSong } from '../engine/versus/tournament';
import { saveJson } from '../platform/files';
import { useBmsTables } from './BmsTablePanel';
import { FilePick } from './FilePick';
import { TableSongFetch } from './TableSongFetch';
import { GameFrame } from './game/GameFrame';
import { ROW_GUIDE, RowMenu } from './game/RowMenu';
import type { MenuRow } from './game/RowMenu';
import { GAUGE_LABELS, MATCH_SHIFT_LABELS } from './ruleLabels';
import { RulesText, Standings, baseOf, isOpen, songName, stateOf, useTournaments, when } from './tournamentParts';
import type { Run } from './tournamentParts';

/** 並びを自分で決められない大会の挑戦中 */
export interface TournamentAttempt {
  /** 挑戦している譜面。これ以外に移ったら、挑戦は終わり */
  target: ChartData;
  /** 次の配置の Seed を引く */
  draw: () => number;
}

interface TournamentPlayProps {
  settings: PlaySettings;
  runs: readonly RunRecord[];
  onPlayBms: (chart: ChartData) => void;
  onUpdateSettings: (updater: (prev: PlaySettings) => PlaySettings) => void;
  onAttempt: (attempt: TournamentAttempt | null) => void;
  /** 大会の設定に切り替える前に、いまの設定を取っておく */
  onBorrowSetup: () => void;
  onBack: () => void;
}

/** 挑戦から戻ったときに、同じ大会を開いておく */
let lastOpen: string | null = null;
const step = <T,>(list: readonly T[], now: T, by: 1 | -1): T => list[(list.indexOf(now) + by + list.length) % list.length];

function Detail({ stored, now, run, told, onRemove, onBack, runs, settings, onPlayBms, onUpdateSettings, onAttempt, onBorrowSetup }: TournamentPlayProps & {
  stored: StoredTournament;
  now: number;
  run: Run;
  told: ReactNode;
  onRemove: () => void;
}) {
  const { tournament: t } = stored;
  const { gaugeType: fixedGauge } = t.rules;
  const [gauge, setGauge] = useState<{ gaugeType: SelectGauge; gaugeShift: MatchShift }>({ gaugeType: settings.gaugeType, gaugeShift: 'freeze' });
  const me = loadProfile();
  const best = useMemo(() => bestRuns(t, runs, me.id), [t, runs, me.id]);
  const open = isOpen(t, now);
  const retired = hasGenerated(t);
  const owned = useSyncExternalStore(bmsSongs.subscribe, bmsSongs.get);
  const fetches = useSyncExternalStore(tableFetches.subscribe, tableFetches.get);
  const { tables } = useBmsTables();

  const play = (song: TournamentSong) => run(async () => {
    const base = await baseOf(song);
    if (!base) throw new Error('この譜面が手元になく、難易度表にも見つかりません。「曲と難易度表」で用意してください');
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
    if (me.name === '') throw new Error('先に、順位表に出す名前を決めてください（右の欄）');
    saveJson(await serializeEntry(t, me, best, loadRunBundle, baseOf), `entry-${t.id}-${me.name}.json`);
    return '参加ファイルを書き出しました。開催者に渡してください。';
  });

  const missing = t.songs.flatMap((s) => {
    const entry = s.source.kind === 'bms' && !owned.has(s.source.md5) ? findEntry(tables, s.source.md5) : undefined;
    return entry ? [{ hash: s.chartHash, entry }] : [];
  });
  const rows: MenuRow[] = [
    ...(retired ? [] : t.songs.map((s, i): MenuRow => {
      const lost = missing.find((m) => m.hash === s.chartHash);
      return {
        key: `song-${i}`, name: songName(s.source), disabled: !open, main: true,
        value: lost ? (fetches.has(keyOf(lost.entry)) ? '取得中' : '未取得') : best[i] ? `EX ${best[i].digest.exScore}` : '未プレイ',
        note: lost ? '持っていない課題曲です。決めると、難易度表のリンクから取得します。取得が終わったら、もう一度決めてください。' : best[i] ? `自己ベスト EX ${best[i].digest.exScore}（${best[i].entry.clearLamp}）。期間中は何度でも挑戦でき、いちばんよい成績が使われます。` : '決めると、始める前の画面へ進みます。期間中は何度でも挑戦でき、いちばんよい成績が使われます。',
        run: () => void (lost ? fetchEntry(lost.entry).catch(() => undefined) : play(s)),
      };
    })),
    ...(retired || fixedGauge ? [] : [
      { key: 'gauge', name: '自分のゲージ', value: GAUGE_LABELS[gauge.gaugeType], disabled: !open, change: (by: 1 | -1) => setGauge((g) => ({ ...g, gaugeType: step(SELECT_GAUGES, g.gaugeType, by) })), note: '曲ごとに変えられます。' },
      {
        key: 'shift', name: 'ゲージがなくなったら', value: MATCH_SHIFT_LABELS[gauge.gaugeShift], disabled: !open, change: (by: 1 | -1) => setGauge((g) => ({ ...g, gaugeShift: step(MATCH_SHIFTS, g.gaugeShift, by) })),
        note: gauge.gaugeShift === 'under' ? 'EX-HARD → HARD → NORMAL → EASY → ASSIST EASY のうち、選んだゲージから下で、クリアできるいちばん上のものになります。' : gauge.gaugeType === 'normal' ? 'NORMAL はなくならないので、最後まで反応します。' : undefined,
      },
    ] satisfies MenuRow[]),
    ...(retired ? [] : [{ key: 'export', name: '参加ファイルを書き出す', disabled: best.every((r) => r === null), run: () => void exportEntry(), note: '遊んだ成績と打鍵の記録を、開催者に渡すファイルにします。どこにも送信しません。' }]),
    { key: 'back', name: '大会の一覧へ', run: onBack },
  ];
  return (
    <>
      <RowMenu name={`tournament-${t.id}`} rows={rows} onBack={onBack} />
      <div className="arena-info">
        <h2>{t.title}</h2>
        <div className="panel-sub">{retired ? '対象外' : stateOf(t, now)} ／ 大会ID {t.id} ／ 主催 {t.host.name} ／ {when(t.startsAt)} 〜 {when(t.endsAt)}</div>
        {retired ? <p>生成した譜面が課題曲に入っています。大会の課題曲は BMS だけになったので、挑戦や参加ファイルのやり取りはできません。</p> : <RulesText t={t} />}
        {told}
        {missing.filter((m) => fetches.has(keyOf(m.entry))).map((m) => <TableSongFetch key={m.hash} entry={m.entry} />)}
        {!retired && <Standings stored={stored} runs={runs} />}
        <div><button className="btn btn-sm" onClick={onRemove}>一覧から外す</button></div>
      </div>
    </>
  );
}

/** 大会に挑戦する画面。大会を選び、課題曲を選ぶと、そのまま始まる（SCR-010） */
export function TournamentPlay(props: TournamentPlayProps) {
  const [name, setName] = useState(() => loadProfile().name);
  const { stored, loaded, now, run, store, remove, told } = useTournaments();
  const [openId, setOpenId] = useState(lastOpen);
  const pick = (id: string | null) => {
    lastOpen = id;
    setOpenId(id);
  };
  const join = (file: File) => run(async () => {
    const tournament = parseTournament(await file.text());
    if (stored.some((s) => s.id === tournament.id)) return 'この大会には、もう参加しています。';
    await store({ id: tournament.id, tournament, entries: [] });
    return `「${tournament.title}」に参加しました。期間中は何度でも挑戦でき、曲ごとのベストが使われます。`;
  });
  const opened = stored.find((s) => s.id === openId);
  const rows: MenuRow[] = [
    ...stored.map(({ id, tournament: t }): MenuRow => ({ key: id, name: t.title, value: hasGenerated(t) ? '対象外' : stateOf(t, now), run: () => pick(id), note: `課題曲 ${t.songs.length}曲 ／ 主催 ${t.host.name} ／ ${when(t.startsAt)} 〜 ${when(t.endsAt)}` })),
    { key: 'leave', name: '戻る', run: props.onBack, note: stored.length === 0 && loaded ? '参加している大会はありません。' : undefined },
  ];
  return (
    <GameFrame title="TOURNAMENT" info={opened ? opened.tournament.title : '参加する大会を選びます'} guide={ROW_GUIDE} onBack={opened ? () => pick(null) : props.onBack} className="arena">
      {opened
        ? <Detail key={opened.id} {...props} stored={opened} now={now} run={run} told={told} onBack={() => pick(null)} onRemove={() => (pick(null), remove(opened.id))} />
        : (
          <>
            {loaded && <RowMenu name="tournament-list" rows={rows} onBack={props.onBack} />}
            <div className="arena-info">
              <p>開催者から受け取った大会ファイルで参加し、期間中に何度でも挑戦して、参加ファイルを返します。どこにも送信しません。</p>
              <label>順位表に出す名前
                <input type="text" value={name} maxLength={24} onChange={(e) => {
                  setName(e.target.value);
                  saveProfile({ ...loadProfile(), name: cleanName(e.target.value) });
                }} />
              </label>
              <div><FilePick look="btn-sm btn-primary" label="大会ファイルを読み込んで参加する" accept=".json,application/json" onPick={([f]) => void join(f)} /></div>
              {told}
            </div>
          </>
        )}
    </GameFrame>
  );
}
