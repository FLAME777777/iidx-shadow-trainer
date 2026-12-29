import { useMemo, useState } from 'react';
import type { BmsChartData } from '../engine/bms/bmsChart';
import { LOADS, LOAD_CONFIDENCE, LOAD_LABELS, PLACEMENT_BOUND, analyzeSong, commonShapes } from '../engine/song/analyzeSong';
import type { HardSection, SongAnalysis } from '../engine/song/analyzeSong';
import { LOCAL_FILE, makeBlueprint } from '../engine/song/blueprint';
import type { Blueprint } from '../engine/song/blueprint';
import { LOAD_OF_AXIS, SCALING_NOTES, STRENGTHS, STRENGTH_LABELS, hasLoad } from '../engine/song/scale';
import type { Strength } from '../engine/song/scale';
import { DEFAULT_LIMITS } from '../engine/song/similarity';
import { practiceChart, practiceFor } from '../engine/song/songPractice';
import type { SongPractice as Practice } from '../engine/song/songPractice';
import { randomSeed } from '../engine/prng';
import type { ChartData, ChartSource } from '../engine/types';
import { useAbility } from '../useAbility';
import { CHART_COLORS } from './chartColors';
import { ScrubChart } from './ScrubChart';

const clockText = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
const percent = (v: number) => `${Math.round(v * 100)}%`;

function DifficultyChart({ analysis, data }: { analysis: SongAnalysis; data: BmsChartData }) {
  const { curve, sections, rests } = analysis;
  const [at, setAt] = useState<number | null>(null);
  const start = curve[0].timeMs;
  const xMax = curve.at(-1)!.timeMs - start;
  const point = curve[at === null ? 0 : Math.min(curve.length - 1, Math.round(at / 250))];
  const inside = sections.findIndex((s) => point.timeMs >= s.fromMs && point.timeMs < s.toMs);
  const speeds = data.timeline.filter((s) => !s.stop && s.timeMs <= curve.at(-1)!.timeMs);
  const bpm = speeds.findLast((s) => s.timeMs <= point.timeMs + 1)?.bpm ?? speeds[0].bpm;
  const bands = sections.map((s, i) => ({ from: s.fromMs - start, to: s.toMs - start, label: `${i + 1}` })).concat(rests.map((r) => ({ from: r.fromMs - start, to: r.toMs - start, label: '休', quiet: true })));
  const text = `${clockText(point.timeMs - start)} 難しさ ${point.total.toFixed(1)} 密度 ${point.loads.density.toFixed(1)} BPM ${Math.round(bpm)}`;
  const common = { xMax, at, onScrub: setAt, step: 1000, valueText: text, bands };
  const steps = speeds.flatMap((s, i) => {
    const to = speeds[i + 1]?.timeMs ?? curve.at(-1)!.timeMs;
    return [{ x: Math.max(0, s.timeMs - start), y: s.bpm }, { x: Math.max(0, to - start), y: s.bpm }];
  });
  return (
    <>
      <ScrubChart
        {...common}
        label="難しさと密度の移り変わり"
        yMax={Math.max(...curve.map((p) => p.total)) * 1.05}
        lines={[
          { id: 'total', label: '複合の難しさ', color: CHART_COLORS.mine, points: curve.map((p) => ({ x: p.timeMs - start, y: p.total })) },
          { id: 'density', label: '密度（ノーツ／秒）', color: CHART_COLORS.best, points: curve.map((p) => ({ x: p.timeMs - start, y: p.loads.density })), secondary: true },
        ]}
        readout={at === null ? <span className="panel-sub">なぞると、その時点の値が出ます。番号の帯は難所、「休」の帯は休憩としてドリルから外した所です</span> : <><span>{clockText(point.timeMs - start)}</span><span>難しさ <strong>{point.total.toFixed(1)}</strong></span><span>密度 <strong>{point.loads.density.toFixed(1)}</strong></span>{inside >= 0 && <span>難所 {inside + 1}</span>}</>}
      />
      {new Set(speeds.map((s) => s.bpm)).size > 1 && (
        <ScrubChart
          {...common}
          label="BPM の移り変わり"
          yMax={Math.max(...speeds.map((s) => s.bpm)) * 1.1}
          lines={[{ id: 'bpm', label: 'BPM', color: CHART_COLORS.mine, points: steps }]}
          readout={<span>BPM <strong>{Math.round(bpm)}</strong></span>}
        />
      )}
    </>
  );
}

