import { afterEach, describe, expect, it, vi } from 'vitest';
import { HandclapEngine } from '../../engine/audio';
import { fakeAudio } from '../../engine/__tests__/fakeAudio';
import { ControllerManager, DEFAULT_CONTROLLER_MAPPING } from '../../engine/gamepad';
import { addSongFiles, bmsSongs, loadBmsSound } from '../../bmsSongs';
import { askToKeepRecords, copyText, saveFile, songFilesOf } from '../files';
import type { SongFile } from '../files';
import { input, setInput } from '../input';
import type { KeyPress } from '../input';
import { setSoundOutput } from '../sound';
import type { SoundOutput } from '../sound';

afterEach(() => {
  setInput(null);
  setSoundOutput(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('打鍵の入口', () => {
  it('ブラウザのキーを、頼んだ順と段階で受け取り、やめると届かない', () => {
    const target = new EventTarget();
    vi.stubGlobal('window', target);
    const log: string[] = [];
    const stops = [
      input.listenKeys({ down: () => log.push('押す'), up: () => log.push('離す') }),
      input.listenKeys({ down: () => log.push('割り当て'), first: true }),
    ];
    target.dispatchEvent(new Event('keydown'));
    target.dispatchEvent(new Event('keyup'));
    expect(log).toEqual(['押す', '割り当て', '離す']);
    stops.forEach((stop) => stop());
    target.dispatchEvent(new Event('keydown'));
    expect(log).toHaveLength(3);
  });

  it('差し替えた入口の、コントローラーとキーを使う', () => {
    let press: ((e: KeyPress) => void) | undefined;
    setInput({
      exact: true,
      eachChange: () => {},
      setPlaying: () => {},
      setLanes: () => {},
      pads: () => [{ id: 'PC版のコントローラー', axes: [0], buttons: [{ pressed: true }], timestamp: 5 }],
      listenKeys: ({ down }) => {
        press = down;
        return () => (press = undefined);
      },
    });
    expect(new ControllerManager(DEFAULT_CONTROLLER_MAPPING).getDebugSnapshot()).toEqual({ name: 'PC版のコントローラー', pressedButtons: [0], axes: [0] });
    const codes: string[] = [];
    const stop = input.listenKeys({ down: (e) => codes.push(e.code) });
    press?.({ code: 'KeyZ' } as KeyPress);
    expect(codes).toEqual(['KeyZ']);
    stop();
    expect(press).toBeUndefined();
  });

  it('コントローラーに対応していないブラウザでは、つながっていないのと同じ', () => {
    vi.stubGlobal('navigator', {});
    expect(input.pads()).toEqual([]);
    expect(new ControllerManager(DEFAULT_CONTROLLER_MAPPING).getDebugSnapshot().name).toBeNull();
  });
});

describe('音の出口', () => {
  it('差し替えた出口で、作った音も BMS の音も鳴る', async () => {
    const played: string[] = [];
    const out = {
      bank: {},
      clock: { currentTime: 0 },
      sampleRate: 1000,
      closed: false,
      wake: () => {},
      clip: (samples: Float32Array) => ({ duration: samples.length / 1000, length: samples.length, numberOfChannels: 1 }),
      decode: async (bytes: ArrayBuffer) => ({ duration: bytes.byteLength, length: 1, numberOfChannels: 1 }),
      bus: (volume: number) => ({ volume, setVolume: () => {}, record: () => {}, close: () => {} }),
      play: (clip: { duration: number }, _bus: unknown, { atSec }: { atSec: number }) => {
        played.push(`${clip.duration}@${atSec}`);
        return { onended: null, stop: () => {} };
      },
    } as unknown as SoundOutput;
    setSoundOutput(() => out);
    const engine = new HandclapEngine();
    engine.playPreview('key');
    expect(played).toEqual(['0.032@0']);

    const file = (path: string, text: string): SongFile => ({ name: path.split('/').at(-1)!, path, arrayBuffer: async () => new TextEncoder().encode(text).buffer as ArrayBuffer });
    await addSongFiles([file('曲/a.bms', '#TITLE 出口\r\n#BPM 120\r\n#WAV01 s.wav\r\n#00118:01\r\n'), file('曲/S.ogg', '12345')]);
    const song = [...bmsSongs.get().values()].find((s) => s.title === '出口')!;
    const loaded = await loadBmsSound(song.md5, engine.ensureOutput(), () => false, () => {});
    expect(loaded?.sound?.buffers.get('01')?.duration).toBe(5);
  });

  it('ブラウザの音は、通り道ごとに大きさを変えられ、読めない音は失敗として返る', async () => {
    const audio = fakeAudio();
    vi.stubGlobal('AudioContext', audio.FakeAudioContext);
    const { openWebSound } = await import('../webSound');
    const out = openWebSound();
    const bus = out.bus(0.5);
    const clip = out.clip(new Float32Array(80));
    expect(clip.duration).toBe(0.01);
    out.play(clip, bus, { atSec: 1 });
    bus.setVolume(0.2);
    out.play(clip, bus, { atSec: 2, rate: 0.5, offsetSec: 0.25 });
    const [a, b] = audio.take();
    expect(a).toMatch(/^#1 80:\w+ @1 0\.5>out$/);
    expect(b).toMatch(/^#2 80:\w+ @2 \+0\.25 x0\.5 0\.2>out$/);
    out.close();
    expect(out.closed).toBe(true);
  });
});

describe('ファイルとクリップボード', () => {
  it('選んだファイルは、フォルダからの場所つきで渡り、中身は後から読む', async () => {
    const file = Object.assign(new File(['abc'], 'a.bms'), { webkitRelativePath: '曲/a.bms' });
    const [song] = songFilesOf([file]);
    expect([song.name, song.path, (await song.arrayBuffer()).byteLength]).toEqual(['a.bms', '曲/a.bms', 3]);
  });

  it('書き出しは、名前をつけて1度だけ保存し、あとで片付ける', () => {
    vi.useFakeTimers();
    const link = { href: '', download: '', click: vi.fn() };
    vi.stubGlobal('document', { createElement: () => link });
    const revoke = vi.spyOn(URL, 'revokeObjectURL');
    saveFile(new Blob(['x']), '記録.json');
    expect(link).toMatchObject({ download: '記録.json', href: expect.stringMatching(/^blob:/) });
    expect(link.click).toHaveBeenCalledTimes(1);
    expect(revoke).not.toHaveBeenCalled();
    vi.advanceTimersByTime(10_000);
    expect(revoke).toHaveBeenCalledWith(link.href);
  });

  it('コピーを断られたら失敗として返り、保存の約束は断られても続けられる', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new Error('NotAllowed')) }, storage: { persist: () => Promise.reject(new Error('no')) } });
    await expect(copyText('x')).rejects.toThrow('NotAllowed');
    expect(await askToKeepRecords()).toBe(false);
    vi.stubGlobal('navigator', {});
    expect(await askToKeepRecords()).toBe(false);
  });
});
