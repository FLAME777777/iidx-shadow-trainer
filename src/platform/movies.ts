/** starting は、準備中と、始まる前の空白。これから流す曲の映像だけを変える。playing の間は、何も変えない */
export type MoviePhase = 'free' | 'starting' | 'playing';

/** 画面で再生できない旧い映像（mpg・wmv・avi）を、mp4 に変える（MED-005）。ブラウザにはできない */
export interface MovieHost {
  /** 映像を出さない設定（wanted が false）では、曲フォルダのものは変えない */
  set: (state: { phase: MoviePhase; wanted: boolean }) => Promise<void>;
  /** 変えられなければ失敗する。遊んでいる間は、終わるまで待つ */
  convert: (bytes: Uint8Array<ArrayBuffer>) => Promise<Uint8Array<ArrayBuffer>>;
  /** 曲フォルダの、残りの数と、変えたものの大きさ。done は、起動してから済んだ数 */
  state: () => Promise<{ left: number; bytes: number; done: number }>;
}

let host: MovieHost | null = null;
export const movies = (): MovieHost | null => host;

let wanted = true;
const phases = new Map<string, MoviePhase>();
let told = '';
const tell = () => {
  const all = [...phases.values()];
  const phase = all.includes('playing') ? 'playing' : all.includes('starting') ? 'starting' : 'free';
  if (!host || told === `${phase} ${wanted}`) return;
  told = `${phase} ${wanted}`;
  void host.set({ phase, wanted }).catch(() => undefined);
};

export function setMovies(next: MovieHost | null): void {
  host = next;
  told = '';
  tell();
}
/** who は、流している場所。いちばん厳しいものに合わせる */
export function holdMovies(who: string, phase: MoviePhase): void {
  phases.set(who, phase);
  tell();
}
export function wantMovies(on: boolean): void {
  wanted = on;
  tell();
}
/** 曲フォルダの映像を変えるか */
export const convertsMovies = (): boolean => host !== null && wanted;
