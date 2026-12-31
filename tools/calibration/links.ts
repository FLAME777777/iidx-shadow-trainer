/**
 * 難易度表の曲のリンクから何件かを選び、先頭だけを読んで、曲の書庫までたどれるかを数える。曲は落とさない。
 * 同じサイトへは2.5秒以上あけて、1つずつ読む。stellabms.xyz は読まない。
 * npx rolldown tools/calibration/links.ts --format esm --platform node -o node_modules/.links.mjs && node node_modules/.links.mjs <tables.json> <件数> <種>
 */
import fs from 'node:fs';
import { kindOf } from '../../src/engine/bms/archive';
import type { TableEntry } from '../../src/engine/bms/difficultyTable';
import { decodeBms } from '../../src/engine/bms/parseBms';
import { directUrl, driveQuestion, innerPages, isDrive, isOneSong, mustOpenByHand, pageLinks, rankLinks } from '../../src/engine/bms/songLink';
import { createRng } from '../../src/engine/prng';

const [, , file, count = '40', seed = '1'] = process.argv;
const tables = JSON.parse(fs.readFileSync(file, 'utf8')) as { entries: TableEntry[] }[];
const titles = new Map(tables.flatMap((t) => t.entries.map((e) => [e.url, e.title] as const)));
const urls = [...new Set(tables.flatMap((t) => t.entries.map((e) => e.url)))].filter((u) => u && !u.includes('stellabms'));
const rng = createRng(Number(seed));
const picked = urls.map((url) => ({ url, at: rng() })).sort((a, b) => a.at - b.at).slice(0, Number(count)).map((p) => p.url);

const busy = new Map<string, Promise<unknown>>();
async function top(url: string): Promise<{ status: number; url: string; kind: string; size: string | null; bytes: Uint8Array }> {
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

const ARCHIVES = ['zip', 'rar', '7z', 'lzh', 'bms'];
const totals = new Map<string, number>();
await Promise.all(picked.map(async (url) => {
  let result: string;
  let detail = '';
  if (mustOpenByHand(url)) result = '手作業の置き場所';
  else {
    const first = await top(directUrl(url));
    if (first.status === 200 && isDrive(url) && first.kind === 'html') result = driveQuestion(decodeBms(first.bytes)) ? 'Drive の確認のあと書庫' : 'Drive から読めない';
    else if (first.status !== 200) result = `読めない（${first.status || first.kind}）`;
    else if (ARCHIVES.includes(first.kind)) result = '書庫そのもの';
    else if (first.kind !== 'html') result = '書庫でないもの';
    else {
      let found = pageLinks(decodeBms(first.bytes), first.url);
      for (const inner of found.length === 0 ? innerPages(decodeBms(first.bytes), first.url) : []) {
        const page = await top(inner);
        if (page.kind === 'html') found = [...found, ...pageLinks(decodeBms(page.bytes), page.url)];
      }
      const ranked = rankLinks(found, titles.get(url)!, { oneSong: isOneSong(decodeBms(first.bytes), first.url, titles.get(url)!) });
      const sure = ranked.filter((r) => r.sure).slice(0, 3);
      if (ranked.length === 0) result = found.length > 0 ? 'ページ → 手作業の置き場所' : 'ページ → リンクなし';
      else if (sure.length === 0) result = 'ページ → 候補から選ぶ';
      else {
        result = 'ページ → 候補が読めない';
        for (const { link } of sure) {
          const next = await top(directUrl(link.url));
          detail += ` ${link.url} [${next.status || next.kind} ${next.size}]`;
          if (next.status === 200 && ARCHIVES.includes(next.kind)) result = 'ページ → 書庫';
          else if (next.status === 200 && isDrive(link.url) && driveQuestion(decodeBms(next.bytes))) result = 'ページ → Drive の確認のあと書庫';
          else continue;
          break;
        }
      }
    }
  }
  totals.set(result, (totals.get(result) ?? 0) + 1);
  console.log(`${result} | ${url} | ${detail}`);
}));
console.log([...totals].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}: ${n}`).join('\n'));
process.exit(0);
