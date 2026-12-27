import { describe, expect, it } from 'vitest';
import { DENSITY_RANGE, GENERATOR_VERSION, RATE_MAX, RATE_MIN, SHARE_CODE_MAX_LEN } from '../limits';
import {
  DEFAULT_GENERATOR_CONFIG,
  decodeShareCode,
  encodeShareCode,
  sanitizeGeneratorConfig,
} from '../share';

// 再構築前（Phase 2 Final）のアプリで発行した実コード
const OLD_CODE =
  'IIDX2-47ef3947.eyJ2IjoyLCJndiI6IjEuMS4wIiwidCI6Im9sZCIsImMiOiIiLCJnIjp7Im1vZGUiOiJnYWNoaSIsImxldmVsIjoxNSwiYnBtIjoxODAsImRlbnNpdHkiOjE1LjUsIm1lYXN1cmVzIjozMiwiaW5maW5pdGUiOmZhbHNlLCJzcmFuR3VhcmRNcyI6NjAsImphY2tNb2RlIjoic3RhbmRhcmQiLCJzY3JhdGNoUmF0ZSI6MC4xLCJjbkVuYWJsZWQiOmZhbHNlLCJjblJhdGUiOjAuMDgsInJlbGllZkxldmVsIjoic3RhbmRhcmQiLCJoYW5kQmFsYW5jZSI6MCwic2VlZCI6MzE0MTU5LCJzdGFpcnNEaXZpc2lvbiI6MTYsInN0YWlyc1R1cm4iOnRydWUsInN0YWlyc1JhbmRvbWl6ZSI6ZmFsc2UsImdhY2hpRGl2aXNpb24iOiJhdXRvIiwiZ2FjaGlTcmFuIjp0cnVlLCJjaG9yZEF2Z0NvdW50IjozLjYsInNjcmF0Y2hTdHlsZSI6ImNvbXBsZXgiLCJzY3JhdGNoUmh5dGhtIjoibXVzaWNhbC1taXgiLCJjblN0eWxlIjoibWl4ZWQiLCJjbk1heEhvbGRzIjoyLCJ6dXJlRGl2aXNpb24iOjQ4LCJ6dXJlUmF0ZSI6MC4yMiwic29mbGFuVHlwZSI6InN0ZXAtdXAiLCJzb2ZsYW5NaW5CcG0iOjEwMCwic29mbGFuTWF4QnBtIjoyMDAsImF4aXNDb3VudCI6MSwiYXhpc0RpdmlzaW9uIjo4LCJheGlzVHJpbGxSYXRlIjowLjI1LCJkcmlsbFBhdHRlcm4iOiJkb3VibGUtdHJpbGwiLCJkcmlsbE1pcnJvckFsdGVybmF0ZSI6dHJ1ZSwibWl4QmxvY2tNZWFzdXJlcyI6NCwibWl4TW9kZXMiOlsicmFuZGEiLCJzdGFpcnMiLCJnYWNoaSIsImNob3JkIiwiY24iLCJ6dXJlIiwiYXhpcyJdfSwicGwiOiJoLXJhbmRvbSIsInBzIjo4ODg4OCwiciI6MS43NX0';

describe('share.ts (IIDX2- + invariants)', () => {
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

  it('廃止した IIDX1- 共有コードは読み込まず、理由を示す', () => {
    expect(() => decodeShareCode('IIDX1-eyJ0IjoiYSJ9')).toThrow(/IIDX2-/);
  });

  it('再構築前のアプリが発行した IIDX2- 共有コードをそのまま読める', () => {
    expect(decodeShareCode(OLD_CODE).config).toEqual({
      ...DEFAULT_GENERATOR_CONFIG,
      mode: 'gachi',
      level: 15,
      seed: 314159,
      // コードに書かれた値が、今の初期値より優先される
      bpm: 180,
      density: 15.5,
      sranGuardMs: 60,
      chordAvgCount: 3.6,
    });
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
    expect(sanitized.density).toBe(DENSITY_RANGE.max);
    expect(sanitized.measures).toBe(4);
    expect(sanitized.sranGuardMs).toBe(20);
    expect(RATE_MIN).toBe(0.5);
    expect(RATE_MAX).toBe(2.0);
  });
});