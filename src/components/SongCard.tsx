import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { analyzeBmsSong } from '../engine/bms/bmsFile';
import type { BmsDetail } from '../engine/bms/bmsFile';
import type { BmsLamp } from '../engine/bms/bmsPlay';
import { djOf } from '../engine/bms/selectList';
import type { ChartRecord } from '../engine/bms/selectList';
import type { Row } from '../engine/bms/selectTree';
import { LAMP_COLORS } from './LampBar';
import { SongArt } from './SongArt';
import { SongPreview } from './SongPreview';

export interface RivalBest {
  name: string;
  lamp: BmsLamp;
  exScore: number | null;
  bp: number | null;
}

interface SongCardProps {
  row: Row & { record: ChartRecord; favorite: boolean };
  /** 皿を止めて、選び終えたか。流している間は、詳しい計算をしない */
  settled: boolean;
  rivals: readonly RivalBest[];
  note?: ReactNode;
  preview: boolean;
}

/** 選んでいる曲。名前と難しさ、譜面の数字、自分の成績を、いちばん大きく出す（SCR-004） */
export function SongCard({ row, settled, rivals, note, preview }: SongCardProps) {
  const { song, record } = row;
  const [facts, setFacts] = useState<BmsDetail | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!song || !settled) return;
    let alive = true;
    analyzeBmsSong(song).then((d) => alive && setFacts(d), (e: unknown) => alive && setProblem(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [song, settled]);
  const bpm = facts && (facts.bpm.min === facts.bpm.max ? Math.round(facts.bpm.min) : `${Math.round(facts.bpm.min)}〜${Math.round(facts.bpm.max)}`);
  return (
    <div className="song-card">
      <div className="song-plate">
        {song && settled && <SongArt md5={song.md5} />}
        <div className="song-head">
          <span className="song-genre">{facts?.genre}</span>
          <h2>{row.title}</h2>
          <span className="song-artist">{row.artist}</span>
        </div>
      </div>
      <dl className="facts">
        <div><dt>難しさ</dt><dd className="level">{row.level || '-'}</dd></div>
        <div><dt>BPM</dt><dd>{bpm ?? '-'}</dd></div>
        <div><dt>ノーツ</dt><dd>{facts?.noteCount ?? '-'}</dd></div>
      </dl>
      <dl className="facts record">
        <div className="lamp"><dt>ランプ</dt><dd><i style={{ background: LAMP_COLORS[record.lamp] }} />{record.lamp}</dd></div>
        <div><dt>DJ LEVEL</dt><dd>{djOf(record) ?? '-'}{record.scoreRate !== null && <small>{(record.scoreRate * 100).toFixed(1)}%</small>}</dd></div>
        <div><dt>最小BP</dt><dd>{record.bp ?? '-'}</dd></div>
        <div><dt>回数</dt><dd>{record.playCount}</dd></div>
      </dl>
      {rivals.length > 0 && <ul className="song-rivals">{rivals.map((r) => <li key={r.name}><i style={{ background: LAMP_COLORS[r.lamp] }} /><b>{r.name}</b>{r.lamp}　EX {r.exScore ?? '-'}　BP {r.bp ?? '-'}</li>)}</ul>}
      {note && <p className="song-note">{note}</p>}
      {problem && <p className="error-text">この譜面は読めません: {problem}</p>}
      {song && settled && preview && <SongPreview md5={song.md5} />}
    </div>
  );
}
