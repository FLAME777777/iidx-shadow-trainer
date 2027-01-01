import type { Course } from '../course';
import type { BmsSong } from './bmsFile';
import type { DifficultyTable, TableEntry } from './difficultyTable';
import { FOLDERS } from './selectList';

/** 選曲の階層（SEL-001）。手元の譜面・自動フォルダ → 難易度表 → 段位コースとレベル → 譜面 */
export type Place =
  | { kind: 'root' }
  | { kind: 'owned' }
  /** 譜面創作モードで作った譜面 */
  | { kind: 'edits' }
  | { kind: 'folders' }
  /** 記録から選んだ、今遊ぶとよい譜面 */
  | { kind: 'picks' }
  | { kind: 'pick'; id: PickId }
  | { kind: 'folder'; id: string }
  | { kind: 'table'; source: string }
  | { kind: 'level'; source: string; level: string }
  | { kind: 'courses'; source: string }
  | { kind: 'dan' };

export type PickId = 'fifty' | 'recover';
/** リコメンドのうち、そのまま遊べる一覧 */
export const PICKS: readonly { id: PickId; label: string }[] = [{ id: 'fifty', label: 'リコメンド50選' }, { id: 'recover', label: '下埋め・回収' }];

export type Node = { key: string; label: string; count: number | null; to: Place; smart?: boolean };

export const placeKey = (p: Place): string => Object.values(p).join('\n');

export function parentOf(p: Place, root: Place): Place | null {
  if (placeKey(p) === placeKey(root)) return null;
  if (p.kind === 'folder') return { kind: 'folders' };
  if (p.kind === 'pick') return { kind: 'picks' };
  if (p.kind === 'level') return { kind: 'table', source: p.source };
  if (p.kind === 'courses') return root.kind === 'dan' ? root : { kind: 'table', source: p.source };
  return root;
}

type Table = Pick<DifficultyTable, 'source' | 'name' | 'symbol' | 'levels' | 'entries' | 'courses'>;
const levelName = (t: Pick<Table, 'symbol'>, level: string): string => `${t.symbol}${level}`;

/** その場所にあるフォルダ。譜面やコースが並ぶ場所では null */
export function foldersAt(place: Place, tables: readonly Table[], ownedCount: number, editCount: number, countIn: (folder: string) => number): Node[] | null {
  const courseNode = (t: Table): Node[] => (t.courses?.length ? [{ key: `courses:${t.source}`, label: `${t.name} 段位コース`, count: t.courses.length, to: { kind: 'courses', source: t.source }, smart: true }] : []);
  switch (place.kind) {
    case 'root':
      return [
        { key: 'owned', label: '手元の譜面', count: ownedCount, to: { kind: 'owned' } },
        ...(editCount > 0 ? [{ key: 'edits', label: '自分で作った譜面', count: editCount, to: { kind: 'edits' as const } }] : []),
        { key: 'picks', label: 'おすすめ', count: PICKS.length, to: { kind: 'picks' }, smart: true },
        { key: 'folders', label: '自動フォルダ', count: FOLDERS.length - 1, to: { kind: 'folders' }, smart: true },
        ...tables.map((t): Node => ({ key: `table:${t.source}`, label: `${t.symbol} ${t.name}`.trim(), count: t.entries.length, to: { kind: 'table', source: t.source } })),
      ];
    case 'picks':
      return PICKS.map(({ id, label }): Node => ({ key: id, label, count: null, to: { kind: 'pick', id }, smart: true }));
    case 'folders':
      return FOLDERS.filter((f) => f.id !== 'all').map((f): Node => ({ key: f.id, label: f.group ? `${f.group}: ${f.label}` : f.label, count: countIn(f.id), to: { kind: 'folder', id: f.id }, smart: true })).filter((n) => n.count !== 0);
    case 'dan':
      return tables.flatMap(courseNode);
    case 'table': {
      const table = tables.find((t) => t.source === place.source);
      if (!table) return [];
      const sizes = new Map<string, number>();
      for (const e of table.entries) sizes.set(e.level, (sizes.get(e.level) ?? 0) + 1);
      return [
        ...courseNode(table),
        ...table.levels.map((l): Node => ({ key: `level:${l}`, label: levelName(table, l), count: sizes.get(l) ?? 0, to: { kind: 'level', source: table.source, level: l } })),
        { key: 'all', label: 'すべてのレベル', count: table.entries.length, to: { kind: 'level', source: table.source, level: '' } },
      ];
    }
    default:
      return null;
  }
}

export function labelOf(place: Place, tables: readonly Table[]): string {
  const table = 'source' in place ? tables.find((t) => t.source === place.source) : undefined;
  switch (place.kind) {
    case 'root': return 'フォルダ';
    case 'owned': return '手元の譜面';
    case 'edits': return '自分で作った譜面';
    case 'folders': return '自動フォルダ';
    case 'picks': return 'おすすめ';
    case 'pick': return PICKS.find((p) => p.id === place.id)?.label ?? '';
    case 'folder': return FOLDERS.find((f) => f.id === place.id)?.label ?? '';
    case 'dan': return '段位認定';
    case 'table': return table?.name ?? '';
    case 'courses': return `${table?.name ?? ''} 段位コース`;
    case 'level': return `${table?.name ?? ''} ${place.level === '' ? 'すべて' : levelName(table ?? { symbol: '' }, place.level)}`;
  }
}

export interface Row {
  key: string;
  level: string;
  title: string;
  artist: string;
  song?: BmsSong;
  entry?: TableEntry;
}

export const ownedRows = (songs: Iterable<BmsSong>): Row[] =>
  [...songs].map((song) => ({ key: song.md5, level: song.level, title: song.title, artist: song.artist, song })).sort((a, b) => a.title.localeCompare(b.title, 'ja'));

export function tableRows(table: Table, level: string, owned: (entry: TableEntry) => BmsSong | undefined): Row[] {
  const rank = new Map(table.levels.map((l, i) => [l, i]));
  return table.entries
    .map((entry, i) => ({ key: `${entry.md5 || entry.sha256}-${i}`, level: levelName(table, entry.level), title: entry.title, artist: entry.artist, entry }))
    .filter((r) => level === '' || r.entry.level === level)
    .sort((a, b) => rank.get(a.entry.level)! - rank.get(b.entry.level)! || a.title.localeCompare(b.title, 'ja'))
    .map((r) => ({ ...r, song: owned(r.entry) }));
}

/** コースの曲を、表の行と同じ形にする。曲名と入手先は、読み込んである表から補う */
export function courseEntries(course: Course, tables: readonly Table[]): TableEntry[] {
  const all = tables.flatMap((t) => t.entries.map((e) => ({ t, e })));
  return course.charts.map((c) => {
    const same = all.filter(({ e }) => (c.md5 !== '' && e.md5 === c.md5) || (c.sha256 !== '' && e.sha256 === c.sha256));
    const known = same.find(({ e }) => e.url || e.urlDiff) ?? same[0];
    return {
      level: known ? levelName(known.t, known.e.level) : '',
      title: c.title || known?.e.title || '（曲名の分からない譜面）',
      artist: c.artist || known?.e.artist || '',
      md5: c.md5 || known?.e.md5 || '',
      sha256: c.sha256 || known?.e.sha256 || '',
      url: c.url || known?.e.url || '',
      urlDiff: c.urlDiff || known?.e.urlDiff || '',
    };
  });
}
