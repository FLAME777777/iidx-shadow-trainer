/** 選んだフォルダの中の1ファイル。中身は、使うときに読む */
export interface SongFile {
  readonly name: string;
  /** 選んだフォルダから見た場所。区切りは / */
  readonly path: string;
  arrayBuffer: () => Promise<ArrayBuffer>;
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
