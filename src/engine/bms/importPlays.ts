import { BMS_OPTIONS } from './bmsPlay';
import type { BmsChartInfo, BmsGauge, BmsLamp, BmsPlay } from './bmsPlay';
import { openSqlite } from './sqlite';
import type { SqlRow, SqlValue } from './sqlite';

/** beatoraja の ClearType の番号順 */
const BEATORAJA_LAMPS: readonly BmsLamp[] = [
  'NO PLAY', 'FAILED', 'ASSIST', 'ASSIST', 'EASY', 'CLEAR', 'HARD', 'EX-HARD', 'FULL COMBO', 'FULL COMBO', 'FULL COMBO',
];
/** beatoraja の GrooveGauge の番号順。6 以降は段位用なので読まない */
const BEATORAJA_GAUGES: readonly BmsGauge[] = ['assist', 'easy', 'normal', 'hard', 'ex-hard', 'hazard'];
const LR2_LAMPS: readonly BmsLamp[] = ['NO PLAY', 'FAILED', 'EASY', 'CLEAR', 'HARD', 'FULL COMBO'];
/** beatoraja は、記録のない値に int の最大値を入れる */
const UNSET = 2_147_483_647;

export interface PlayImport {
  plays: BmsPlay[];
  charts: BmsChartInfo[];
  /** 読んだファイルの種類 */
  kinds: string[];
  warnings: string[];
}

const num = (v: SqlValue): number | null => (typeof v === 'number' && Number.isFinite(v) && v !== UNSET ? v : null);
const count = (v: SqlValue): number | null => {
  const n = num(v);
  return n === null || n < 0 ? null : Math.round(n);
};
const hex = (v: SqlValue, length: number): string | null => {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return s.length === length && /^[0-9a-f]+$/.test(s) ? s : null;
};
const seconds = (v: SqlValue): number | null => {
  const n = num(v);
  return n === null || n <= 0 ? null : n * 1000;
};

const JUDGES = ['epg', 'lpg', 'egr', 'lgr'] as const;
const SCORE_COLUMNS = [
  'sha256', 'clear', ...JUDGES, 'notes', 'combo', 'minbp', 'playcount', 'clearcount', 'option', 'date', 'gauge', 'outcome',
] as const;

const optionOf = (v: SqlValue) => {
  const n = num(v);
  // 十の位は 2P 側。7鍵では一の位だけを見る
  return n === null || n < 0 ? null : (BMS_OPTIONS[n % 10] ?? null);
};

function beatorajaPlay(row: SqlRow, kind: 'play' | 'best'): BmsPlay | null {
  const sha256 = hex(row.sha256, 64);
  const lamp = BEATORAJA_LAMPS[num(row.clear) ?? -1];
  if (!sha256 || !lamp || lamp === 'NO PLAY') return null;
  const [epg, lpg, egr, lgr] = JUDGES.map((k) => num(row[k]) ?? 0);
  const playedAt = seconds(row.date);
  const exScore = (epg + lpg) * 2 + egr + lgr;
  return {
    id: kind === 'best' ? `beatoraja:best:${sha256}` : `beatoraja:play:${sha256}:${playedAt}:${exScore}`,
    source: 'beatoraja',
    kind,
    md5: null,
    sha256,
    playedAt,
    gauge: BEATORAJA_GAUGES[num(row.gauge) ?? -1] ?? null,
    lamp,
    bp: count(row.minbp),
    exScore,
    notes: count(row.notes),
    maxCombo: count(row.combo),
    playCount: kind === 'best' ? count(row.playcount) : null,
    clearCount: kind === 'best' ? count(row.clearcount) : null,
    option: optionOf(row.option),
  };
}

