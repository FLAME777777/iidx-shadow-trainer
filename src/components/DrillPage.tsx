import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { bmsSongs, loadOwnChart } from '../bmsSongs';
import { bmsToChart } from '../engine/bms/bmsChart';
import type { BmsChartData } from '../engine/bms/bmsChart';
import { randomSeed } from '../engine/prng';
import { LOAD_LABELS, analyzeSong } from '../engine/song/analyzeSong';
import type { Load } from '../engine/song/analyzeSong';
import { LOCAL_FILE, makeBlueprint } from '../engine/song/blueprint';
import { noteOfChart } from '../engine/song/catalog';
import type { CatalogChart } from '../engine/song/catalog';
import { LOAD_OF_AXIS, SCALING_NOTES, STRENGTHS, STRENGTH_LABELS, hasLoad } from '../engine/song/scale';
import type { Strength } from '../engine/song/scale';
import { blueprintOfNote, seedsOfNote } from '../engine/song/songNotes';
import { practiceChart, practiceFor } from '../engine/song/songPractice';
import type { SongPractice as Practice } from '../engine/song/songPractice';
import type { ChartData, ChartSource } from '../engine/types';
import { takeMenuInput } from '../menuInput';
import type { MenuMove } from '../menuInput';
import { useAbility } from '../useAbility';
import { PracticeReport, SongFindings } from './SongPractice';

type Choice = Strength | 'focus' | 'whole';
/** 練習から戻ったときに、同じ難しさと前回の譜面の成績表を出すために覚えておく。ページを閉じると消える */
let last: { chart: string; choice: Choice; focus: boolean; practice: Practice | null } | null = null;

interface DrillPageProps {
  chart: CatalogChart;
  source: ChartSource;
  onPlay: (chart: ChartData) => void;
  onBack: () => void;
  /** 曲メモなど、下に添える説明 */
  children?: ReactNode;
}

