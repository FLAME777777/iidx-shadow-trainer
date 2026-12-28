import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { chartResolver, summarizePlays } from '../bms/bmsPlay';
import type { BmsPlay } from '../bms/bmsPlay';
import { importPlayFile } from '../bms/importPlays';
import { clearPlays, loadPlays, savePlays } from '../bms/playStore';
import { columnsOf, openSqlite } from '../bms/sqlite';
import { listTables } from '../bms/tableStore';

interface Db {
  exec(sql: string): void;
  prepare(sql: string): { run(...values: unknown[]): void };
  close(): void;
}
/** 本物の SQLite でファイルを作り、その中身を返す */
async function makeDb(fill: (db: Db) => void): Promise<Uint8Array> {
  const load = (name: string) => import(/* @vite-ignore */ name) as Promise<Record<string, never>>;
  const [sqlite, fs, os, path] = await Promise.all(['node:sqlite', 'node:fs', 'node:os', 'node:path'].map(load)) as unknown as [
    { DatabaseSync: new (file: string) => Db },
    { mkdtempSync(p: string): string; readFileSync(p: string): Uint8Array; rmSync(p: string, o: object): void },
    { tmpdir(): string },
    { join(...p: string[]): string },
  ];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bms-plays-'));
  try {
    const file = path.join(dir, 'x.db');
    const db = new sqlite.DatabaseSync(file);
    fill(db);
    db.close();
    return new Uint8Array(fs.readFileSync(file));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const SHA = (n: number) => n.toString(16).padStart(64, '0');
const MD5 = (n: number) => n.toString(16).padStart(32, '0');

describe('SQLite の読み取り', () => {
  it('複数ページ・長い行・負の数・小数・NULL・後から足した列を読む', async () => {
    const long = '譜面'.repeat(6000);
    const bytes = await makeDb((db) => {
      db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT, v INTEGER, r REAL, note TEXT)');
      db.exec('CREATE INDEX i ON t(name)');
      db.exec('BEGIN');
      const insert = db.prepare('INSERT INTO t (id, name, v, r, note) VALUES (?, ?, ?, ?, ?)');
      for (let i = 1; i <= 5000; i++) insert.run(i * 3, `n${i}`, i % 2 ? -i * 100_000 : i * 5_000_000_000, i / 8, i === 777 ? long : null);
      db.exec('COMMIT');
      db.exec('ALTER TABLE t ADD COLUMN extra TEXT');
    });
    const rows = [...openSqlite(bytes).rows('t', ['id', 'name', 'v', 'r', 'note', 'extra', 'none'])];
    expect(rows).toHaveLength(5000);
    expect(rows[0]).toEqual({ id: 3, name: 'n1', v: -100_000, r: 0.125, note: null, extra: null, none: null });
    expect(rows[1].v).toBe(10_000_000_000);
    expect(rows[776].note).toBe(long);
    expect(rows.map((r) => r.id)).toEqual(Array.from({ length: 5000 }, (_, i) => (i + 1) * 3));
  });

  it('途中で切れたファイルや別の形式は、エラーにする', async () => {
    const bytes = await makeDb((db) => {
      db.exec('CREATE TABLE t (a TEXT)');
      db.exec('BEGIN');
      const insert = db.prepare('INSERT INTO t VALUES (?)');
      for (let i = 0; i < 500; i++) insert.run('x'.repeat(200));
      db.exec('COMMIT');
    });
    expect(() => [...openSqlite(bytes.subarray(0, 8192)).rows('t', ['a'])]).toThrow('壊れている');
    expect(() => openSqlite(new Uint8Array(200))).toThrow('SQLite');
  });

  it('列の名前の書き方の違いを読む', () => {
    expect(columnsOf(`CREATE TABLE "a" ([md5] TEXT NOT NULL,"x y" INTEGER DEFAULT (1,2), 'q' TEXT, z, PRIMARY KEY(md5, z))`).names)
      .toEqual(['md5', 'x y', 'q', 'z']);
  });
});

describe('プレイ記録の取り込み', () => {
  it('beatoraja のプレイごとの記録から、ゲージ・ランプ・オプションを読む', async () => {
    const bytes = await makeDb((db) => {
      db.exec('CREATE TABLE scoredatalog (sha256 TEXT, mode INTEGER, clear INTEGER, epg INTEGER, lpg INTEGER, egr INTEGER, lgr INTEGER, notes INTEGER, combo INTEGER, minbp INTEGER, option INTEGER, date INTEGER, gauge INTEGER)');
      const insert = db.prepare('INSERT INTO scoredatalog VALUES (?,0,?,?,?,?,?,1000,?,?,?,?,?)');
      insert.run(SHA(1), 1, 100, 50, 30, 20, 210, 88, 2, 1_700_000_000, 3);
      insert.run(SHA(1), 6, 400, 300, 100, 50, 900, 12, 1, 1_700_100_000, 3);
      insert.run('broken', 6, 1, 1, 1, 1, 1, 1, 1, 1_700_100_000, 3);
    });
    const { plays } = importPlayFile('scoredatalog.db', bytes);
    expect(plays).toHaveLength(2);
    expect(plays[0]).toMatchObject({ kind: 'play', lamp: 'FAILED', gauge: 'hard', option: 'random', bp: 88, exScore: 350, maxCombo: 210, playedAt: 1_700_000_000_000 });
    expect(plays[1]).toMatchObject({ lamp: 'HARD', gauge: 'hard', option: 'mirror', exScore: 1550 });
  });

  it('更新履歴は、ランプが上がった記録だけを使う', async () => {
    const bytes = await makeDb((db) => {
      db.exec('CREATE TABLE scorelog (sha256 TEXT, mode INTEGER, clear INTEGER, oldclear INTEGER, score INTEGER, combo INTEGER, minbp INTEGER, date INTEGER)');
      const insert = db.prepare('INSERT INTO scorelog VALUES (?,0,?,?,?,?,?,?)');
      insert.run(SHA(2), 4, 1, 900, 300, 40, 1_600_000_000);
      insert.run(SHA(2), 4, 4, 950, 300, 2_147_483_647, 1_600_100_000);
    });
    const { plays } = importPlayFile('scorelog.db', bytes);
    expect(plays.map((p) => [p.kind, p.lamp, p.playedAt])).toEqual([['update', 'EASY', 1_600_000_000_000]]);
  });

  it('LR2 の記録は、最高記録として読む', async () => {
    const bytes = await makeDb((db) => {
      db.exec('CREATE TABLE score (hash TEXT, clear INTEGER, perfect INTEGER, great INTEGER, totalnotes INTEGER, maxcombo INTEGER, minbp INTEGER, playcount INTEGER, clearcount INTEGER)');
      db.prepare('INSERT INTO score VALUES (?,4,700,200,1000,500,20,9,3)').run(MD5(5).toUpperCase());
    });
    expect(importPlayFile('me.db', bytes).plays).toMatchObject([
      { source: 'lr2', kind: 'best', md5: MD5(5), lamp: 'HARD', exScore: 1600, playedAt: null, playCount: 9, clearCount: 3 },
    ]);
  });

  it('曲データベースは7鍵だけを読み、関係のないファイルは断る', async () => {
    const songs = await makeDb((db) => {
      db.exec('CREATE TABLE song (md5 TEXT, sha256 TEXT, title TEXT, subtitle TEXT, artist TEXT, level INTEGER, mode INTEGER)');
      const insert = db.prepare('INSERT INTO song VALUES (?,?,?,?,?,12,?)');
      insert.run(MD5(1), SHA(1), 'A', '[ANOTHER]', 'x', 7);
      insert.run(MD5(2), SHA(2), 'B', '', 'x', 14);
    });
    expect(importPlayFile('songdata.db', songs).charts).toEqual([{ md5: MD5(1), sha256: SHA(1), title: 'A [ANOTHER]', artist: 'x', level: '12' }]);
    const other = await makeDb((db) => db.exec('CREATE TABLE cookies (a TEXT)'));
    expect(() => importPlayFile('x.db', other)).toThrow('ではありません');
  });
});

const play = (over: Partial<BmsPlay>): BmsPlay => ({
  id: 'p', source: 'beatoraja', kind: 'play', md5: null, sha256: SHA(1), playedAt: 1000, gauge: 'hard', lamp: 'FAILED',
  bp: 50, exScore: 100, notes: 1000, maxCombo: 10, playCount: null, clearCount: null, option: 'regular', ...over,
});

describe('譜面ごとのまとめと保存', () => {
  beforeEach(clearPlays);

  it('md5 と sha256 のどちらの記録も、同じ譜面にまとめる', () => {
    const keyOf = chartResolver([{ md5: MD5(1), sha256: SHA(1) }]);
    const histories = summarizePlays(
      [
        play({ id: 'a', playedAt: 1000, lamp: 'HARD', bp: 9, option: 'random' }),
        play({ id: 'b', playedAt: 5000, lamp: 'FAILED', bp: 80, option: 'mirror' }),
        play({ id: 'c', kind: 'best', source: 'lr2', md5: MD5(1), sha256: null, playedAt: null, lamp: 'EASY', playCount: 12, option: null }),
      ],
      keyOf
    );
    expect([...histories.keys()]).toEqual([MD5(1)]);
    // 後で失敗しても、達成したランプは残る
    expect(histories.get(MD5(1))).toMatchObject({
      best: { lamp: 'HARD', achievedAt: 1000 }, bestBp: 9, playCount: 12, lastPlayedAt: 5000, lastOption: 'mirror',
    });
  });

  it('同じ記録を取り込み直しても増えず、最高記録は下がらない', async () => {
    const best = play({ id: 'best', kind: 'best', lamp: 'HARD', bp: 10, exScore: 1500, playCount: 5 });
    expect(await savePlays([best, play({ id: 'x' })])).toEqual({ added: 2 });
    expect(await savePlays([{ ...best, lamp: 'EASY', bp: 30, exScore: 1600, playCount: 2 }, play({ id: 'x' })])).toEqual({ added: 0 });
    const saved = (await loadPlays()).find((p) => p.id === 'best');
    expect(saved).toMatchObject({ lamp: 'HARD', bp: 10, exScore: 1600, playCount: 5 });
  });

  it('難易度表だけの古い保存領域を、消さずに引き継ぐ', async () => {
    const { deleteDb, createV1 } = {
      deleteDb: () => new Promise((r) => { indexedDB.deleteDatabase('iidx-shadow-trainer-bms-v1').onsuccess = r; }),
      createV1: () => new Promise<void>((r) => {
        const req = indexedDB.open('iidx-shadow-trainer-bms-v1', 1);
        req.onupgradeneeded = () => {
          req.result.createObjectStore('tables', { keyPath: 'source' }).put({ source: 'https://example.com/', name: '前からの表' });
          req.result.createObjectStore('meta');
        };
        req.onsuccess = () => { req.result.close(); r(); };
      }),
    };
    await deleteDb();
    await createV1();
    expect((await listTables()).map((t) => t.name)).toEqual(['前からの表']);
    await savePlays([play({})]);
    expect(await loadPlays()).toHaveLength(1);
  });
});
