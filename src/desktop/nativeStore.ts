import type { KeyValueStore } from '../platform/storage';

type Changes = Record<string, string | null>;

/** 読むのは手元の写しから。書くのは1つずつ順に送り、待っている間の変更はまとめる */
export function createNativeStore(loaded: Readonly<Record<string, string>>, save: (changes: Changes) => Promise<void>): KeyValueStore & { settled: () => Promise<void> } {
  const values = new Map(Object.entries(loaded));
  let changes: Changes = {};
  let writing: Promise<void> | null = null;
  const write = async () => {
    while (Object.keys(changes).length > 0) {
      const next = changes;
      changes = {};
      // 書けなかった分は、後の変更と一緒にもう一度送る
      await save(next).catch(() => {
        changes = { ...next, ...changes };
        return new Promise((r) => setTimeout(r, 1000));
      });
    }
    writing = null;
  };
  const change = (key: string, value: string | null) => {
    changes[key] = value;
    writing ??= Promise.resolve().then(write);
  };
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      if (values.get(key) === value) return;
      values.set(key, value);
      change(key, value);
    },
    removeItem: (key) => {
      if (values.delete(key)) change(key, null);
    },
    settled: async () => {
      while (writing) await writing;
    },
  };
}
