export const RATE_MIN = 0.5;
export const RATE_MAX = 2.0;
export const STEP_UP_MAX = RATE_MAX;

export const JUDGE_OFFSET_MIN = -150;
export const JUDGE_OFFSET_MAX = 150;

export const LOW_REFRESH_WARN_HZ = 75;

export const GENERATOR_VERSION = '1.20.0';
// 配置変換・判定の結果が変わる改修をしたら上げる（プレイ記録に保存される）
export const PLACEMENT_VERSION = '1.0.0';
export const JUDGE_VERSION = '1.3.0';

/** 読めるコードの版。古い版のコードは設定だけを引き継ぎ、譜面は変わる */
export const SUPPORTED_GENERATOR_VERSIONS = ['1.1.0', '1.2.0', '1.3.0', '1.4.0', '1.5.0', '1.6.0', '1.7.0', '1.8.0', '1.9.0', '1.10.0', '1.11.0', '1.12.0', '1.13.0', '1.14.0', '1.15.0', '1.16.0', '1.17.0', '1.18.0', '1.19.0', '1.20.0'] as const;

/** 目標の平均密度（鍵盤、打/秒）。実譜面の4秒間の最大まで */
export const DENSITY_RANGE = { min: 4, max: 30 } as const;

export const SHARE_CODE_MAX_LEN = 6000;
export const SHARE_DECODED_MAX_BYTES = 32 * 1024; // 32KB

export const MAX_AUDIO_FILE_BYTES = 5 * 1024 * 1024; // 5MB
export const MAX_MEDIA_BYTES = 50 * 1024 * 1024;     // 50MB

/** 緑数字の範囲。終わりの値を次のプレイへ引き継ぐので、速さの変わる譜面の両端も入る広さにする */
export const GREEN_MIN = 50;
export const GREEN_MAX = 2000;
export const clampGreen = (green: number): number => Math.max(GREEN_MIN, Math.min(GREEN_MAX, Math.round(green)));
