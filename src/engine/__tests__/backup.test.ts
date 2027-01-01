import { storageKey } from '../identity';
import { deleteEdit, listEdits, putEdit } from '../editStore';
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { createNativeStore } from '../../desktop/nativeStore';
import { setStore, storage } from '../../platform/storage';
import { exportBackup, importBackup } from '../backup';
import { getAll, putAll } from '../bms/bmsDb';
import { BMS_RADAR_AXES, BMS_RADAR_VERSION } from '../bms/bmsRadar';
import { loadAnalyses, loadCharts, loadPlays } from '../bms/playStore';
import { listTables, loadChoice, saveChoice } from '../bms/tableStore';
import { buildProfile } from '../ability/candidates';
import { generateChart } from '../generator';
import { loadMediaRows, putMediaRows } from '../mediaStore';
import { PlaySession } from '../playSession';
import { RUNS_FORMAT } from '../runArchive';
import { clearRuns, loadRuns, saveRun, toPlayHistory } from '../runStore';
import type { RunBundle } from '../runTypes';
import { DEFAULT_GENERATOR_CONFIG, DEFAULT_PLAY_SETTINGS, loadPlaySettings, loadSavedCharts, savePlaySettings } from '../share';

/** 新しい端末 */
const fresh = async () => {
  await clearRuns();
  indexedDB = new IDBFactory();
  setStore(createNativeStore({}, async () => undefined));
};
const key = (name: string) => `iidx-shadow-trainer:${name}`;

function play(seed: number, hit = 5): RunBundle {
  const out: RunBundle[] = [];
  const chart = generateChart({ ...DEFAULT_GENERATOR_CONFIG, measures: 8, seed });
  const s = new PlaySession(() => ({ settings: DEFAULT_PLAY_SETTINGS, rate: 1, gamepadId: 'pad', estimatedHz: 60, appVersion: 't' }), (b) => out.push(b));
  s.loadChart(chart, 'regular', 1, 'normal');
  s.resume(0);
  for (const n of chart.notes.filter((_, i) => i % hit !== 0)) s.input({ lane: n.l, kind: 'press', source: 'gamepad', chartMs: n.timeMs + 4, perfMs: n.timeMs, quantMs: 4 }, true);
  s.finish('end', chart.totalDurationMs, 0);
  return out[0];
}

const lampRow = { id: 'p1', source: 'beatoraja', kind: 'best', md5: 'a'.repeat(32), sha256: null, playedAt: 1, gauge: null, lamp: 'CLEAR', bp: 10, exScore: 500, notes: 400, maxCombo: 9, playCount: 3, clearCount: 1, option: null };

/** 能力の推定と、通しプレイの成績 */
const ability = async () => {
  const [plays, charts, analyses, tables] = await Promise.all([loadPlays(), loadCharts(), loadAnalyses(), listTables()]);
  return { ability: buildProfile({ plays, charts, analyses, tables, rivals: [], now: 1_800_000_000_000 }).ability, best: Math.max(...toPlayHistory(await loadRuns()).map((e) => e.exScore)) };
};
const songs = Array.from({ length: 40 }, (_, i) => ({ md5: i.toString(16).padStart(32, '0'), level: String(1 + (i % 10)), hard: i % 10 }));