function SectionItem({ index, section, start, data }: { index: number; section: HardSection; start: number; data: BmsChartData }) {
  const shapes = useMemo(() => commonShapes(data, section, 3), [data, section]);
  const [left, right] = useMemo(() => {
    const own = data.notes.filter((n) => n.t >= section.fromBeat && n.t < section.toBeat && n.l !== 0 && n.l !== 4);
    const l = own.filter((n) => n.l < 4).length;
    return [l, own.length - l];
  }, [data, section]);
  return (
    <li>
      <strong>難所 {index + 1}</strong> {section.fromBar}〜{section.toBar} 小節（{clockText(section.fromMs - start)} から {((section.toMs - section.fromMs) / 1000).toFixed(1)} 秒）難しさ {section.score.toFixed(1)}
      {section.kind !== 'peak' && <span className="panel-sub">　{{ skill: '密度ではなく技術で選んだ所', sustained: '山ではないが、休みなく続く所', sofran: '速さの変化を丸ごと含む所' }[section.kind]}</span>}
      <ul className="weak-retry">
        {section.reasons.map((r) => (
          <li key={r.load}>
            {LOAD_LABELS[r.load]}が曲の平均の {r.usual < 0.1 ? '10倍以上' : `${(r.here / r.usual).toFixed(1)}倍`}（{r.usual.toFixed(1)} → {r.here.toFixed(1)}）
            <span className="panel-sub">　{LOAD_CONFIDENCE[r.load] === 'sure' ? '確か' : '推定'}{PLACEMENT_BOUND.has(r.load) && '・RANDOM で変わる'}</span>
          </li>
        ))}
        {section.reasons.length === 0 && <li>飛び抜けた要素はなく、全体に重い所です</li>}
      </ul>
      <span className="panel-sub">
        左手側（1〜3鍵）{left}・右手側（5〜7鍵）{right} ノーツ
        {shapes.length > 0 && `。よく出る同時押し: ${shapes.map((s) => `${s.keys.join('')}（${s.count}回）`).join('、')}`}
        （どちらも正規配置のとき）
      </span>
    </li>
  );
}

const SIMILARITY_ROWS = [
  ['onsetF1', '打鍵の時刻の一致', percent],
  ['countCorrelation', '同時押しの数の並びの相関', (v: number) => v.toFixed(2)],
  ['moveOverlap', '指の動きの一致', percent],
  ['sharedRun', '鍵盤を入れ替えると同じになる並び', (v: number) => `${v} 打`],
] as const;

