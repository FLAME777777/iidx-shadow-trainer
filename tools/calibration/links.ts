/**
 * 難易度表の曲のリンクから何件かを選び、先頭だけを読んで、曲の書庫までたどれるかを数える。曲は落とさない。
 * たどる順番は、アプリ（src/tableSongs.ts）と同じ。書庫のリンク → BMS SEARCH に登録された配布先 → 配布ページ。消えていれば保存庫の控え。
 * 同じサイトへは2.5秒以上あけて、1つずつ読む。先に robots.txt を読み、自動の読み取りを断っているサイトは読まない。stellabms.xyz も読まない。
 * npx rolldown tools/calibration/links.ts --format esm --platform node -o node_modules/.links.mjs && node node_modules/.links.mjs <tables.json> <件数> <種>
 */
import fs from 'node:fs';
import { kindOf } from '../../src/engine/bms/archive';
import { findWork } from '../../src/engine/bms/bmsSearch';
import type { TableEntry } from '../../src/engine/bms/difficultyTable';
import { decodeBms } from '../../src/engine/bms/parseBms';
import { directUrl, driveQuestion, innerPages, isDrive, isOneSong, movedTo, mustOpenByHand, nextPages, pageLinks, rankLinks } from '../../src/engine/bms/songLink';
import { captureList, captureOf, isArchived, originalOf } from '../../src/engine/bms/webArchive';
import { createRng } from '../../src/engine/prng';

const [, , file, count = '40', seed = '1'] = process.argv;
const tables = JSON.parse(fs.readFileSync(file, 'utf8')) as { entries: TableEntry[] }[];
const urls = [...new Set(tables.flatMap((t) => t.entries.map((e) => e.url)))].filter((u) => u && !u.includes('stellabms'));
const rng = createRng(Number(seed));
const picked = urls.map((url) => ({ url, at: rng() })).sort((a, b) => a.at - b.at).slice(0, Number(count)).map((p) => p.url);

/** robots.txt が、すべてのロボットか AI に断っている場所は読まない。確かめられないときも読まない */
interface Rule { allow: boolean; path: string; named: boolean }
const rulesOf = new Map<string, Promise<Rule[] | null>>();
const mayRead = async (url: string): Promise<boolean> => {
  const { origin, pathname, search } = new URL(url);
  if (!rulesOf.has(origin)) {
    rulesOf.set(origin, (async () => {
      try {
        const r = await fetch(`${origin}/robots.txt`, { signal: AbortSignal.timeout(12_000), headers: { 'user-agent': 'bms-link-reader/1.0' } });
        if (!r.ok) return r.status >= 400 && r.status < 500 ? [] : null;
        const mine: Rule[] = [];
        let agents: string[] = [];
        let inRules = false;
        for (const line of (await r.text()).split(/\r?\n/)) {
          const [, name, value] = /^\s*(user-agent|allow|disallow)\s*:\s*([^#]*?)\s*(?:#.*)?$/i.exec(line) ?? [];
          if (!name) continue;
          if (name.toLowerCase() === 'user-agent') {
            if (inRules) agents = [];
            inRules = false;
            agents.push(value);
          } else {
            inRules = true;
            if (value && agents.some((a) => a === '*' || /claude|anthropic/i.test(a))) {
              const named = agents.some((a) => /claude|anthropic/i.test(a));
              mine.push({ allow: name.toLowerCase() === 'allow', path: value, named });
            }
          }
        }
        return mine;
      } catch {
        return null;
      }
    })());
  }
  const rules = await rulesOf.get(origin)!;
  if (!rules) return false;
  const match = (named: boolean) => rules.filter((r) => r.named === named && new RegExp(`^${r.path.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replaceAll('*', '.*')}`).test(pathname + search)).sort((x, y) => y.path.length - x.path.length || Number(y.allow) - Number(x.allow))[0];
  // 「全員は許可、AI は禁止」と書かれていることがある。どちらかが禁止なら読まない
  return [true, false].every((named) => match(named)?.allow ?? true);
};

const ARCHIVES = ['zip', 'rar', '7z', 'lzh', 'bms'];
const REFUSED = '自動の読み取りを断っているか、確かめられない';
const busy = new Map<string, Promise<unknown>>();
async function top(url: string): Promise<{ status: number; url: string; kind: string; size: string | null; bytes: Uint8Array }> {
  if (!(await mayRead(url))) return { status: 0, url, kind: REFUSED, size: null, bytes: new Uint8Array() };
  const { hostname } = new URL(url);
  const mine = (busy.get(hostname) ?? Promise.resolve()).then(async () => {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 12_000);
    try {
      const r = await fetch(url, { signal: stop.signal, headers: { 'user-agent': 'bms-link-reader/1.0' } });
      let bytes = new Uint8Array();
      const reader = r.body!.getReader();
      while (bytes.length < 400_000 && (bytes.length < 512 || kindOf(bytes.subarray(0, 4096)) === 'html')) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes = new Uint8Array([...bytes, ...value]);
      }
      return { status: r.status, url: r.url, kind: kindOf(bytes), size: r.headers.get('content-length'), bytes };
    } catch (e) {
      return { status: 0, url, kind: e instanceof Error ? ((e.cause as { code?: string } | undefined)?.code ?? e.name) : 'error', size: null, bytes: new Uint8Array() };
    } finally {
      clearTimeout(timer);
      stop.abort();
    }
  });
  busy.set(hostname, mine.then(() => new Promise((r) => setTimeout(r, 2500))));
  return mine;
}

