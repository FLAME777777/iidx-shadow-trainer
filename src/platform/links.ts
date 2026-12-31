/** 配布元のリンクから読んだもの */
export interface Fetched {
  /** 転送された後の場所 */
  url: string;
  type: string;
  bytes: Uint8Array<ArrayBuffer>;
}
export interface Unpacked {
  path: string;
  bytes: Uint8Array<ArrayBuffer>;
}

export interface LinkHost {
  fetch: (url: string, onProgress: (done: number, total: number | null) => void) => Promise<Fetched>;
  cancel: () => void;
  /** zip 以外の書庫を開く。できない端末では null */
  unpack: ((bytes: Uint8Array<ArrayBuffer>) => Promise<Unpacked[]>) | null;
}

const MAX_BYTES = 500 * 1024 * 1024;
let stop: AbortController | null = null;

/** ブラウザでは、配布元がほかのサイトからの読み込みを許しているときだけ読める */
const browserLinks: LinkHost = {
  fetch: async (url, onProgress) => {
    stop?.abort();
    const mine = (stop = new AbortController());
    let response: Response;
    try {
      response = await fetch(url, { signal: mine.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
    } catch {
      throw new Error(mine.signal.aborted ? '読み込みをやめました' : 'ブラウザからは、この配布元を直接読めません。配布ページを開いて保存し、「保存した書庫を開く」を使ってください（PC版なら直接読めることがあります）');
    }
    if (!response.ok) throw new Error(`配布元が HTTP ${response.status} を返しました`);
    const total = Number(response.headers.get('content-length')) || null;
    const parts: Uint8Array<ArrayBuffer>[] = [];
    let done = 0;
    const reader = response.body!.getReader();
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      parts.push(next.value);
      done += next.value.length;
      if (done > MAX_BYTES) {
        mine.abort();
        throw new Error('ファイルが大きすぎます（500MB まで）');
      }
      onProgress(done, total);
    }
    return { url: response.url, type: response.headers.get('content-type') ?? '', bytes: new Uint8Array(await new Blob(parts).arrayBuffer()) };
  },
  cancel: () => stop?.abort(),
  unpack: null,
};

let host: LinkHost = browserLinks;
export const links = (): LinkHost => host;
export function setLinks(next: LinkHost | null): void {
  host = next ?? browserLinks;
}
