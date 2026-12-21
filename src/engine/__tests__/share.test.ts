import { describe, expect, it } from 'vitest';
import { GENERATOR_VERSION, RATE_MAX, RATE_MIN, SHARE_CODE_MAX_LEN } from '../limits';
import {
  DEFAULT_GENERATOR_CONFIG,
  decodeShareCode,
  encodeShareCode,
  sanitizeGeneratorConfig,
} from '../share';

describe('share.ts (IIDX2- & IIDX1- compatibility + invariants)', () => {
  it('IIDX2- 共有コードが設定・配置オプション・配置Seed・速度倍率を完全往復できる', () => {
    const cfg = { ...DEFAULT_GENERATOR_CONFIG, mode: 'gachi' as const, level: 15 as const, bpm: 165, seed: 314159 };
    const code = encodeShareCode(cfg, 'st10 ガチ押し', 'H-RAN推奨', {
      placement: 'h-random',
      placementSeed: 88888,
      playbackRate: 1.75,
    });

    expect(code.startsWith('IIDX2-')).toBe(true);
    const decoded = decodeShareCode(code);
    expect(decoded.schemaVersion).toBe(2);
    expect(decoded.generatorVersion).toBe(GENERATOR_VERSION);
    expect(decoded.title).toBe('st10 ガチ押し');
    expect(decoded.comment).toBe('H-RAN推奨');
    expect(decoded.config).toEqual(cfg);
    expect(decoded.placement).toBe('h-random');
    expect(decoded.placementSeed).toBe(88888);
    expect(decoded.playbackRate).toBe(1.75);
  });

  it('旧形式 IIDX1- 共有コードを引き続き読み込める', () => {
    const legacyPayload = {
      t: '旧コードテスト',
      c: 'v1互換確認',
      g: { ...DEFAULT_GENERATOR_CONFIG, bpm: 200, seed: 777 },
    };
    const bytes = new TextEncoder().encode(JSON.stringify(legacyPayload));
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    const b64 = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const v1Code = `IIDX1-${b64}`;

    const decoded = decodeShareCode(v1Code);
    expect(decoded.schemaVersion).toBe(1);
    expect(decoded.title).toBe('旧コードテスト');
    expect(decoded.config.bpm).toBe(200);
    expect(decoded.placement).toBeUndefined();
  });

  it('IIDX2- の1文字破損（チェックサム不一致）を拒否する', () => {
    const code = encodeShareCode(DEFAULT_GENERATOR_CONFIG, 'test', '');
    const broken = code.slice(0, -1) + (code.endsWith('A') ? 'B' : 'A');
    expect(() => decodeShareCode(broken)).toThrow(/チェックサム/);
  });

  it('上限文字数を超える共有コードを拒否する', () => {
    const huge = `IIDX2-00000000.${'A'.repeat(SHARE_CODE_MAX_LEN)}`;
    expect(() => decodeShareCode(huge)).toThrow(/長すぎます/);
  });

  it('不正な数値（NaN/Infinity/範囲外）や未知enumを安全にクランプ・正規化する', () => {
    const sanitized = sanitizeGeneratorConfig({
      mode: 'unknown-mode',
      level: 999,
      bpm: Number.NaN,
      density: 9999,
      measures: -50,
      sranGuardMs: 1,
    });
    expect(sanitized.mode).toBe(DEFAULT_GENERATOR_CONFIG.mode);
    expect(sanitized.level).toBe(16);
    expect(sanitized.bpm).toBe(DEFAULT_GENERATOR_CONFIG.bpm);
    expect(sanitized.density).toBe(70);
    expect(sanitized.measures).toBe(4);
    expect(sanitized.sranGuardMs).toBe(20);
    expect(RATE_MIN).toBe(0.5);
    expect(RATE_MAX).toBe(2.0);
  });
});