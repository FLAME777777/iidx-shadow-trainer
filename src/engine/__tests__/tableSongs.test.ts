import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bmsSongs, setFolderSongs } from '../../bmsSongs';
import { setLinks } from '../../platform/links';
import { setStore } from '../../platform/storage';
import { openLink, removeSongs, setLinkLimitGb, storedSongs } from '../../storedSongs';
import { mediaOf } from '../../songMedia';
import { setMovies } from '../../platform/movies';
import { answerFetch, cancelFetch, fetchEntry, keyOf, sourcesOf, tableFetches } from '../../tableSongs';
import type { DifficultyTable, TableEntry } from '../bms/difficultyTable';
import { md5 } from '../bms/md5';
import { readStored } from '../bms/songStore';
import { originalOf } from '../bms/webArchive';
import { directUrl, driveQuestion, innerPages, isOneSong, linkLabel, movedTo, pageLinks, rankLinks, songTitle } from '../bms/songLink';

vi.mock('../bms/library', () => ({ requestLibrary: () => Promise.resolve() }));
let tables: DifficultyTable[] = [];
vi.mock('../bms/tableStore', () => ({ listTables: () => Promise.resolve(tables) }));

const text = (s: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(s);
const chart = (title: string, wav = 'k.wav') => text(`#TITLE ${title}\n#ARTIST X\n#PLAYLEVEL 5\n#BPM 150\n#WAV01 ${wav}\n#00111:01000100\n#00118:00010001\n`);
const entryOf = (title: string, bytes: Uint8Array<ArrayBuffer>, url = '', urlDiff = ''): TableEntry => ({ level: '1', title, artist: 'X', md5: md5(bytes), sha256: '', url, urlDiff });
const table = (...entries: TableEntry[]): DifficultyTable => ({ name: 'T', symbol: '*', source: 'http://t.example/', levels: ['1'], entries, fetchedAt: 0 }) as never;

/** 自作の配布元。Rar! で始まる中身を「書庫」とみなし、名前で中のファイルを引く */
type Files = Record<string, Uint8Array<ArrayBuffer>>;
let site: Record<string, string | Files>;
let asked: string[] = [];
let hang: ((e: Error) => void) | null = null;
const host = {
  open: () => Promise.resolve(),
    cancel: () => hang?.(new Error('読み込みをやめました')),
  fetch: async (url: string, onProgress: (done: number, total: number | null) => void) => {
    asked.push(url);
    if (url.endsWith('/slow.rar')) {
      onProgress(50, 200);
      await new Promise((_, reject) => (hang = reject));
    }
    const got = site[url];
    if (url.endsWith('/403')) throw new Error('配布元が HTTP 403 を返しました');
    if (got === undefined) throw new Error('配布元が HTTP 404 を返しました');
    onProgress(1, 1);
    return { url, type: '', bytes: text(typeof got === 'string' ? got : `Rar!${url}`) };
  },
  unpack: (bytes: Uint8Array<ArrayBuffer>) => Promise.resolve(Object.entries(site[new TextDecoder().decode(bytes).slice(4)] as Files).map(([path, b]) => ({ path, bytes: b }))),
};
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(ok()).toBe(true);
};
const S = 'http://s.example/';
/** 探す手がかりを聞いた先（BMS SEARCH と保存庫の一覧）を除いた、配布元への読み込み */
const fetched = () => asked.filter((u) => !/^https:\/\/(api\.bmssearch\.net|web\.archive\.org\/cdx)\//.test(u));
const oto = text('oto');

describe('難易度表の曲を、持っていなくても選べる', () => {
  beforeEach(async () => {
    const kept = new Map<string, string>();
    setStore({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v), removeItem: (k) => void kept.delete(k) });
    await removeSongs(storedSongs.get().map((s) => s.id));
    setFolderSongs(new Map());
    tableFetches.set(new Map());
    setLinks(host);
    [site, asked, tables, hang] = [{}, [], [], null];
  });

  it('書庫のリンクから取り、同じ譜面を選び直しても取り直さない。同時に頼んでも1回', async () => {
    const a = chart('Aria [ANOTHER]');
    const e = entryOf('Aria [ANOTHER]', a, `${S}a.rar`);
    site[e.url] = { 'x/a.bms': a, 'x/k.ogg': oto };
    const [one, two] = await Promise.all([fetchEntry(e), fetchEntry(e)]);
    expect([one.md5, two.md5]).toEqual([e.md5, e.md5]);
    await fetchEntry(e);
    expect(asked).toEqual([e.url]);
    expect(bmsSongs.get().has(e.md5)).toBe(true);
    expect(tableFetches.get().size).toBe(0);
  });

  it('配布ページなら、曲名の合う書庫を選び、だめなら次を試す。中身は番号で確かめる', async () => {
    const a = chart('Aria');
    const e = entryOf('Aria', a, `${S}page`);
    site[e.url] = `<html><a href="other.rar">Other</a><a href="x.rar">X</a><a href="y.rar">Y</a><h2>Aria</h2><a href="aria_dead.rar">DL</a><a href="aria_bga.rar">BGA</a><a href="aria2.rar">DL2</a>`;
    site[`${S}aria2.rar`] = { 'a.bms': a, 'k.ogg': oto };
    site[`${S}other.rar`] = { 'o.bms': chart('Other'), 'k.ogg': oto };
    await fetchEntry(e);
    expect(fetched()).toEqual([e.url, `${S}aria_dead.rar`, `${S}aria2.rar`]);
  });

  const many = (n: number, word = 'song') => '<html>' + Array.from({ length: n }, (_, i) => `<a href="${i + 1}.rar">${word}${i + 1}</a>`).join('');

  it('どれか分からないページでは、並び順に6つまで自動で試し、番号の合うものを使う', async () => {
    const a = chart('Aria');
    const e = entryOf('Aria', a, `${S}page`);
    site[e.url] = many(8);
    site[`${S}1.rar`] = { 'b.bms': chart('Other'), 'k.ogg': oto };
    site[`${S}3.rar`] = { 'a.bms': a, 'k.ogg': oto };
    expect((await fetchEntry(e)).md5).toBe(e.md5);
    expect(fetched()).toEqual([e.url, `${S}1.rar`, `${S}2.rar`, `${S}3.rar`]);
    expect([...bmsSongs.get().values()].map((s) => s.title)).toEqual(['Aria']);
  });

  it('自動で試してだめなら、残りから選んでもらう。映像だけらしい書庫は、自動では落とさない', async () => {
    const a = chart('Aria');
    const e = entryOf('Aria', a, `${S}page`);
    site[e.url] = `${many(8)}<a href="9.rar">BGA</a>`;
    site[`${S}8.rar`] = { 'a.bms': a, 'k.ogg': oto };
    const job = fetchEntry(e);
    await until(() => tableFetches.get().get(keyOf(e))?.state === 'choose');
    expect(fetched()).toEqual([e.url, ...[1, 2, 3, 4, 5, 6].map((n) => `${S}${n}.rar`)]);
    const { links } = tableFetches.get().get(keyOf(e))!;
    expect(links.map((l) => l.url)).toEqual([`${S}7.rar`, `${S}8.rar`, `${S}9.rar`]);
    answerFetch(keyOf(e), links[1]);
    expect((await job).md5).toBe(e.md5);
  });

  it('断られた・リンクのないページなら、同じ曲名のほかの行のリンクを試す。断られた所の控えは探さない', async () => {
    const a = chart('Aria [A]');
    const [refused, empty] = [entryOf('Aria [A]', a, `${S}403`), entryOf('Aria [A]', a, `${S}empty`)];
    const other = entryOf('Aria [B]', chart('Aria [B]'), `${S}b.rar`);
    site[`${S}empty`] = '<html>準備中';
    site[`${S}b.rar`] = { 'a.bms': a, 'k.ogg': oto };
    for (const e of [refused, empty]) {
      tables = [table(e, other)];
      expect((await fetchEntry(e)).md5).toBe(e.md5);
      await removeSongs(storedSongs.get().map((s) => s.id));
    }
    expect(asked.some((u) => u.startsWith('https://web.archive.org/') && u.includes('403'))).toBe(false);
  });

  it('ボタンや、先頭の h を抜いた文字のリンクも拾い、別のサイトの「ダウンロード」のページへも1段だけ進む', async () => {
    const html = `<button onclick="location.href='a.rar'">DL</button> ttp://x.example/b.zip <area href="c.lzh">`;
    expect(pageLinks(html, S).map((l) => l.url).sort()).toEqual([`${S}a.rar`, `${S}c.lzh`, 'http://x.example/b.zip']);
    const a = chart('Aria');
    const e = entryOf('Aria', a, `${S}page`);
    site[e.url] = '<html><a href="https://twitter.com/x">Aria</a><a href="http://z.example/aria">Download</a>';
    site['http://z.example/aria'] = '<html><a href="a.rar">Aria</a>';
    site['http://z.example/a.rar'] = { 'a.bms': a, 'k.ogg': oto };
    expect((await fetchEntry(e)).md5).toBe(e.md5);
    expect(fetched()).toEqual([e.url, 'http://z.example/aria', 'http://z.example/a.rar']);
  });

  it('差分は、元の曲と合わせる。同じ曲の2つ目の差分では、元の曲を取り直さない', async () => {
    const [base, d1, d2] = [chart('Aria'), chart('Aria [D1]'), chart('Aria [D2]')];
    const [e1, e2] = [entryOf('Aria [D1]', d1, `${S}a.rar`, `${S}d1.rar`), entryOf('Aria [D2]', d2, `${S}a.rar`, `${S}d2.rar`)];
    Object.assign(site, { [`${S}a.rar`]: { 'x/a.bms': base, 'x/k.ogg': oto }, [`${S}d1.rar`]: { 'd1.bms': d1 }, [`${S}d2.rar`]: { 'd2.bms': d2 } });
    await fetchEntry(e1);
    await fetchEntry(e2);
    expect(asked.sort()).toEqual([`${S}a.rar`, `${S}d1.rar`, `${S}d2.rar`]);
    expect(storedSongs.get().map((s) => s.charts.length)).toEqual([3]);
  });

  it('差分が手に入らなければ、同じ曲の別の形式まで落とさない。曲だけは一覧に入れて知らせる', async () => {
    const e = entryOf('Aria [D]', chart('Aria [D]'), `${S}page`, `${S}none.rar`);
    site[e.url] = '<html><a href="aria_ogg.rar">ogg</a><a href="aria_wav.rar">wav</a>';
    site[`${S}aria_ogg.rar`] = site[`${S}aria_wav.rar`] = { 'a.bms': chart('Aria'), 'k.ogg': oto };
    await expect(fetchEntry(e)).rejects.toThrow('表と同じ譜面が入っていません');
    expect(fetched()).not.toContain(`${S}aria_wav.rar`);
    expect([...bmsSongs.get().values()].map((s) => s.title)).toEqual(['Aria']);
  });

  it('リンクのない譜面は、同じ譜面・同じ曲名の、ほかの行のリンクを使う', () => {
    const a = chart('Aria [A]');
    const bare = entryOf('Aria [A]', a);
    const other = entryOf('Aria [B]', chart('Aria [B]'), `${S}b.rar`, `${S}bd.rar`);
    expect(sourcesOf(bare, [table(bare, other)])).toEqual({ base: [`${S}b.rar`], diff: [], spare: [] });
    const same = { ...bare, url: `${S}a.rar`, urlDiff: `${S}ad.rar` };
    expect(sourcesOf(bare, [table(bare, other), table(same)])).toEqual({ base: [`${S}a.rar`], diff: [`${S}ad.rar`], spare: [`${S}b.rar`] });
  });

  it('失敗は理由と開く先を残し、やり直せる。違う版の譜面しかなければ、そう知らせる', async () => {
    const a = chart('Aria');
    const e = entryOf('Aria', a, `${S}a.rar`);
    await expect(fetchEntry(e)).rejects.toThrow('リンクが切れています');
    expect(tableFetches.get().get(keyOf(e))).toMatchObject({ state: 'failed', links: [{ url: e.url }] });
    site[e.url] = { 'a.bms': chart('Aria', 'z.wav'), 'k.ogg': oto };
    await expect(fetchEntry(e)).rejects.toThrow('表と同じ譜面が入っていません');
    site[e.url] = { 'a.bms': a, 'k.ogg': oto };
    expect((await fetchEntry(e)).md5).toBe(e.md5);
    await expect(fetchEntry(entryOf('None', chart('None')))).rejects.toThrow('難易度表に入手先がなく');
    await expect(fetchEntry(entryOf('M', chart('M'), 'https://mega.nz/file/x'))).rejects.toThrow('直接読めません');
  });

  it('進み具合が見え、やめたらすぐ頼み直せる。待っていた次の曲は続く', async () => {
    const [a, b] = [chart('Aria'), chart('Bell')];
    const [slow, next] = [entryOf('Aria', a, `${S}slow.rar`), entryOf('Bell', b, `${S}b.rar`)];
    site[next.url] = { 'b.bms': b, 'k.ogg': oto };
    const first = fetchEntry(slow).catch((e: Error) => e.message);
    const second = fetchEntry(next);
    await until(() => tableFetches.get().get(keyOf(slow))?.done === 50);
    expect(tableFetches.get().get(keyOf(next))?.state).toBe('waiting');
    cancelFetch(keyOf(slow));
    const again = fetchEntry(slow).catch((e: Error) => e.message);
    expect(await first).toBe('読み込みをやめました');
    expect((await second).md5).toBe(next.md5);
    await until(() => tableFetches.get().get(keyOf(slow))?.done === 50);
    cancelFetch(keyOf(slow));
    await again;
  });

  it('Google Drive の「調べられない」という確認は、利用者が決めるまで進まない', async () => {
    const a = chart('Aria');
    const e = entryOf('Aria', a, 'https://drive.google.com/file/d/ID/view');
    const next = 'https://drive.usercontent.google.com/download?id=ID&confirm=t';
    site[directUrl(e.url)] = `<html><span class="uc-name-size"><a>a.zip</a> (344M)</span><form id="download-form" action="https://drive.usercontent.google.com/download" method="get"><input type="hidden" name="id" value="ID"><input type="hidden" name="confirm" value="t"></form>`;
    site[next] = { 'a.bms': a, 'k.ogg': oto };
    const refused = fetchEntry(e).catch((x: Error) => x.message);
    await until(() => tableFetches.get().get(keyOf(e))?.state === 'drive');
    expect(tableFetches.get().get(keyOf(e))!.text).toContain('344M');
    cancelFetch(keyOf(e));
    expect(await refused).toBe('読み込みをやめました');
    expect(asked).not.toContain(next);
    const job = fetchEntry(e);
    await until(() => tableFetches.get().get(keyOf(e))?.state === 'drive');
    answerFetch(keyOf(e), 'yes');
    expect((await job).md5).toBe(e.md5);
  });

  it('消えた差分は、読めていたときの控えから取る。差分の場所が作者の難易度表なら、その中の書庫まで進む', async () => {
    const [base, d] = [chart('Aria'), chart('Aria [D]')];
    const e = entryOf('Aria [D]', d, `${S}a.rar`, 'http://gone.example/list.html');
    const kept = (url: string, body: string | Files) => {
      site[`https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(url)}&output=json&fl=timestamp,original,mimetype&filter=statuscode:200&limit=-3`] = JSON.stringify([['timestamp', 'original', 'mimetype'], ['20200101000000', url, 'x'], ['20250101000000', url, 'x']]);
      site[`https://web.archive.org/web/20250101000000id_/${url}`] = body;
    };
    site[`${S}a.rar`] = { 'a.bms': base, 'k.ogg': oto };
    kept('http://gone.example/list.html', '<html><meta name="bmstable" content="js/h.json"></html>');
    kept('http://gone.example/js/h.json', '{"name":"T","data_url":"d.json"}');
    site['http://gone.example/js/d.json'] = JSON.stringify([{ level: '1', title: 'Aria [D]', md5: e.md5, url: e.url, url_diff: `${S}d.rar` }]);
    site[`${S}d.rar`] = { 'd.bms': d };
    expect((await fetchEntry(e)).md5).toBe(e.md5);
  });

  it('配布ページを開く前に、BMS SEARCH に登録された配布先から取る。別の曲の登録は使わない', async () => {
    const a = chart('Aria');
    const e = entryOf('Aria [A]', a, `${S}page?b=2&a=1`);
    const search = 'https://api.bmssearch.net/v1/bmses/search?title=Aria&limit=20';
    site[search] = JSON.stringify([
      { title: 'Aria', artist: 'someone else', downloads: [{ url: `${S}wrong.rar` }], relatedLinks: [] },
      { title: 'Aria', artist: 'x', downloads: [{ url: `${S}bga.rar`, description: 'BGA' }, { url: `${S}right.rar`, description: '' }], relatedLinks: [{ url: 'https://s.example/page?a=1&b=2' }] },
    ]);
    site[`${S}right.rar`] = { 'a.bms': a, 'k.ogg': oto };
    await fetchEntry(e);
    expect(fetched()).toEqual([`${S}right.rar`]);
  });

  it('曲の一覧のページなら、その曲のページへ1段だけ進む', async () => {
    const a = chart('Aria');
    const e = entryOf('Aria', a, `${S}works`);
    site[e.url] = '<html><a href="bell.html">Bell</a><a href="aria.html">A r i a</a>';
    site[`${S}aria.html`] = '<html><a href="a.rar">DL</a>';
    site[`${S}a.rar`] = { 'a.bms': a, 'k.ogg': oto };
    await fetchEntry(e);
    expect(fetched()).toEqual([e.url, `${S}aria.html`, `${S}a.rar`]);
  });

  it('取得した曲でも、絵と映像が使える。プログラムは取り出さない（MED-001）', async () => {
    const a = text(`${new TextDecoder().decode(chart('Aria'))}#STAGEFILE title.bmp\n#BMP01 bga.mp4\n#00104:01\n`);
    const e = entryOf('Aria', a, `${S}a.rar`);
    site[e.url] = { 'x/a.bms': a, 'x/k.ogg': oto, 'x/title.png': oto, 'x/bga.mp4': oto, 'x/setup.exe': oto };
    await fetchEntry(e);
    const media = await mediaOf(e.md5);
    expect([media?.art?.name, [...media!.files.values()].map((f) => f.name)]).toEqual(['title.png', ['bga.mp4']]);
    expect((await readStored(storedSongs.get()[0].id))!.map((f) => f.path).some((p) => p.endsWith('.exe'))).toBe(false);
  });

  it('旧い映像は、mp4 に変えてからしまう。変えられないものは捨てて、絵に代える（MED-005）', async () => {
    const a = text(`${new TextDecoder().decode(chart('Aria'))}#BMP01 bga.mpg\n#00104:01\n`);
    const e = entryOf('Aria', a, `${S}a.rar`);
    site[e.url] = { 'x/a.bms': a, 'x/k.ogg': oto, 'x/bga.bmp': oto, 'x/bga.MPG': text('movie'), 'x/broken.wmv': text('broken'), 'x/twin.avi': text('movie'), 'x/twin.webm': oto };
    const convert = vi.fn(async (bytes: Uint8Array<ArrayBuffer>) => {
      if (new TextDecoder().decode(bytes) === 'broken') throw new Error('だめ');
      return text('mp4');
    });
    setMovies({ set: async () => undefined, convert, state: async () => ({ left: 0, bytes: 0, done: 0 }) });
    try {
      await fetchEntry(e);
    } finally {
      setMovies(null);
    }
    const files = (await readStored(storedSongs.get()[0].id))!;
    expect(files.map((f) => f.path).sort()).toEqual(['x/a.bms', 'x/bga.bmp', 'x/bga.mp4', 'x/k.ogg', 'x/twin.webm']);
    expect(convert).toHaveBeenCalledTimes(2);
    // 同じ名前の絵があっても、映像を選ぶ
    expect([...(await mediaOf(e.md5))!.files.values()].map((f) => f.name)).toEqual(['bga.mp4']);
  });

  it('移転の案内だけのページなら、移転先と、その中の BMS のページまで進む。ファイル名が副題だけでも分かる', async () => {
    const a = chart('華獄　～kagoku～');
    const e = entryOf('華獄　～kagoku～', a, `${S}home`);
    const songs = ['one', 'two', 'three', 'kagoku', 'five'];
    site[`${S}home`] = '<title>Area</title><a href="http://count.example/">counter</a><div>2017.8.18 サイト移転しました。</div><br><a href="http://new.example/top">http://new.example/top</a><a href="music.html"><img></a>';
    site['http://new.example/top'] = '<html><a href="/works">WORKS</a><a href="/bms">BMS</a><a href="https://twitter.com/x">BMS</a>';
    site['http://new.example/bms'] = `<html>${songs.map((n) => `<a href="/dl/${n}-X.rar"></a>`).join('')}`;
    site['http://new.example/dl/kagoku-X.rar'] = { 'x/a.bms': a, 'x/k.ogg': oto };
    expect((await fetchEntry(e)).md5).toBe(e.md5);
    expect(fetched()).toEqual([`${S}home`, 'http://new.example/top', 'http://new.example/bms', 'http://new.example/dl/kagoku-X.rar']);
  });

  it('移転先とみなすのは、移転と書かれた直後の、よそのサイトのリンクだけ。難易度名は副題として使わない', () => {
    expect(movedTo('<p>移転しました</p><a href="/in">ここ</a><a href="http://new.example/">新</a>', S)).toBe('http://new.example/');
    expect(movedTo('<p>リンク集</p><a href="http://new.example/">友だち</a>', S)).toBeNull();
    const links = pageLinks(['a-another', 'b-another', 'c-another', 'd-another'].map((n) => `<a href="/${n}.rar"></a>`).join(''), S);
    expect(rankLinks(links, '曲 -ANOTHER-').some((r) => r.sure)).toBe(false);
  });

  it('上限を超えていたら、落とす前に断る。勝手には消さない', async () => {
    const a = chart('Aria');
    site[`${S}a.rar`] = { 'a.bms': a, 'k.ogg': oto };
    await openLink(`${S}a.rar`, () => {}, () => Promise.resolve(true));
    setLinkLimitGb(1);
    storedSongs.set(storedSongs.get().map((s) => ({ ...s, bytes: 1024 ** 3 })));
    asked = [];
    await expect(fetchEntry(entryOf('B', chart('B'), `${S}b.rar`))).rejects.toThrow('上限');
    expect(asked).toEqual([]);
    expect(storedSongs.get()).toHaveLength(1);
  });
});

