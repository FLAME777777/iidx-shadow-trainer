import { describe, expect, it } from 'vitest';
import type { SongFile } from '../../platform/files';
import { readFrames } from '../../desktop/nativeLinks';
import { CHART_PATH } from '../arena/songParts';
import { kindOf, readZip, safePath } from '../bms/archive';
import { packSong } from '../bms/packSong';
import { chartsIn, directUrl, joinDiff, mustOpenByHand, openArchive, pageLinks } from '../bms/songLink';
import { overflow } from '../bms/songStore';
import type { StoredFile, StoredSong } from '../bms/songStore';

const text = (s: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(s);
const BMS = (title: string, wavs: string[]) => text(`#TITLE ${title}\n#ARTIST X\n#PLAYLEVEL 5\n#BPM 150\n${wavs.map((w, i) => `#WAV0${i + 1} ${w}`).join('\n')}\n#00111:01000200\n#00118:00010002\n`);
const file = (path: string, bytes = text(path)): StoredFile => ({ path, bytes });

const join = (...parts: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
/** [値, バイト数] を、小さい桁から並べる */
const numbers = (...list: [number, 2 | 4][]): Uint8Array => join(...list.map(([v, n]) => Uint8Array.from({ length: n }, (_, i) => Math.floor(v / 256 ** i) % 256)));

/** 自作の zip。size と flags は、わざと違う値にできる */
async function zip(files: { name: Uint8Array | string; body: Uint8Array<ArrayBuffer>; store?: boolean; size?: number; flags?: number }[]): Promise<Uint8Array<ArrayBuffer>> {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let at = 0;
  for (const f of files) {
    const name = typeof f.name === 'string' ? text(f.name) : f.name;
    const body = f.store ? f.body : new Uint8Array(await new Response(new Blob([f.body]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    const common = numbers([20, 2], [f.flags ?? 0, 2], [f.store ? 0 : 8, 2], [0, 4], [0, 4], [body.length, 4], [f.size ?? f.body.length, 4], [name.length, 2], [0, 2]);
    const local = join(text('PK\x03\x04'), common, name, body);
    central.push(join(text('PK\x01\x02'), numbers([20, 2]), common, numbers([0, 2], [0, 2], [0, 2], [0, 4], [at, 4]), name));
    parts.push(local);
    at += local.length;
  }
  const list = join(...central);
  return join(...parts, list, text('PK\x05\x06'), numbers([0, 4], [files.length, 2], [files.length, 2], [list.length, 4], [at, 4], [0, 2]));
}

describe('書庫を開く', () => {
  const all = () => true;
  it('圧縮あり・なし、日本語の名前（Shift_JIS と UTF-8）の zip を読む', async () => {
    const sjis = Uint8Array.from([0x8b, 0xc8, 0x2f, 0x61, 0x2e, 0x6f, 0x67, 0x67]);
    const got = await readZip(await zip([{ name: sjis, body: text('oto'.repeat(500)) }, { name: '曲/b.wav', body: text('b'), store: true, flags: 0x800 }]), all);
    expect(got).toEqual([{ path: '曲/a.ogg', bytes: text('oto'.repeat(500)) }, { path: '曲/b.wav', bytes: text('b') }]);
  });
  it('ほしいものだけを取り出し、フォルダの外を指すものは捨てる', async () => {
    const files = await zip([{ name: '../x.wav', body: text('x') }, { name: 'C:/y.wav', body: text('y') }, { name: 'a/bg.png', body: text('p') }, { name: 'a\\k.wav', body: text('k') }, { name: 'a/run.exe', body: text('z') }, { name: 'a/old.mpg', body: text('m') }, { name: 'a/', body: text('') }]);
    const got = await openArchive(files, 'x', null);
    expect(got).toEqual({ kind: 'files', files: [file('a/bg.png', text('p')), file('a/k.wav', text('k')), file('a/old.mpg', text('m'))] });
    expect(['../a', 'a/../b', 'a//b', 'c:a', ''].map(safePath)).toEqual([null, null, null, null, null]);
  });
  it('パスワード付き・壊れたもの・書いた大きさより膨らむもの・大きすぎるものを断る', async () => {
    await expect(readZip(await zip([{ name: 'a', body: text('a'), flags: 1 }]), all)).rejects.toThrow('パスワード');
    await expect(readZip(text('PK\x03\x04 これは壊れている zip です。最後がありません'), all)).rejects.toThrow('壊れて');
    await expect(readZip(await zip([{ name: 'a', body: text('a'.repeat(9999)), size: 10 }]), all)).rejects.toThrow('壊れて');
    await expect(readZip(await zip([{ name: 'a', body: text('a'), size: 2 ** 31 }]), all)).rejects.toThrow('大きすぎ');
  });
  it('種類は、名前ではなく中身で見分ける', () => {
    const of = (s: string) => kindOf(Uint8Array.from(s, (c) => c.charCodeAt(0)));
    expect(['PK\x03\x04', 'Rar!\x1a\x07', '7z\xbc\xaf\x27\x1c', '\x1a\x00-lh5-', '\n<!DOCTYPE html>', '#TITLE a\n#00111:01', 'MZ'].map(of)).toEqual(['zip', 'rar', '7z', 'lzh', 'html', 'bms', 'other']);
  });
  it('rar などは、開ける端末でだけ開き、音と譜面だけを受け取る', async () => {
    await expect(openArchive(text('Rar!....'), 'a.rar', null)).rejects.toThrow('PC版');
    const got = await openArchive(text('Rar!....'), 'a.rar', () => Promise.resolve([file('a/x.bms'), file('a/y.exe'), file('../z.wav')]));
    expect(got).toEqual({ kind: 'files', files: [file('a/x.bms')] });
  });
  it('PC 版の答えを、ファイルごとに分ける', () => {
    const frame = (path: string, body: string) => join(numbers([text(path).length, 4]), text(path), numbers([text(body).length, 4]), text(body));
    expect(readFrames(join(frame('曲/a.bms', 'x'), frame('b.wav', '')).buffer)).toEqual([file('曲/a.bms', text('x')), file('b.wav', text(''))]);
  });
});

describe('配布元のリンク', () => {
  it('置き場所ごとの、ファイルを指す書き方に直す', () => {
    expect(directUrl(' https://www.dropbox.com/s/abc/song.zip?dl=0 ')).toBe('https://www.dropbox.com/s/abc/song.zip?dl=1');
    expect(directUrl('https://drive.google.com/file/d/AbC_-9/view?usp=sharing')).toBe('https://drive.google.com/uc?export=download&id=AbC_-9');
    expect(directUrl('http://example.com/a b.zip')).toBe('http://example.com/a%20b.zip');
    for (const bad of ['', 'song.zip', 'file:///c:/a.zip', 'javascript:alert(1)']) expect(() => directUrl(bad)).toThrow('http か https');
    expect(mustOpenByHand('https://mega.nz/file/x')).toBe(true);
    expect(mustOpenByHand('https://notmega.nz/file/x')).toBe(false);
  });
  it('ページから、書庫と置き場所のリンクだけを抜き出す', () => {
    const html = `<a href="song.zip">本体 <b>DL</b></a> <a href='https://mega.nz/file/x'>MEGA</a><a href=/dl/diff.rar>差分</a>
      <a href="about.html">説明</a><a href="https://docs.google.com/forms/d/x">問い合わせ</a><a href="https://drive.google.com/drive/folders/q">まとめ</a><a href="javascript:x()">x</a> <p>https://www.dropbox.com/s/q/a.zip?dl=0&amp;x=1</p><a href="song.zip#top">同じ</a>`;
    expect(pageLinks(html, 'http://example.com/bms/index.html').map(({ url, text, direct }) => ({ url, text, direct }))).toEqual([
      { url: 'http://example.com/bms/song.zip', text: '本体 DL', direct: true },
      { url: 'http://example.com/dl/diff.rar', text: '差分', direct: true },
      { url: 'https://www.dropbox.com/s/q/a.zip?dl=0&x=1', text: 'https://www.dropbox.com/s/q/a.zip?dl=0&x=1', direct: true },
      { url: 'https://mega.nz/file/x', text: 'MEGA', direct: false },
      { url: 'https://drive.google.com/drive/folders/q', text: 'まとめ', direct: false },
    ]);
  });
  it('差分の譜面は、音の合うフォルダへ入れる。合わなければ入れない', async () => {
    const base = [file('曲/a.bms', BMS('A', ['k.wav', 's.wav'])), file('曲/k.ogg'), file('曲/s.ogg')];
    const diff = file('diff/a.bms', BMS('A [ANOTHER]', ['k.wav', 's.wav']));
    const joined = joinDiff(base, [diff, file('diff/extra.ogg')])!;
    expect(joined.map((f) => f.path)).toEqual(['曲/a.bms', '曲/k.ogg', '曲/s.ogg', '曲/diff-1-a.bms', '曲/extra.ogg']);
    expect((await chartsIn(joined)).map((c) => c.title)).toEqual(['A', 'A [ANOTHER]']);
    // 書庫の一番上に音がある曲。差分に、7鍵でない譜面が混ざっていても足せる
    const top = joinDiff([file('k.ogg'), file('s.ogg')], [file('5key.bms', text('#WAV01 k.wav\n#00111:01')), diff])!;
    expect(top.map((f) => f.path)).toEqual(['k.ogg', 's.ogg', 'a.bms']);
    expect(joinDiff(base, [file('b.bms', BMS('B', ['zzz.wav', 'yyy.wav']))])).toBeNull();
  });
});

describe('渡す曲をまとめる', () => {
  const at = (path: string, size = 3): SongFile => ({ name: path.slice(path.lastIndexOf('/') + 1), path, arrayBuffer: () => Promise.resolve(new Uint8Array(size).fill(path.length).buffer) });
  it('鳴らす音だけを、小さい方の形式で入れる。元のフォルダの名前は入れない', async () => {
    const chart = text('#TITLE A\n#BPM 150\n#WAV01 k.wav\n#WAV02 se\\s.wav\n#WAV03 unused.wav\n#WAV04 none.wav\n#BMP01 bg.png\n#00111:01000200\n#00118:04\n');
    const files = [at('わたしのPC/曲/K.wav', 90), at('わたしのPC/曲/k.OGG', 9), at('わたしのPC/曲/unused.wav'), at('わたしのPC/曲/bg.png')];
    const folders = new Map([['わたしのpc/曲/', files], ['わたしのpc/曲/se/', [at('わたしのPC/曲/se/s.wav')]]]);
    // 場所の書き方は findSounds に合わせる
    const parts = await packSong(chart, 'わたしのpc/曲', new Map([...folders].map(([k, v]) => [k.replace(/\/$/, ''), v])));
    expect(parts.map((p) => [p.path, p.bytes.length])).toEqual([[CHART_PATH, chart.length], ['a/b/c/d/k.ogg', 9], ['a/b/c/d/se/s.wav', 3]]);
    expect(JSON.stringify(parts.map((p) => p.path))).not.toContain('わたし');
  });
});

describe('受け取った曲の置き場所', () => {
  const song = (id: string, usedAt: number, bytes: number, origin: StoredSong['origin'] = 'arena'): StoredSong => ({ id, origin, bytes, usedAt, addedAt: 0, from: null, charts: [] });
  it('上限を超えたら、使っていない曲から消す。自分で読み込んだ曲と、今の曲は消さない', () => {
    const songs = [song('old', 1, 40), song('mid', 2, 40), song('new', 3, 40), song('mine', 0, 900, 'link')];
    expect(overflow(songs, 'new', 200)).toEqual([]);
    expect(overflow(songs, 'new', 100)).toEqual(['old']);
    expect(overflow(songs, 'old', 10)).toEqual(['new', 'mid']);
  });
});
