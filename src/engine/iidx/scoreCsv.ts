import type { BmsLamp } from '../bms/bmsPlay';
import { decodeBms } from '../bms/parseBms';
import { parseCsv } from './csv';

/** 公式のスコアデータ（CSV）を読む。1行が1曲で、難易度ごとの列が横に並ぶ */

export const IIDX_DIFFICULTIES = ['BEGINNER', 'NORMAL', 'HYPER', 'ANOTHER', 'LEGGENDARIA'] as const;
export type IidxDifficulty = (typeof IIDX_DIFFICULTIES)[number];

export interface IidxScore {
  title: string;
  artist: string;
  difficulty: IidxDifficulty;
  level: number;
  lamp: BmsLamp;
  /** この作品で遊んだときの値。遊んでいなければ null（前作までから引き継いだランプだけが残っている） */
  exScore: number | null;
  miss: number | null;
  /**
   * この作品で遊んだ譜面の、最後のプレー日時。CSV の日時は曲ごとなので、
   * 同じ曲の別の譜面を後から遊んでいれば、実際より新しい。遊んでいなければ null
   */
  playedAt: number | null;
}

/** ある時点の成績。CSV 1つぶん */
export interface IidxSnapshot {
  id: string;
  /** 収録されている中でいちばん新しい作品 */
  work: string;
  /** CSV の中でいちばん新しいプレー日時。これを、記録の時点とみなす */
  takenAt: number;
  scores: IidxScore[];
}

export interface ScoreCsvResult {
  snapshot: IidxSnapshot;
  songs: number;
  /** 読めなかった行と、その理由 */
  failed: { line: number; title: string; reason: string }[];
}

const LAMPS: Record<string, BmsLamp> = {
  'NO PLAY': 'NO PLAY', FAILED: 'FAILED', 'ASSIST CLEAR': 'ASSIST', 'EASY CLEAR': 'EASY', CLEAR: 'CLEAR',
  'HARD CLEAR': 'HARD', 'EX HARD CLEAR': 'EX-HARD', 'FULLCOMBO CLEAR': 'FULL COMBO',
};
const COMMON = ['バージョン', 'タイトル', 'アーティスト', '最終プレー日時'];

/** 日時には時差が書かれていない。公式サイトの表示どおり、日本時間とみなす */
function parseTime(text: string): number | null {
  const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):(\d{2})/.exec(text.trim());
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 9, +m[5]) : null;
}

const count = (text: string): number | null => {
  const t = text.trim();
  if (t === '---' || t === '') return null;
  if (!/^\d+$/.test(t)) throw new Error(`数字ではない値「${t.slice(0, 20)}」があります`);
  return Number(t);
};

export function readScoreCsv(bytes: Uint8Array): ScoreCsvResult {
  const [head, ...rows] = parseCsv(decodeBms(bytes));
  const columns = new Map((head?.cells ?? []).map((c, i) => [c.trim(), i]));
  const missing = [...COMMON, 'ANOTHER 難易度', 'ANOTHER スコア', 'ANOTHER クリアタイプ'].filter((c) => !columns.has(c));
  if (missing.length > 0) throw new Error(`公式サイトのスコアデータではないようです（「${missing[0]}」の列がありません）`);

  const scores: IidxScore[] = [];
  const failed: ScoreCsvResult['failed'] = [];
  let songs = 0;
  let work = '';
  let takenAt = 0;
  for (const { line, cells } of rows) {
    const get = (name: string): string => cells[columns.get(name) ?? -1] ?? '';
    const title = get('タイトル').trim();
    try {
      if (cells.length !== head.cells.length) throw new Error(`列の数が違います（${cells.length} 列。正しくは ${head.cells.length} 列）`);
      if (title === '') throw new Error('曲名がありません');
      const time = parseTime(get('最終プレー日時'));
      if (time === null) throw new Error('最終プレー日時を読めません');
      const found: IidxScore[] = [];
      for (const difficulty of IIDX_DIFFICULTIES) {
        const level = count(get(`${difficulty} 難易度`)) ?? 0;
        if (level === 0) continue; // その譜面がない
        const type = get(`${difficulty} クリアタイプ`).trim();
        const lamp = LAMPS[type];
        if (level > 12 || !lamp) throw new Error(`${difficulty} の${lamp ? '難易度' : `クリアタイプ「${type.slice(0, 20)}」`}を読めません`);
        const score = count(get(`${difficulty} スコア`)) ?? 0;
        const played = score > 0 && lamp !== 'NO PLAY';
        found.push({
          title, artist: get('アーティスト').trim(), difficulty, level, lamp,
          exScore: played ? score : null,
          miss: played ? count(get(`${difficulty} ミスカウント`)) : null,
          playedAt: played ? time : null,
        });
      }
      scores.push(...found);
      songs++;
      work = get('バージョン').trim() || work; // 作品の古い順に並んでいる
      takenAt = Math.max(takenAt, time);
    } catch (e) {
      failed.push({ line, title, reason: e instanceof Error ? e.message : String(e) });
    }
  }
  if (songs === 0) throw new Error(failed[0] ? `1曲も読めませんでした（${failed[0].line} 行目: ${failed[0].reason}）` : '曲が1つもありません');
  return { snapshot: { id: `${work}|${takenAt}`, work, takenAt, scores }, songs, failed };
}
