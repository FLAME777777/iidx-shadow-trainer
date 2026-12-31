import type { ServerMessage } from './protocol';
import { checkSongList, framePart, partCount, partSize, readPart } from './songParts';
import type { SongList } from './songParts';

/** サーバー全体で、曲に使ってよいメモリ */
export class SongBudget {
  private used = 0;
  private readonly max: number;
  constructor(max = 1024 * 1024 * 1024) {
    this.max = max;
  }
  take(bytes: number): boolean {
    if (this.used + bytes > this.max) return false;
    this.used += bytes;
    return true;
  }
  free(bytes: number): void {
    this.used -= bytes;
  }
}

type Send = (id: string, message: ServerMessage | Uint8Array) => void;

/**
 * 1曲分の中継。ほしい人が1つずつ取りに来て、まだない分だけを、選んだ人に頼む。
 * 選んだ人が送るのは1回だけ。次の譜面に変わると、受け取った中身は消える
 */
export class SongRelay {
  private transfer = 0;
  private provider: string | null = null;
  private asked = false;
  private refusal: string | null = null;
  private list: SongList | null = null;
  private bytes = 0;
  private parts: (Uint8Array | undefined)[] = [];
  private stored = 0;
  private receivers = new Set<string>();
  private waiting = new Map<number, Set<string>>();
  private readonly budget: SongBudget;
  private readonly send: Send;

  constructor(budget: SongBudget, send: Send) {
    this.budget = budget;
    this.send = send;
  }

  /** 譜面が決まった。provider は、その曲を持っている人 */
  open(provider: string): void {
    this.close();
    this.provider = provider;
  }

  close(): void {
    this.reset();
    this.provider = null;
    this.receivers.clear();
  }

  private reset(): void {
    if (this.list) this.budget.free(this.bytes);
    this.transfer++;
    this.asked = false;
    this.refusal = null;
    this.list = null;
    this.bytes = 0;
    this.parts = [];
    this.stored = 0;
    this.waiting.clear();
  }

  need(id: string): void {
    if (this.provider === null) return this.send(id, { type: 'song-refused', transfer: this.transfer, reason: '曲を選んだ人が部屋にいないので、受け取れません' });
    this.receivers.add(id);
    // 前に断られていたら、もう一度頼む
    if (this.refusal !== null) this.reset();
    if (this.list) return this.send(id, { type: 'song-info', transfer: this.transfer, files: this.list });
    if (this.asked) return;
    this.asked = true;
    this.send(this.provider, { type: 'song-ask', transfer: this.transfer });
  }

  offer(id: string, transfer: unknown, raw: unknown): void {
    if (id !== this.provider || transfer !== this.transfer || !this.asked || this.list) return;
    try {
      const { list, bytes } = checkSongList(raw);
      if (!this.budget.take(bytes)) throw new Error('中継サーバーの空きが足りません');
      this.list = list;
      this.bytes = bytes;
      this.parts = Array.from({ length: partCount(bytes) });
    } catch (e) {
      return this.refuse(e instanceof Error ? e.message : '曲を渡せません');
    }
    for (const to of this.receivers) this.send(to, { type: 'song-info', transfer: this.transfer, files: this.list });
  }

  refuseFrom(id: string, transfer: unknown, reason: unknown): void {
    if (id === this.provider && transfer === this.transfer) this.refuse(typeof reason === 'string' ? reason.slice(0, 200) : '曲を渡せません');
  }

  private refuse(reason: string): void {
    this.refusal = reason;
    for (const to of this.receivers) this.send(to, { type: 'song-refused', transfer: this.transfer, reason });
  }

  get(id: string, transfer: unknown, index: unknown): void {
    if (transfer !== this.transfer || !this.list || this.refusal !== null || !this.receivers.has(id)) return;
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= this.parts.length) return;
    const part = this.parts[index];
    if (part) return this.send(id, part);
    const waiting = this.waiting.get(index) ?? new Set();
    // 同じ人がもう一度頼むのは、届かなかったとき
    const again = waiting.has(id);
    waiting.add(id);
    this.waiting.set(index, waiting);
    if (waiting.size === 1 || again) this.send(this.provider!, { type: 'song-want', transfer: this.transfer, index });
  }

  /** 選んだ人から届いた1つ。頼んだものだけを受け取る */
  put(id: string, raw: Uint8Array): void {
    const part = readPart(raw);
    if (!part || id !== this.provider || part.transfer !== this.transfer) return;
    const waiting = this.waiting.get(part.index);
    if (!waiting || part.bytes.length !== partSize(this.bytes, part.index)) return;
    // 届いた入れ物は使い回されることがあるので、写しを持つ
    const kept = framePart(part.transfer, part.index, part.bytes);
    this.parts[part.index] = kept;
    this.stored++;
    this.waiting.delete(part.index);
    for (const to of waiting) this.send(to, kept);
  }

  left(id: string): void {
    this.receivers.delete(id);
    for (const waiting of this.waiting.values()) waiting.delete(id);
    if (id !== this.provider) return;
    // 全部預かっていれば、選んだ人がいなくなっても配れる
    if (this.list && this.stored === this.parts.length) return;
    this.refuse('曲を選んだ人が部屋を出たので、受け取れません');
    this.provider = null;
  }
}
