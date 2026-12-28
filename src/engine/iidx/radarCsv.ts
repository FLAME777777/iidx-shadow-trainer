import type { RadarValues } from '../chartTraits';
import { decodeBms } from '../bms/parseBms';
import { parseCsv } from './csv';
import { IIDX_DIFFICULTIES } from './scoreCsv';
import type { IidxDifficulty } from './scoreCsv';

/**
 * ノーツレーダーの一覧（ViaNotes の SP の CSV）を読む。
 * 値はアプリに入っていない。利用者が自分で用意したファイルを、端末の中だけで使う。
 */
export interface IidxRadar {
  id: string;
  title: string;
  difficulty: IidxDifficulty;
  level: number;
  notes: number;
  radar: RadarValues;
  /** 一覧に BPM の列があるときだけ */
  bpm?: { min: number; max: number };
}

/** 曲名の表記の違い（全角と半角、記号、アクセント）をならす */
export function titleKey(title: string): string {
  const plain = title
    .replace(/[øØ]/g, 'o')
    .replace(/[æÆ]/g, 'ae')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
  // 記号だけの曲名は、記号のまま比べる
  return plain.replace(/[^\p{L}\p{N}]/gu, '') || plain.trim();
}

export const chartId = (title: string, difficulty: IidxDifficulty): string => `${title}|${difficulty}`;

const COLUMNS = ['title', 'play_style', 'difficulty', 'level', 'note_count', 'notes', 'chord', 'peak', 'charge', 'scratch', 'soflan'];

export function readRadarCsv(bytes: Uint8Array): { rows: IidxRadar[]; skipped: number } {
  const [head, ...lines] = parseCsv(decodeBms(bytes));
  const columns = new Map((head?.cells ?? []).map((c, i) => [c.trim(), i]));
  const missing = COLUMNS.find((c) => !columns.has(c));
  if (missing) throw new Error(`レーダー値の一覧ではないようです（「${missing}」の列がありません）`);
  const rows = new Map<string, IidxRadar>();
  let skipped = 0;
  let doubles = 0;
  for (const { cells } of lines) {
    const get = (name: string): string => cells[columns.get(name)!]?.trim() ?? '';
    if (get('play_style') === 'DP') {
      doubles++;
      continue;
    }
    const values = ['notes', 'peak', 'scratch', 'soflan', 'charge', 'chord'].map((c) => (get(c) === '' ? Number.NaN : Number(get(c))));
    const difficulty = IIDX_DIFFICULTIES.find((d) => d === get('difficulty'));
    const [level, notes] = [Number(get('level')), Number(get('note_count'))];
    if (!difficulty || get('title') === '' || !(level >= 1 && level <= 12) || !(notes > 0) || values.some((v) => !(v >= 0)) || values[0] === 0) {
      skipped++;
      continue;
    }
    const [NOTES, PEAK, SCRATCH, SOFRAN, CHARGE, CHORD] = values;
    const id = chartId(get('title'), difficulty);
    const speeds = columns.has('bpm') ? get('bpm').split(/[-~〜]/).map(Number) : [];
    const bpm = speeds.length > 0 && speeds.every((v) => v > 0) ? { min: Math.min(...speeds), max: Math.max(...speeds) } : null;
    rows.set(id, { id, title: get('title'), difficulty, level, notes, radar: { NOTES, PEAK, SCRATCH, SOFRAN, CHARGE, CHORD }, ...(bpm ? { bpm } : {}) });
  }
  if (rows.size === 0) throw new Error(doubles > 0 ? 'DP の一覧です。SP の一覧を選んでください' : '使える行がありません');
  return { rows: [...rows.values()], skipped };
}

/** 曲名と難易度からレーダー値を引く。同じ書き方がなければ、表記の違いをならして探す */
export function radarFinder(rows: readonly IidxRadar[]): (title: string, difficulty: IidxDifficulty, level: number) => IidxRadar | null {
  const exact = new Map(rows.map((r) => [r.id, r]));
  const loose = new Map<string, IidxRadar[]>();
  for (const r of rows) {
    const key = chartId(titleKey(r.title), r.difficulty);
    const list = loose.get(key);
    if (list) list.push(r);
    else loose.set(key, [r]);
  }
  return (title, difficulty, level) => {
    const found = exact.get(chartId(title, difficulty));
    if (found) return found;
    // ならすと同じになる別の曲があるときは、レベルまで同じものに決まる場合だけ使う
    const near = (loose.get(chartId(titleKey(title), difficulty)) ?? []).filter((r) => r.level === level);
    return near.length === 1 ? near[0] : null;
  };
}
