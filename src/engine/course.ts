import type { JudgeWindows } from './judge';
import type { PlacementOption } from './types';

/**
 * 段位認定（docs/specs/dan.md の DAN）。コースは難易度表の作者が決めたもので、アプリには入れず、表と一緒に読む。
 */
export interface CourseChart {
  md5: string;
  sha256: string;
  /** 表に書いてあれば */
  title?: string;
  artist?: string;
  url?: string;
  urlDiff?: string;
}
export interface Trophy {
  name: string;
  /** BP の割合（%）がこれ以下で、スコアの割合（%）がこれ以上 */
  missrate: number;
  scorerate: number;
}
export interface Course {
  name: string;
  constraints: string[];
  charts: CourseChart[];
  trophies: Trophy[];
}

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '');
const hash = (v: unknown, length: number): string => {
  const s = text(v).toLowerCase();
  return s.length === length && /^[0-9a-f]+$/.test(s) ? s : '';
};
const link = (v: unknown): string => (/^https?:\/\//i.test(text(v)) ? text(v) : '');
const MAX_STAGES = 20;

function chartsOf(row: Json): CourseChart[] {
  if (Array.isArray(row.charts)) {
    return row.charts.filter(isObject).map((c) => ({ md5: hash(c.md5, 32), sha256: hash(c.sha256, 64), title: text(c.title), artist: text(c.artist), url: link(c.url), urlDiff: link(c.url_diff) }));
  }
  const [md5s, shas] = [row.md5, row.sha256].map((v) => (Array.isArray(v) ? v : []));
  return Array.from({ length: Math.max(md5s.length, shas.length) }, (_, i) => ({ md5: hash(md5s[i], 32), sha256: hash(shas[i], 64) }));
}

/** 表のヘッダの course（新しい書き方。入れ子のこともある）か grade（古い書き方）を読む。曲を見分けられないコースは入れない */
export function coursesOf(header: unknown): Course[] {
  if (!isObject(header)) return [];
  const own = Array.isArray(header.course) ? header.course.flat() : [];
  const rows = own.length > 0 ? own : Array.isArray(header.grade) ? header.grade.flat() : [];
  return rows.filter(isObject).map((row): Course => ({
    name: text(row.name),
    // 古い書き方の grade には制約がない。段位なので、正規とミラーだけにする
    constraints: Array.isArray(row.constraint) ? row.constraint.map(text).filter(Boolean) : own.length > 0 ? [] : ['grade_mirror'],
    charts: chartsOf(row),
    trophies: (Array.isArray(row.trophy) ? row.trophy : []).filter(isObject).map((t) => ({ name: text(t.name), missrate: Number(t.missrate), scorerate: Number(t.scorerate) })).filter((t) => t.name !== '' && Number.isFinite(t.missrate) && Number.isFinite(t.scorerate)),
  })).filter((c) => c.name !== '' && c.charts.length > 0 && c.charts.length <= MAX_STAGES && c.charts.every((x) => x.md5 || x.sha256));
}

/** 同じコースかを見分ける鍵。表の名前や並びが変わっても同じになる */
export const courseKey = (c: Pick<Course, 'charts' | 'constraints'>): string =>
  `${c.charts.map((x) => x.md5 || x.sha256).join('-')}|${[...c.constraints].sort().join(',')}`;

const ANY: readonly PlacementOption[] = ['regular', 'mirror', 'random', 'r-random', 's-random'];
/** 使える配置。grade は正規だけ、grade_mirror はミラーも、grade_random は RANDOM も */
export function placementsOf({ constraints }: Pick<Course, 'constraints'>): readonly PlacementOption[] {
  if (constraints.includes('grade')) return ['regular'];
  if (constraints.includes('grade_mirror')) return ['regular', 'mirror'];
  return constraints.includes('grade_random') ? ['regular', 'mirror', 'random', 'r-random'] : ANY;
}
/** 使えない配置を選んでいたら、正規にする */
export const allowedPlacement = (course: Pick<Course, 'constraints'>, now: PlacementOption): PlacementOption => (placementsOf(course).includes(now) ? now : 'regular');

const LABELS: Record<string, string> = {
  grade: '正規のみ', grade_mirror: '正規・ミラー', grade_random: 'ランダムも可', no_speed: 'ハイスピード変更なし', no_good: 'GOOD なし', no_great: 'GREAT なし',
  gauge_lr2: '段位ゲージ', gauge_7k: '段位ゲージ', gauge_5k: '段位ゲージ', ln: 'LN', cn: 'CN', hcn: 'HCN',
};
export const constraintText = ({ constraints }: Pick<Course, 'constraints'>): string => [...new Set(constraints.map((c) => LABELS[c] ?? c))].join('・') || '制約なし';

/** GOOD なし・GREAT なしでは、その幅の打鍵を BAD にする */
export function courseWindows(windows: JudgeWindows, constraints: readonly string[]): JudgeWindows {
  const cut = (w: JudgeWindows['tap']) => (constraints.includes('no_great') ? { ...w, GREAT: w.PGREAT, GOOD: w.PGREAT } : constraints.includes('no_good') ? { ...w, GOOD: w.GREAT } : w);
  return { tap: cut(windows.tap), tail: cut(windows.tail) };
}

/** 前の曲から引き継ぐもの */
export interface CourseLink {
  name: string;
  /** 0 から */
  stage: number;
  stages: number;
  gauge: number;
  combo: number;
  constraints: string[];
}

export interface StageScore {
  title: string;
  exScore: number;
  maxEx: number;
  /** 見逃しと BAD、空POOR */
  bp: number;
  gauge: number;
  /** 曲をまたいで続いた、いちばん長いコンボ */
  maxCombo: number;
  /** 最後まで流れたか */
  passed: boolean;
}
export interface CourseResult {
  name: string;
  at: number;
  passed: boolean;
  exScore: number;
  maxEx: number;
  bp: number;
  maxCombo: number;
  stages: StageScore[];
  trophies: string[];
}

/** コースの成績。途中で終わったら、遊ばなかった曲のノーツは、点にも BP にも数える（beatoraja と同じ） */
export function courseResult(course: Course, stages: readonly StageScore[], restEx: number, at: number): CourseResult {
  const sum = (pick: (s: StageScore) => number) => stages.reduce((a, s) => a + pick(s), 0);
  const passed = stages.length === course.charts.length && stages.every((s) => s.passed);
  const [exScore, maxEx, bp] = [sum((s) => s.exScore), sum((s) => s.maxEx) + restEx, sum((s) => s.bp) + restEx / 2];
  const [miss, score] = maxEx > 0 ? [(bp / (maxEx / 2)) * 100, (exScore / maxEx) * 100] : [100, 0];
  return {
    name: course.name, at, passed, exScore, maxEx, bp, maxCombo: Math.max(0, ...stages.map((s) => s.maxCombo)), stages: [...stages],
    trophies: passed ? course.trophies.filter((t) => miss <= t.missrate && score >= t.scorerate).map((t) => t.name) : [],
  };
}

export interface CourseRecord {
  passed: boolean;
  passedAt: number | null;
  bestEx: number;
  maxEx: number;
  minBp: number;
  trophies: string[];
  plays: number;
  lastAt: number;
}
export function addCourseResult(known: CourseRecord | undefined, r: CourseResult): CourseRecord {
  return {
    passed: known?.passed === true || r.passed,
    passedAt: known?.passedAt ?? (r.passed ? r.at : null),
    bestEx: Math.max(known?.bestEx ?? 0, r.exScore),
    maxEx: r.maxEx,
    minBp: Math.min(known?.minBp ?? Infinity, r.bp),
    trophies: [...new Set([...(known?.trophies ?? []), ...r.trophies])],
    plays: (known?.plays ?? 0) + 1,
    lastAt: r.at,
  };
}

export const isCourseRecord = (v: unknown): v is CourseRecord =>
  isObject(v) && typeof v.passed === 'boolean' && ['bestEx', 'maxEx', 'minBp', 'plays', 'lastAt'].every((k) => Number.isFinite(v[k])) && Array.isArray(v.trophies) && v.trophies.every((t) => typeof t === 'string');
/** 2つの端末の成績を合わせる。同じ挑戦が両方に入っていることがあるので、回数は多いほうにする */
export function mergeCourseRecords(a: CourseRecord, b: CourseRecord): CourseRecord {
  const passedAt = [a.passedAt, b.passedAt].filter((t) => typeof t === 'number');
  return {
    passed: a.passed || b.passed,
    passedAt: passedAt.length > 0 ? Math.min(...passedAt) : null,
    bestEx: Math.max(a.bestEx, b.bestEx),
    maxEx: a.lastAt >= b.lastAt ? a.maxEx : b.maxEx,
    minBp: Math.min(a.minBp, b.minBp),
    trophies: [...new Set([...a.trophies, ...b.trophies])],
    plays: Math.max(a.plays, b.plays),
    lastAt: Math.max(a.lastAt, b.lastAt),
  };
}