describe('配布ページの読み方', () => {
  it('枠と転送だけのページは、同じサイトの中身を指す', () => {
    expect(innerPages('<frame src="main.html"><iframe src="https://ads.example/x"></iframe><meta http-equiv="refresh" content="0; url=new.html">', S)).toEqual([`${S}main.html`, `${S}new.html`]);
    expect(innerPages('<html><script>location.href="https://new.example/bms/"</script></html>', S)).toEqual(['https://new.example/bms/']);
  });
  it('保存庫のリンクは、包まれていない中身を読み、ページの中のリンクは元の場所から読む', () => {
    const raw = 'https://web.archive.org/web/2006id_/http://a.example/x/b.zip';
    expect(directUrl('http://web.archive.org/web/2006/http://a.example/x/b.zip')).toBe(raw);
    expect(directUrl(raw)).toBe(raw);
    expect([originalOf(raw), originalOf('http://a.example/')]).toEqual(['http://a.example/x/b.zip', 'http://a.example/']);
  });
  it('終わった Dropbox の公開フォルダは、写しから読む。Google 以外へ続く確認の画面は信じない', () => {
    expect(directUrl('http://dl.dropbox.com/u/1/a.zip')).toBe('https://dropbox.bms.ms/u/1/a.zip');
    expect(driveQuestion('<form id="download-form" action="https://evil.example/"></form>')).toBeNull();
  });
  it('「DL 曲名」と並ぶページは後ろの文で、イベントの作品ページは候補の数によらず見分ける', () => {
    const list = pageLinks([1, 2, 3, 4].map((n) => `<li><a href="s${n}.zip">DL</a>　Song${n}</li>`).join(''), S);
    expect(rankLinks(list, 'Song3 [H]')[0]).toMatchObject({ sure: true, link: { url: `${S}s3.zip` } });
    expect(rankLinks(list, 'Song3').filter((r) => r.sure).map((r) => r.link.tail)[0]).toBe('Song3');
    expect(linkLabel(list[0])).toBe('DL Song1 （s1.zip）');
    expect(rankLinks(list, 'Aria', { oneSong: isOneSong('', 'http://m.example/event.cgi?action=More_def&num=1', 'Aria') }).every((r) => r.sure)).toBe(true);
    expect([isOneSong('<title>No.1 "A r i a / X"</title>', S, 'Aria [H]'), isOneSong('<title>作品リスト</title>', S, 'Aria')]).toEqual([true, false]);
  });
  it('曲名は、難易度名を除いて比べる。候補が3つまでなら、名前がなくても試す', () => {
    expect([songTitle('Aria [ANOTHER]'), songTitle('ＡＲＩＡ (7keys)'), songTitle('[x]')]).toEqual(['aria', 'aria', 'x']);
    const few = pageLinks('<a href="1.zip">a</a><a href="2_bga.zip">b</a><a href="3_ogg.zip">c</a>', S);
    expect(rankLinks(few, 'Aria').map((r) => [r.link.url.slice(S.length), r.sure])).toEqual([['3_ogg.zip', true], ['1.zip', true], ['2_bga.zip', true]]);
  });
});