/** 曲を決めたあとの、難しさを選ぶ画面。決めると、その場で譜面を作ってプレイ画面へ進む */
export function DrillPage({ chart, source, onPlay, onBack, children }: DrillPageProps) {
  const owned = useSyncExternalStore(bmsSongs.subscribe, bmsSongs.get).has(chart.md5);
  const [data, setData] = useState<BmsChartData | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!owned) return;
    let alive = true;
    loadOwnChart({ md5: chart.md5 }).then((d) => alive && setData(d), (e: Error) => alive && setProblem(`この譜面は読めません: ${e.message}`));
    return () => {
      alive = false;
    };
  }, [chart.md5, owned]);
  const note = noteOfChart(chart.ids.chart);
  const found = useMemo(() => {
    if (!data) return null;
    const analysis = analyzeSong(data);
    return { analysis, blueprint: makeBlueprint(data, { songId: source.md5, chartId: source.md5, title: source.title, artist: source.artist, level: source.level }, LOCAL_FILE, analysis) };
  }, [data, source]);
  const blueprint = useMemo(() => {
    if (found) return found.analysis.sections.length > 0 ? found.blueprint : null;
    return note && !owned ? blueprintOfNote(note) : null;
  }, [found, note, owned]);
  const verified = !owned && note ? seedsOfNote(note) : null;

  const { data: points } = useAbility('weakPoints', null);
  // 重点練習は中身が変わるので、確かめた Seed しか使えない曲では選べない
  const weak: Load[] = !blueprint || verified ? [] : [...new Set((points ?? []).map((p) => LOAD_OF_AXIS[p.axis]))].filter((l) => blueprint.hard.some((h) => hasLoad(h, l)));
  const choices: Choice[] = [...(blueprint ? STRENGTHS : []), ...(weak.length > 0 ? (['focus'] as const) : []), ...(data ? (['whole'] as const) : [])];
  const before = last?.chart === chart.ids.chart ? last : null;
  const [choice, setChoice] = useState<Choice>(before?.choice ?? chart.fit?.strength ?? 'same');
  const [focus, setFocus] = useState(before?.focus ?? false);
  const at = Math.max(0, choices.indexOf(choice));

  const decide = (picked: Choice) => {
    setProblem(null);
    if (picked === 'focus') return setFocus((v) => !v);
    if (picked === 'whole') {
      last = { chart: chart.ids.chart, choice: picked, focus, practice: before?.practice ?? null };
      if (data) onPlay(bmsToChart(data, source));
      return;
    }
    if (!blueprint) return;
    const seeds = verified?.[picked] ?? null;
    if (seeds?.length === 0) return setProblem('ドリルの作り方が変わったので、元の譜面と照らし合わせ直すまで使えません。');
    const fresh = seeds?.filter((s) => s !== before?.practice?.seed) ?? [];
    const practice = practiceFor(blueprint, picked, seeds ? (fresh[randomSeed() % fresh.length] ?? seeds[0]) : randomSeed(), found && data ? { data, analysis: found.analysis } : null, focus ? weak : []);
    if (practice.reports.some((r) => r.check && !r.check.passed)) return setProblem('元の譜面に近いものしかできなかったので、使えません。もう一度選ぶと変わることがあります。');
    if (practice.issues.length > 0) return setProblem(`譜面として成り立ちませんでした: ${practice.issues[0]}`);
    last = { chart: chart.ids.chart, choice: picked, focus, practice };
    onPlay(practiceChart(blueprint, practice, STRENGTH_LABELS[picked]));
  };
  const atRef = useRef(at);
  const move = (m: MenuMove) => {
    if (m === 'back') return onBack();
    if (choices.length === 0) return;
    if (m === 'open') return decide(choices[atRef.current]);
    atRef.current = Math.min(choices.length - 1, Math.max(0, atRef.current + (m === 'down' ? 1 : -1)));
    setChoice(choices[atRef.current]);
  };
  const moveRef = useRef(move);
  useEffect(() => {
    moveRef.current = move;
    atRef.current = at;
  });
  useEffect(() => takeMenuInput((m) => moveRef.current(m)), []);

  const mains = blueprint ? [...new Set(blueprint.hard.map((h) => h.main ?? blueprint.overall.mainLoad))] : [];
  const label = (c: Choice) => (c === 'focus' ? `重点練習：${focus ? '入' : '切'}` : c === 'whole' ? 'この譜面をそのまま' : STRENGTH_LABELS[c]);
  const about = (c: Choice): string => {
    if (c === 'focus') return `この曲にある苦手（${weak.slice(0, 2).map((l) => LOAD_LABELS[l]).join('・')}）を濃くし、その分だけ速さを抑える`;
    if (c === 'whole') return '難所だけにせず、手元の譜面を最初から最後まで遊ぶ';
    if (c === 'same') return '元の難所と同じくらいの負荷';
    return mains.map((m) => `${mains.length > 1 ? `${LOAD_LABELS[m]}: ` : ''}${SCALING_NOTES[m][c]}`).join(' ／ ');
  };
  return (
    <div className="drill-page">
      <div className="inline-row">
        <button className="btn btn-sm" onClick={onBack}>← 曲を選び直す（黒鍵）</button>
        <strong className="drill-title">{chart.title}</strong>
        <span className="bms-level">{chart.level}</span>
        <span className="panel-sub">{chart.artist}</span>
      </div>
      <div className="drill-choices" role="listbox" aria-label="難しさ" aria-activedescendant={choices.length > 0 ? `drill-${choices[at]}` : undefined} tabIndex={0}>
        {choices.map((c, i) => (
          <div key={c} id={`drill-${c}`} role="option" aria-selected={i === at} className={`drill-choice ${c} ${i === at ? 'current' : ''}`} onClick={() => { setChoice(c); decide(c); }}>
            <strong>{label(c)}</strong>
            <span className="panel-sub">{about(c)}{chart.fit?.strength === c && '（最初に勧める難しさ）'}</span>
          </div>
        ))}
        {owned && !data && !problem && <p className="panel-sub" role="status">譜面を読んでいます…</p>}
      </div>
      {problem && <div className="error-text" role="alert">{problem}</div>}
      <p className="panel-sub">皿か ↑↓ で選ぶ、白鍵か Enter で決定、黒鍵か Esc で戻る。決めるたびに、傾向と統計の値だけから新しい30〜60秒の譜面を合成します。元の譜面の再現ではありません。</p>
      {mains.length > 0 && <p className="panel-sub">どの難しさでも守るもの: {mains.map((m) => SCALING_NOTES[m].keep).join(' ／ ')}</p>}
      {before?.practice && <><h4 className="analysis-sub">前回作った譜面（{STRENGTH_LABELS[before.practice.strength]}）</h4><PracticeReport practice={before.practice} verified={verified !== null} /></>}
      {found && data && <SongFindings data={data} analysis={found.analysis} mainLoad={found.blueprint.overall.mainLoad} />}
      {children}
    </div>
  );
}