function PracticeReport({ practice, verified }: { practice: Practice; verified: boolean }) {
  const { reports } = practice;
  const compared = reports.some((r) => r.similarity);
  const missed = new Map<string, number>();
  for (const r of reports) for (const f of r.features) if (!f.ok) missed.set(f.label, (missed.get(f.label) ?? 0) + 1);
  const steady = reports.some((r) => r.check?.steadyRhythm);
  return (
    <details>
      <summary>
        特徴の保持 {percent(practice.kept)}{practice.difficulty !== null && `・負荷は元の難所の ${practice.difficulty.toFixed(2)} 倍`}・{practice.tries} 回目で採用
      </summary>
      {!compared && <p className="panel-sub">{verified ? '元の譜面と近すぎないことは、曲メモを作ったときに1つずつ確かめてあります。確かめた譜面だけを出しています。' : '元の譜面が手元にないので、近さは測っていません。解説から書き起こした特徴だけで作っています。'}</p>}
      {compared && <table className="lane-table">
        <thead><tr><th>元の譜面との近さ</th><th>いちばん近い区間</th><th>基準</th><th>元をずらして自分と重ねると</th></tr></thead>
        <tbody>
          {SIMILARITY_ROWS.map(([key, label, format]) => {
            const found = reports.flatMap((r) => (r.similarity ? [r.similarity] : [])).reduce((a, b) => (b[key] > a[key] ? b : a));
            const own = key === 'onsetF1' ? found.onsetSelf : key === 'countCorrelation' ? found.countSelf : null;
            return (
              <tr key={key}>
                <td>{label}</td>
                <td>{format(found[key])}</td>
                <td>{format(DEFAULT_LIMITS[key])}{key === 'sharedRun' ? '以下' : '未満'}</td>
                <td>{own === null ? '-' : format(own)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>}
      {steady && <p className="panel-sub">同じリズムが続く区間では、どんな譜面でも時刻や数がそろいます。そこでは基準の代わりに、元の譜面を数拍ずらして自分と重ねたときと同じくらいまでを、よしとしています。</p>}
      {missed.size > 0 && <p className="panel-sub">元より外れた特徴: {[...missed].map(([label, n]) => `${label}（${n} 区間）`).join('、')}</p>}
    </details>
  );
}

interface DrillMakerProps {
  blueprint: Blueprint;
  original: { data: BmsChartData; analysis: SongAnalysis } | null;
  /** 最初に選んでおく難しさ */
  suggested?: Strength;
  /** 元の譜面と照らし合わせて確かめた Seed。渡すと、この中からだけ作る */
  verified?: Record<Strength, readonly number[]> | null;
  onPlay: (chart: ChartData) => void;
}

/** 難しさを選んで難所ドリルを作り、そのまま練習する */
export function DrillMaker({ blueprint, original, suggested = 'same', verified = null, onPlay }: DrillMakerProps) {
  const [strength, setStrength] = useState<Strength>(suggested);
  const [practice, setPractice] = useState<Practice | null>(null);
  const [focus, setFocus] = useState(false);
  const { data: points } = useAbility('weakPoints', null);
  // 重点練習は中身が変わるので、確かめた譜面ではなくなる
  const weak = verified ? [] : [...new Set((points ?? []).map((p) => LOAD_OF_AXIS[p.axis]))].filter((l) => blueprint.hard.some((h) => hasLoad(h, l)));
  const mains = [...new Set(blueprint.hard.map((h) => h.main ?? blueprint.overall.mainLoad))];
  const tooClose = practice?.reports.some((r) => r.check && !r.check.passed) ?? false;
  const seeds = verified?.[strength] ?? null;
  const make = () => {
    const left = seeds?.filter((s) => s !== practice?.seed) ?? [];
    setPractice(practiceFor(blueprint, strength, seeds ? (left[randomSeed() % left.length] ?? seeds[0]) : randomSeed(), original, focus ? weak : []));
  };
  const usable = practice !== null && !tooClose && practice.issues.length === 0;
  return (
    <>
      <h4 className="analysis-sub">難所ドリル（30〜60秒）</h4>
      <div className="inline-row">
        {STRENGTHS.map((s) => (
          <button key={s} className={`pill ${strength === s ? 'active' : ''}`} aria-pressed={strength === s} onClick={() => { setStrength(s); setPractice(null); }}>{STRENGTH_LABELS[s]}</button>
        ))}
      </div>
      <span className="panel-sub">
        {mains.map((m) => <span key={m} className="scaling-note">{mains.length > 1 && `${LOAD_LABELS[m]}が主役の区間　`}守るもの: {SCALING_NOTES[m].keep}{strength !== 'same' && `。変えるもの: ${SCALING_NOTES[m][strength]}`}</span>)}
      </span>
      <label className="panel-sub">
        <input type="checkbox" checked={focus && weak.length > 0} disabled={weak.length === 0} onChange={(e) => { setFocus(e.target.checked); setPractice(null); }} /> 重点練習
        {weak.length > 0
          ? `: この曲にある苦手（${weak.slice(0, 2).map((l) => LOAD_LABELS[l]).join('・')}）を濃くし、その分だけ速さを抑える`
          : verified ? ': 機械で解析した曲では、確かめてある譜面だけを出すので使えません'
          : points && points.length > 0 ? ': あなたの苦手な要素は、この曲の難所にほとんどありません' : ': 苦手がまだ分かりません（リコメンドの「地力と得意・不得意」で、プレイ記録から推定します）'}
      </label>
      <div className="inline-row">
        <button className={practice ? 'btn' : 'btn btn-primary'} disabled={seeds?.length === 0} onClick={make}>
          {practice ? '別の譜面を作る' : 'ドリルを作る'}
        </button>
        {usable && <button className="btn btn-primary" onClick={() => onPlay(practiceChart(blueprint, practice, STRENGTH_LABELS[strength]))}>このドリルを練習する</button>}
      </div>
      {practice && !usable && (
        <div className="error-text" role="alert">
          {tooClose ? '元の譜面に近いものしかできなかったので、使えません。もう一度作ると変わることがあります。' : `譜面として成り立ちませんでした: ${practice.issues[0]}`}
        </div>
      )}
      {seeds?.length === 0 && <p className="panel-sub">ドリルの作り方が変わったので、元の譜面と照らし合わせ直すまで使えません。</p>}
      {practice && <PracticeReport practice={practice} verified={verified !== null} />}
      <span className="panel-sub">元の譜面のノーツは使わず、傾向と統計の値だけから新しく合成した練習譜面です。元の譜面の再現ではありません。</span>
    </>
  );
}

interface SongPracticeProps {
  data: BmsChartData;
  source: ChartSource;
  suggested?: Strength;
  onPlay: (chart: ChartData) => void;
}

/** 曲の難所を調べ、その特徴だけから新しい練習譜面を作る */
export function SongPractice({ data, source, suggested, onPlay }: SongPracticeProps) {
  const { analysis, blueprint } = useMemo((): { analysis: SongAnalysis; blueprint: Blueprint } => {
    const found = analyzeSong(data);
    return { analysis: found, blueprint: makeBlueprint(data, { songId: source.md5, chartId: source.md5, title: source.title, artist: source.artist, level: source.level }, LOCAL_FILE, found) };
  }, [data, source]);
  const original = useMemo(() => ({ data, analysis }), [data, analysis]);
  const start = analysis.curve[0].timeMs;
  if (analysis.sections.length === 0) return <span className="panel-sub">練習にするほどの難所は見つかりませんでした</span>;
  return (
    <div className="song-practice">
      <DifficultyChart analysis={analysis} data={data} />
      <span className="panel-sub">
        {analysis.shape}。平均 {analysis.averageDensity.toFixed(1)} ノーツ／秒、1秒の最大 {analysis.peaks.one}{data.timeline.some((s) => s.stop) && `、停止 ${data.timeline.filter((s) => s.stop).length} 回`}、主役は{LOAD_LABELS[blueprint.overall.mainLoad]}
      </span>
      <ol className="song-sections">
        {analysis.sections.map((s, i) => <SectionItem key={s.fromBeat} index={i} section={s} start={start} data={data} />)}
      </ol>
      <details>
        <summary>休憩として外した所（{analysis.rests.length}）と、難所の間の谷（{analysis.valleys.length}）</summary>
        <ul className="weak-retry">
          {analysis.rests.map((r) => (
            <li key={r.fromBar}>{r.fromBar}〜{r.toBar} 小節（{((r.toMs - r.fromMs) / 1000).toFixed(1)} 秒）: 負荷が曲の中央値の {percent(r.level)}。外した</li>
          ))}
          {analysis.valleys.map((v) => (
            <li key={`v${v.fromBar}`}>{v.fromBar}〜{v.toBar} 小節（{v.seconds.toFixed(1)} 秒）: 負荷が前後の難所の {percent(v.level)}。{{ kept: '手が休まらないので残した', rested: '手が休まるので外した', split: '手は休まらないが、つなぐと長すぎるので分けた' }[v.outcome]}</li>
          ))}
        </ul>
        <span className="panel-sub">1秒あたりの負荷が {analysis.calm.toFixed(1)} 以下の小節が3秒以上続くと、休憩とみなします</span>
      </details>
      <details>
        <summary>曲全体の負荷の内訳</summary>
        <ul className="weak-retry">
          {LOADS.map((k) => <li key={k}>{LOAD_LABELS[k]} {analysis.average[k].toFixed(1)}<span className="panel-sub">　{LOAD_CONFIDENCE[k] === 'sure' ? '確か' : '推定'}</span></li>)}
        </ul>
      </details>
      <DrillMaker blueprint={blueprint} original={original} suggested={suggested} onPlay={onPlay} />
    </div>
  );
}
