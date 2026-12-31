import { ArenaRoom } from './room';
import type { ClientMessage, ServerMessage } from './protocol';
import { versionsText } from './protocol';

export const MAX_ROOMS = 200;
/** 読み間違えやすい文字（0/O、1/I/L）は使わない */
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;
/** 1人が1秒に送れる回数。途中経過は毎秒2回なので、普通に遊ぶ分には届かない */
const MESSAGES_PER_SEC = 30;

export interface Connection {
  receive: (text: string) => void;
  close: () => void;
}

/** 部屋の一覧。通信の種類によらない部分だけを持つ */
export class ArenaLobby {
  private rooms = new Map<string, ArenaRoom>();
  private readonly now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  get roomCount(): number {
    return this.rooms.size;
  }

  private newCode(): string {
    for (;;) {
      const code = Array.from(crypto.getRandomValues(new Uint8Array(CODE_LENGTH)), (b) => LETTERS[b % LETTERS.length]).join('');
      if (!this.rooms.has(code)) return code;
    }
  }

  /** 入室できなければ、理由を例外で返す */
  connect(query: URLSearchParams, send: (message: ServerMessage) => void): Connection {
    if (query.get('versions') !== versionsText) throw new Error('アプリとサーバーの版が違います');
    const wanted = query.get('room') ?? '';
    let room = this.rooms.get(wanted);
    if (!room) {
      if (wanted !== '') throw new Error('その部屋はありません');
      if (this.rooms.size >= MAX_ROOMS) throw new Error('部屋がいっぱいです');
      room = new ArenaRoom(this.newCode(), { now: this.now });
    }
    const id = crypto.randomUUID();
    room.join(id, query.get('name') ?? '', send);
    this.rooms.set(room.code, room);

    const joined = room;
    let second = 0;
    let count = 0;
    return {
      receive: (text) => {
        const current = Math.floor(this.now() / 1000);
        if (current !== second) [second, count] = [current, 0];
        if (++count > MESSAGES_PER_SEC) return;
        let message: ClientMessage;
        try {
          message = JSON.parse(text) as ClientMessage;
        } catch {
          return;
        }
        joined.receive(id, message);
      },
      close: () => {
        joined.leave(id);
        if (joined.people === 0) this.rooms.delete(joined.code);
      },
    };
  }

  tick(): void {
    for (const room of this.rooms.values()) room.tick();
  }
}