const readText = async (url: string): Promise<string> => {
  const r = await top(url);
  if (r.status !== 200) throw new Error(String(r.status));
  return new TextDecoder().decode(r.bytes);
};
type Seen = { how: '書庫' | 'Drive の確認のあと書庫' | 'ページ' | '読めない' | '断る'; html: string; url: string };
/** アプリと同じく、消えていれば控えを探す */
async function see(url: string, kept = true): Promise<Seen> {
  const target = directUrl(url);
  const got = await top(target);
  const html = got.kind === 'html' ? decodeBms(got.bytes) : '';
  if (got.kind === REFUSED) return { how: '断る', html, url };
  if (got.status === 200 && ARCHIVES.includes(got.kind)) return { how: '書庫', html, url };
  if (got.status === 200 && isDrive(target)) return { how: driveQuestion(html) ? 'Drive の確認のあと書庫' : '読めない', html, url };
  if (got.status === 200 && html) return { how: 'ページ', html, url: originalOf(got.url) };
  if (kept && !isArchived(target) && (got.status === 404 || got.status === 410 || got.status === 0)) {
    const at = await readText(captureList(url)).then(captureOf, () => null);
    if (at) return { ...(await see(at, false)), url };
  }
  return { how: '読めない', html: '', url };
}
/** その書庫は、断っている場所にあるので、先頭も読まずに数える */
const unseen = (url: string): boolean => /\.(zip|rar|7z|lzh)([?#]|$)/i.test(url) || isDrive(url) || /dropbox/i.test(url);

async function reach(url: string, title: string, deep = true): Promise<string> {
  if (mustOpenByHand(url)) return '手作業の置き場所';
  const first = await see(url);
  if (first.how === '断る') return unseen(directUrl(url)) ? '書庫の場所は分かった（中は確かめていない）' : '確かめていない';
  if (first.how !== 'ページ') return first.how;
  let found = pageLinks(first.html, first.url);
  const more = async (pages: string[]) => {
    for (const inner of pages) {
      const page = await see(inner);
      if (page.how === 'ページ') found = [...found, ...pageLinks(page.html, page.url)];
    }
  };
  if (found.length === 0) await more(innerPages(first.html, first.url));
  const rank = () => rankLinks(found, title, { oneSong: isOneSong(first.html, first.url, title) });
  if (deep && !rank().some((r) => r.sure)) {
    const moved = movedTo(first.html, first.url);
    const home = moved ? await see(moved) : null;
    if (home?.how === 'ページ') {
      found = [...found, ...pageLinks(home.html, home.url)];
      if (!rank().some((r) => r.sure)) await more(nextPages(home.html, home.url, title));
    } else await more(nextPages(first.html, first.url, title));
  }
  const ranked = rank();
  const sure = ranked.filter((r) => r.sure).slice(0, 3);
  if (ranked.length === 0) return found.length > 0 ? '手作業の置き場所' : 'リンクなし';
  if (sure.length === 0) return '候補から選ぶ';
  let best = '読めない';
  for (const { link } of sure) {
    const next = await see(link.url);
    if (next.how === '書庫' || next.how.startsWith('Drive')) return next.how;
    if (next.how === '断る' && unseen(link.url)) best = '書庫の場所は分かった（中は確かめていない）';
  }
  return best;
}

const ORDER = ['書庫', 'Drive の確認のあと書庫', '書庫の場所は分かった（中は確かめていない）', '候補から選ぶ', '手作業の置き場所', '確かめていない', 'リンクなし', '読めない'];
const entries = new Map(tables.flatMap((t) => t.entries.map((e) => [e.url, e] as const)));
// 先に、断っている代表のサイトで、守れていることを確かめる
if (await mayRead('http://manbow.nothing.sh/event/event.cgi')) throw new Error('robots.txt の読み方が間違っている');
const totals = new Map<string, number>();
await Promise.all(picked.map(async (url) => {
  const entry = entries.get(url)!;
  const isFile = /\.(zip|rar|7z|lzh)([?#]|$)/i.test(url);
  const tried: string[] = [];
  const results: string[] = [];
  const attempt = async (u: string) => {
    const r = await reach(u, entry.title);
    tried.push(`${r}: ${u}`);
    results.push(r);
    return ORDER.indexOf(r) <= 2;
  };
  let ok = isFile && (await attempt(url));
  if (!ok) {
    const work = await findWork(entry, readText).catch(() => null);
    for (const d of work?.downloads.slice(0, 3) ?? []) if (!ok && d.url !== url) ok = await attempt(d.url);
  }
  if (!ok && !isFile) await attempt(url);
  const result = results.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))[0];
  totals.set(result, (totals.get(result) ?? 0) + 1);
  console.log(`${result} | ${entry.title} | ${tried.join(' → ')}`);
}));
console.log([...totals].sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0])).map(([k, n]) => `${k}: ${n}`).join('\n'));
process.exit(0);
