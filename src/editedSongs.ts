import { bmsSongs, setExtraSongs } from './bmsSongs';
import { md5 } from './engine/bms/md5';
import type { BmsSong } from './engine/bms/bmsFile';
import { folderOf } from './engine/bms/soundFiles';
import { encodeBms } from './engine/bms/writeBms';
import { deleteEdit, listEdits, putEdit } from './engine/editStore';
import type { EditedChart } from './engine/editStore';
import { LiveStore } from './liveStore';

export type { EditedChart };
export const editedCharts = new LiveStore<readonly EditedChart[]>([]);

/** 元の曲の隣にあるものとして扱う譜面。音のファイルを写さずに済む */
export function songOfEdit(edit: Pick<EditedChart, 'id' | 'title' | 'artist' | 'level' | 'text'>, base: BmsSong): BmsSong {
  const bytes = encodeBms(edit.text);
  const folder = folderOf(base.file.path);
  const name = `${edit.id}.bms`;
  return {
    md5: md5(bytes), title: edit.title, artist: edit.artist, level: edit.level,
    file: { name, path: folder ? `${folder}/${name}` : name, arrayBuffer: () => Promise.resolve(bytes.slice().buffer), ...(base.file.list ? { list: base.file.list } : {}) },
  };
}

/** 試しに遊んでいる、まだ保存していない譜面 */
let draft: BmsSong | null = null;
let shown = '';
/** 元の曲が手元にあるものだけを、選曲の一覧に出す */
function refresh(): void {
  const all = bmsSongs.get();
  const edits = editedCharts.get().flatMap((e) => {
    const base = all.get(e.base);
    return base ? [[e, base] as const] : [];
  });
  const key = `${draft?.md5}|${edits.map(([e, b]) => `${e.id}${e.updatedAt}${b.md5}${b.file.path}`).join()}`;
  // setExtraSongs が一覧を変えるので、中身が同じなら終わる
  if (key === shown) return;
  shown = key;
  setExtraSongs(edits.map(([e, base]) => songOfEdit(e, base)), draft);
}
bmsSongs.subscribe(refresh);
editedCharts.subscribe(refresh);

export function setDraft(song: BmsSong | null): void {
  draft = song;
  refresh();
}
export const loadEdits = async (): Promise<void> => editedCharts.set(await listEdits().catch(() => []));
export async function saveEdit(edit: EditedChart): Promise<void> {
  await putEdit(edit);
  editedCharts.set([...editedCharts.get().filter((e) => e.id !== edit.id), edit]);
}
export async function removeEdit(id: string): Promise<void> {
  await deleteEdit(id);
  editedCharts.set(editedCharts.get().filter((e) => e.id !== id));
}