async function fillWeb(): Promise<void> {
  for (const seed of [1, 2, 3]) await saveRun(play(seed));
  savePlaySettings({ ...DEFAULT_PLAY_SETTINGS, greenNumber: 300, lift: 77 });
  storage.setItem(key('keyboard-mapping-v1'), '{"always":true}');
  storage.setItem(key('bms-favorites'), '["x","y"]');
  storage.setItem(key('saved-charts-v1'), JSON.stringify([{ id: 's1', title: '控え', comment: '', createdAt: '2026-01-01', config: DEFAULT_GENERATOR_CONFIG }]));
  storage.setItem(key('tournament-draws'), '{"t":3}');
  await putAll('plays', [lampRow, ...songs.map(({ md5, hard }, i) => ({ ...lampRow, id: md5, md5, lamp: hard < 6 ? 'HARD' : 'FAILED', gauge: 'hard', kind: 'play', playedAt: 1_799_000_000_000 + i }))]);
  await putAll('charts', songs.map(({ md5, level }) => ({ md5, sha256: '', title: md5, artist: '', level })));
  await putAll('analyses', songs.map(({ md5, hard }) => ({ md5, version: BMS_RADAR_VERSION, radar: Object.fromEntries(BMS_RADAR_AXES.map((a, k) => [a, hard * 8 + k])), noteCount: 1000, speed: { minBpm: 150, maxBpm: 150, changes: 0, stops: 0 } })));
  await putAll('tables', [{ source: 'file:t', name: '発狂', symbol: '★', levels: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'], fetchedAt: 0, entries: songs.map(({ md5, level }) => ({ level, title: md5, artist: '', md5, sha256: '', url: '', urlDiff: '' })) }]);
  await saveChoice(['https://example.com/t']);
  await putMediaRows('covers', [{ slot: 'sudden', kind: 'image', name: 'c.png', blob: new Blob([Uint8Array.from({ length: 70_000 }, (_, i) => i % 256)], { type: 'image/png' }) }]);
  await putMediaRows('sounds', [{ slot: 'key', name: 'k.wav', blob: new Blob(['音']) }]);
}

beforeEach(fresh);

describe('Web版からPC版への引き継ぎ', () => {
  it('記録の件数・自己ベスト・設定・画像・音がすべて一致し、2回読んでも増えない', async () => {
    await fillWeb();
    const text = await (await exportBackup()).text();
    const before = { runs: await loadRuns(), stats: await ability(), settings: loadPlaySettings(), charts: loadSavedCharts(), plays: await getAll('plays') };
    expect(before.stats.best).toBeGreaterThan(0);
    const measured = JSON.stringify(before.stats.ability);
    await fresh();
    expect(JSON.stringify((await ability()).ability)).not.toBe(measured);
    for (const added of [3, 0]) {
      const report = await importBackup(text);
      expect(report).toMatchObject({ added, skipped: 3 - added, rejected: 0 });
      expect(loadPlaySettings().greenNumber).toBe(added ? DEFAULT_PLAY_SETTINGS.greenNumber : 300);
      await report.replaceSettings!();
      expect({ runs: await loadRuns(), stats: await ability(), settings: loadPlaySettings(), charts: loadSavedCharts(), plays: await getAll('plays') }).toEqual(before);
      expect([storage.getItem(key('keyboard-mapping-v1')), storage.getItem(key('bms-favorites')), await loadChoice()]).toEqual(['{"always":true}', '["x","y"]', ['https://example.com/t']]);
      const [cover] = await loadMediaRows('covers');
      expect([cover.name, cover.blob.type, new Uint8Array(await cover.blob.arrayBuffer()).at(-1)]).toEqual(['c.png', 'image/png', 69_999 % 256]);
      expect((await loadMediaRows('sounds')).length).toBe(1);
    }
  });

  it('今ある記録とお気に入りは残し、設定は返事があるまで変えない', async () => {
    await fillWeb();
    const text = await (await exportBackup()).text();
    await fresh();
    await saveRun(play(9));
    savePlaySettings({ ...DEFAULT_PLAY_SETTINGS, greenNumber: 250 });
    storage.setItem(key('bms-favorites'), '["y","z"]');
    storage.setItem(key('tournament-draws'), '{"t":5,"u":1}');
    await putAll('plays', [{ ...lampRow, lamp: 'HARD', exScore: 400 }]);
    await importBackup(text);
    expect(await loadRuns()).toHaveLength(4);
    expect(loadPlaySettings().greenNumber).toBe(250);
    expect(new Set(JSON.parse(storage.getItem(key('bms-favorites'))!))).toEqual(new Set(['x', 'y', 'z']));
    expect(JSON.parse(storage.getItem(key('tournament-draws'))!)).toEqual({ t: 5, u: 1 });
    expect(await getAll('plays')).toContainEqual(expect.objectContaining({ id: 'p1', lamp: 'HARD', exScore: 500 }));
    expect(await loadMediaRows('covers')).toEqual([]);
  });

  it('作った譜面は後に直したほうを残し、段位の成績は両方のよいほうを残す', async () => {
    const edit = { id: 'e1', base: 'b'.repeat(32), baseTitle: '元', title: '自作', artist: '', level: '5', text: '#TITLE 自作', updatedAt: 10 };
    const record = { passed: true, passedAt: 5, bestEx: 100, maxEx: 200, minBp: 9, trophies: [], plays: 3, lastAt: 5 };
    const key = storageKey('course-records-v1');
    await putEdit(edit);
    await putEdit({ ...edit, id: 'e2', title: '古いほう' });
    storage.setItem(key, JSON.stringify({ c: record }));
    const text = await (await exportBackup()).text();
    storage.setItem(key, JSON.stringify({ c: { ...record, passed: false, passedAt: null, bestEx: 150, plays: 1, lastAt: 9 }, d: record }));
    await deleteEdit('e1');
    await putEdit({ ...edit, id: 'e2', title: '新しいほう', updatedAt: 20 });
    expect((await importBackup(text)).rejected).toBe(0);
    expect((await listEdits()).map((e) => e.title)).toEqual(['自作', '新しいほう']);
    expect(JSON.parse(storage.getItem(key)!)).toEqual({ c: { ...record, bestEx: 150, lastAt: 9 }, d: record });
  });
  it('壊れた行は飛ばして数え、残りを入れる', async () => {
    await fillWeb();
    const lines = (await (await exportBackup()).text()).split('\n');
    const last = lines.findLastIndex((l) => l.startsWith('{"type":"run"'));
    lines[last] = lines[last].slice(0, 200);
    lines.splice(1, 0, '{"type":"row","store":"plays","row":{"id":5}}', '{"type":"row","store":"runs","row":{}}', '{"type":"setting","name":"ほか","value":"x"}', 'こわれ');
    await fresh();
    expect(await importBackup(lines.join('\n'))).toMatchObject({ added: 2, rejected: 5 });
  });

  it('前の形式（記録だけ）も読め、新しすぎる版は断る', async () => {
    await saveRun(play(1));
    const [, ...runs] = (await (await exportBackup()).text()).split('\n');
    await fresh();
    const old = [JSON.stringify({ format: RUNS_FORMAT, version: 1 }), ...runs].join('\n');
    expect(await importBackup(old)).toEqual({ added: 1, skipped: 0, rejected: 0, replaceSettings: null });
    await expect(importBackup('{"format":"iidx-shadow-trainer/backup","version":2}')).rejects.toThrow(/新しい版/);
  });
});

describe('PC版の設定の保存', () => {
  it('続けて変えても順に書き、書けなかった分は次に送り直す', async () => {
    const file: Record<string, string | null> = {};
    let fail = true;
    let writes = 0;
    const store = createNativeStore({ a: '1' }, async (changes) => {
      writes++;
      await new Promise((r) => setTimeout(r));
      if (fail) {
        fail = false;
        throw new Error('使用中');
      }
      Object.assign(file, changes);
    });
    for (let i = 0; i < 50; i++) store.setItem('緑数字', String(300 + i));
    store.setItem('a', '1');
    store.removeItem('a');
    expect([store.getItem('緑数字'), store.getItem('a')]).toEqual(['349', null]);
    await store.settled();
    expect(file).toEqual({ 緑数字: '349', a: null });
    expect(writes).toBe(2);
  });
});
