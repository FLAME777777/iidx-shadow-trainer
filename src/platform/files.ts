/** 選んだフォルダの中の1ファイル。中身は、使うときに読む */
export interface SongFile {
  readonly name: string;
  /** 選んだフォルダから見た場所。区切りは / */
  readonly path: string;
  arrayBuffer: () => Promise<ArrayBuffer>;
  /** 画像や映像を、そのまま指せる場所。なければ、中身を読んで作る */
  readonly url?: string;
  /** 同じ選んだフォルダの中の、ほかの場所にあるファイル。なければ、選んだときに全部渡されている */
  readonly list?: (folder: string) => Promise<SongFile[]>;
}

/** Worker へも渡せる、読む前のファイル */
export type ReadableFile = File | { readonly name: string; readonly url: string };
export const bytesOf = async (file: ReadableFile): Promise<ArrayBuffer> => {
  if (!('url' in file)) return file.arrayBuffer();
  const response = await fetch(file.url);
  if (!response.ok) throw new Error(`${file.name} を読めませんでした`);
  return response.arrayBuffer();
};

export interface SongFolder {
  id: number;
  path: string;
  state: 'reading' | 'ready' | 'missing';
  charts: number;
  /** 読めなかった譜面 */
  broken: number;
}

/** 覚えておける曲フォルダ。ブラウザにはなく、開くたびに選ぶ */
export interface SongFolders {
  list: () => readonly SongFolder[];
  subscribe: (listener: () => void) => () => void;
  add: () => Promise<void>;
  /** 登録だけを外す。記録とファイルは残る */
  remove: (id: number) => Promise<void>;
  reload: () => Promise<void>;
}

let folders: SongFolders | null = null;
export const songFolders = (): SongFolders | null => folders;
export function setSongFolders(next: SongFolders | null): void {
  folders = next;
}

/** ブラウザで選んだファイルを、置き場所によらない形にする */
export const songFilesOf = (files: readonly File[]): SongFile[] =>
  files.map((file) => ({ name: file.name, path: file.webkitRelativePath ?? '', arrayBuffer: () => file.arrayBuffer() }));

/** ファイルとして書き出す */
export function saveFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const saveJson = (text: string, name: string): void => saveFile(new Blob([text], { type: 'application/json' }), name);

/** 断られることがある。そのときは失敗する */
export const copyText = (text: string): Promise<void> => navigator.clipboard.writeText(text);

/** 空き容量が減ったときに、ブラウザが記録を消さないように頼む。断られても、これまでどおり使える */
export const askToKeepRecords = (): Promise<boolean> => navigator.storage?.persist?.().catch(() => false) ?? Promise.resolve(false);
