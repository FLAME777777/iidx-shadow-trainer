import { describe, expect, it } from 'vitest';
import { addBmsFiles, bmsSongs, loadOwnChart, sourceOfSong } from '../../bmsSongs';
import { cleanSource } from '../runArchive';

describe('手元の BMS と sha256', () => {
  it('受け渡しには sha256 が付き、md5 が同じでも sha256 が違えば使わない', async () => {
    await addBmsFiles([new File(['#TITLE T\r\n#BPM 150\r\n#WAV01 a.wav\r\n#00111:01010001\r\n#00118:00010000\r\n'], 'a.bms')]);
    const [song] = bmsSongs.get().values();
    const source = await sourceOfSong(song);
    expect(source.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(cleanSource(source)).toEqual(source);
    expect((await loadOwnChart(source))?.notes).toHaveLength(4);
    expect(await loadOwnChart({ ...source, sha256: 'f'.repeat(64) })).toBeNull();
    // 前の版の部屋や大会には付いていない
    expect(await loadOwnChart({ md5: source.md5 })).not.toBeNull();
    expect(cleanSource({ ...source, sha256: 'x' })).not.toHaveProperty('sha256');
  });
});
