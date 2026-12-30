import { describe, expect, it } from 'vitest';
import { BmsMixer } from '../bms/bmsMixer';
import type { BmsSoundOptions, MixerClock } from '../bms/bmsMixer';
import { parseBms } from '../bms/parseBms';
import { findSounds, folderOf } from '../bms/soundFiles';
import type { SongFile } from '../../platform/files';
import type { PlayOptions, SoundBus, SoundClip, SoundOutput, SoundVoice } from '../../platform/sound';

const BMS = `#BPM 120
#WAV01 kick.wav
#WAVAA sound\\Bgm.wav
#WAV02 snare.wav
#STOP01 192
#00001:AA00
#00001:0002
#00111:01
#00118:02
#00109:01
#00101:02
#00201:01
#00211:01`;

const press: BmsSoundOptions = { keyMode: 'press', bgmVolume: 0.5, keyVolume: 0.5, pressOffsetMs: 0 };

/** 鳴らした音を記録するだけの、偽の音声出力 */
function fakeContext() {
  const played: { id: string; at: number; offset: number; stop?: number }[] = [];
  const ctx = { currentTime: 0 };
  const bus = () => ({ setVolume: () => {}, record: () => {}, close: () => {} });
  const out = {
    clock: ctx,
    bus,
    play: (clip: SoundClip, _bus: SoundBus, { atSec, offsetSec = 0 }: PlayOptions): SoundVoice => {
      const entry: (typeof played)[number] = { id: (clip as unknown as { id: string }).id, at: atSec, offset: offsetSec };
      played.push(entry);
      return { onended: null, stop: (at = 0) => void (entry.stop = at) };
    },
  } as unknown as SoundOutput;
  return { ctx, out, played };
}

const { notes, sound } = parseBms(BMS);
const buffers = new Map(['01', '02', 'AA'].map((id) => [id, { id, duration: id === 'AA' ? 10 : 0.5 } as unknown as SoundClip]));
const setup = (options = press) => {
  const { ctx, out, played } = fakeContext();
  const mixer = new BmsMixer(out, { bgm: sound.bgm, keys: sound.keys, buffers }, notes, options);
  const clock = (startMs = 0, rate = 1): MixerClock => ({ rate, zeroSec: -startMs / 1000 / rate, fromSec: 0, secAt: (ms) => (ms - startMs) / 1000 / rate });
  return { ctx, played, mixer, clock };
};

describe('BMS の音の読み取り', () => {
  it('BGM は時刻順に、同じ小節の重ねた行もすべて残る', () => {
    expect(sound.bgm).toEqual([
      { id: 'AA', timeMs: 0 },
      { id: '02', timeMs: 1000 },
      // STOP（2秒）と同じ位置の音は、止まる前に鳴る
      { id: '02', timeMs: 2000 },
      { id: '01', timeMs: 6000 },
    ]);
  });

  it('ノーツの番号から音が分かり、ファイル名も分かる', () => {
    expect(notes.map((n) => sound.keys.get(n.id))).toEqual(['01', '02', '01']);
    expect(sound.files.get('AA')).toBe('sound\\Bgm.wav');
  });

  it('BGM の有無で、ノーツの時刻は変わらない', () => {
    const silent = parseBms(BMS.split('\n').filter((l) => !/^#\d{3}01:/.test(l)).join('\n'));
    expect(silent.notes).toEqual(notes);
  });
});

describe('音のファイル探し', () => {
  const file = (name: string) => ({ name }) as SongFile;
  const sounds = new Map([
    ['lib/song', [file('KICK.ogg'), file('kick.mp3'), file('snare.wav')]],
    ['lib/song/sound', [file('bgm.ogg')]],
  ]);

  it('拡張子・大文字小文字・フォルダの区切りが違っても見つける', () => {
    const found = findSounds(sound.files, folderOf('Lib/Song/a.bms'), sounds);
    expect(found.get('01')?.map((f) => f.name)).toEqual(['KICK.ogg', 'kick.mp3']);
    expect(found.get('02')?.[0].name).toBe('snare.wav');
    expect(found.get('AA')?.[0].name).toBe('bgm.ogg');
  });

  it('見つからない音は入らない', () => {
    expect(findSounds(new Map([['01', '../../../x.wav'], ['02', 'none.wav']]), 'lib/song', sounds).size).toBe(0);
  });
});

describe('BMS の音を鳴らす', () => {
  it('BGM は先読みの範囲だけを、譜面の時刻で予約する', () => {
    const { mixer, played, clock } = setup();
    mixer.schedule(1.05, clock());
    expect(played.map((p) => [p.id, p.at])).toEqual([['AA', 0], ['02', 1]]);
    mixer.schedule(1.05, clock());
    expect(played).toHaveLength(2);
  });

  it('叩いたとき鳴らす設定では、ノーツの音を自動では鳴らさない', () => {
    const { mixer, played, clock, ctx } = setup();
    mixer.schedule(9, clock());
    expect(played.filter((p) => p.id === '01')).toHaveLength(1);
    ctx.currentTime = 2.02;
    mixer.press(1, 2020, 1);
    expect(played.at(-1)).toMatchObject({ id: '01', at: 2.02 });
    mixer.press(3, 2020, 1); // ノーツのないレーン
    expect(played).toHaveLength(5);
  });

  it('自動の設定では譜面どおりに鳴り、叩いても重ならない', () => {
    const { mixer, played, clock } = setup({ ...press, keyMode: 'auto' });
    mixer.schedule(9, clock());
    expect(played).toHaveLength(sound.bgm.length + notes.length);
    mixer.press(1, 2000, 1);
    expect(played).toHaveLength(sound.bgm.length + notes.length);
  });

  it('途中から始めると、鳴っているはずの曲を続きから鳴らす', () => {
    const { mixer, played, clock } = setup();
    mixer.rewind(3000, clock(3000));
    expect(played).toEqual([{ id: 'AA', at: 0, offset: 3 }]);
  });

  it('速さを変えても、譜面の時刻とそろう', () => {
    const { mixer, played, clock } = setup();
    mixer.schedule(9, clock(0, 0.5));
    expect(played.map((p) => p.at)).toEqual([0, 2, 4]);
  });

  it('同じ番号の音は、次が鳴るときに前を止める', () => {
    const { mixer, played, clock } = setup();
    mixer.schedule(9, clock());
    const snares = played.filter((p) => p.id === '02');
    expect(snares.map((p) => p.stop)).toEqual([2, undefined]);
  });

  it('終わったあとの余韻は、20秒で止める', () => {
    const { mixer, played, clock, ctx } = setup();
    ctx.currentTime = 5;
    mixer.playTail(clock());
    expect(played.find((p) => p.id === 'AA')?.stop).toBe(25);
    expect(played.filter((p) => p.id === '02')[0]?.stop).not.toBe(25);
  });
});
