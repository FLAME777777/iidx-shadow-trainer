/** 画面で再生できない旧い映像（mpg・wmv・avi）を、mp4 に変える（MED-005）。ブラウザにはできない */
export interface MovieHost {
  /** 遊んでいる間は変えない。映像を出さない設定でも、曲フォルダのものは変えない */
  set: (state: { playing: boolean; wanted: boolean }) => Promise<void>;
  /** 変えられなければ失敗する。遊んでいる間は、終わるまで待つ */
  convert: (bytes: Uint8Array<ArrayBuffer>) => Promise<Uint8Array<ArrayBuffer>>;
  /** 曲フォルダの、残りの数と、変えたものの大きさ */
  state: () => Promise<{ left: number; bytes: number }>;
}

let host: MovieHost | null = null;
export const movies = (): MovieHost | null => host;

let wanted = true;
const playing = new Set<string>();
const tell = () => void host?.set({ playing: playing.size > 0, wanted }).catch(() => undefined);

export function setMovies(next: MovieHost | null): void {
  host = next;
  tell();
}
/** who は、流している場所。どれか1つでも流れていれば、変換を止める */
export function holdMovies(who: string, on: boolean): void {
  if (on) playing.add(who);
  else playing.delete(who);
  tell();
}
export function wantMovies(on: boolean): void {
  wanted = on;
  tell();
}