/** 自己ベストの更新履歴。達成した日時が分かるのは、古い版ではこれだけ */
function beatorajaUpdate(row: SqlRow): BmsPlay | null {
  const sha256 = hex(row.sha256, 64);
  const lamp = BEATORAJA_LAMPS[num(row.clear) ?? -1];
  const playedAt = seconds(row.date);
  // ランプが上がらなかった更新（スコアや BP だけ）は、その日のランプを表さない
  if (!sha256 || !lamp || playedAt === null || (num(row.clear) ?? 0) <= (num(row.oldclear) ?? 0)) return null;
  return {
    id: `beatoraja:update:${sha256}:${playedAt}`,
    source: 'beatoraja', kind: 'update', md5: null, sha256, playedAt, gauge: null, lamp,
    bp: count(row.minbp), exScore: count(row.score), notes: null, maxCombo: count(row.combo),
    playCount: null, clearCount: null, option: null,
  };
}

function lr2Play(row: SqlRow): BmsPlay | null {
  const md5 = hex(row.hash, 32);
  const lamp = LR2_LAMPS[num(row.clear) ?? -1];
  if (!md5 || !lamp || lamp === 'NO PLAY') return null;
  return {
    id: `lr2:best:${md5}`,
    source: 'lr2', kind: 'best', md5, sha256: null, playedAt: null, gauge: null, lamp,
    bp: count(row.minbp), exScore: (num(row.perfect) ?? 0) * 2 + (num(row.great) ?? 0),
    notes: count(row.totalnotes), maxCombo: count(row.maxcombo),
    playCount: count(row.playcount), clearCount: count(row.clearcount), option: null,
  };
}

const LR2_COLUMNS = ['hash', 'clear', 'perfect', 'great', 'totalnotes', 'maxcombo', 'minbp', 'playcount', 'clearcount'];

/** 選ばれたファイルを、名前ではなく中の表で見分けて読む */
export function importPlayFile(name: string, bytes: Uint8Array): PlayImport {
  const db = openSqlite(bytes);
  const out: PlayImport = { plays: [], charts: [], kinds: [], warnings: [] };
  const has = (table: string) => db.tables.includes(table);
  const add = (play: BmsPlay | null) => {
    if (play) out.plays.push(play);
  };
  if (has('scoredatalog')) {
    out.kinds.push('beatoraja のプレイごとの記録');
    for (const row of db.rows('scoredatalog', SCORE_COLUMNS)) add(beatorajaPlay(row, 'play'));
  }
  if (has('scorelog')) {
    out.kinds.push('beatoraja の更新履歴');
    for (const row of db.rows('scorelog', ['sha256', 'clear', 'oldclear', 'score', 'combo', 'minbp', 'date'])) add(beatorajaUpdate(row));
  }
  if (has('score')) {
    const [first] = db.rows('score', ['sha256', 'hash']);
    if (first && typeof first.hash === 'string') {
      out.kinds.push('LR2 の最高記録');
      for (const row of db.rows('score', LR2_COLUMNS)) add(lr2Play(row));
    } else {
      out.kinds.push('beatoraja の最高記録');
      for (const row of db.rows('score', SCORE_COLUMNS)) add(beatorajaPlay(row, 'best'));
    }
  }
  if (has('song')) {
    out.kinds.push('曲データベース');
    for (const row of db.rows('song', ['md5', 'sha256', 'title', 'subtitle', 'artist', 'level', 'mode'])) {
      const [md5, sha256] = [hex(row.md5, 32), hex(row.sha256, 64)];
      if (!md5 || !sha256 || row.mode !== 7) continue;
      out.charts.push({
        md5, sha256,
        title: [row.title, row.subtitle].filter(Boolean).join(' '),
        artist: String(row.artist ?? ''),
        level: String(row.level ?? ''),
      });
    }
  }
  if (out.kinds.length === 0) throw new Error(`${name}: beatoraja と LR2 の記録ではありません`);
  if (db.usesWal) out.warnings.push(`${name}: プレイヤーを終了してから読み込むと、最新の記録まで入ります`);
  return out;
}
