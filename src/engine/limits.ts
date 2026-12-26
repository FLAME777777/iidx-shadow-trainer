export const RATE_MIN = 0.5;
export const RATE_MAX = 2.0;
export const STEP_UP_MAX = RATE_MAX;

export const JUDGE_OFFSET_MIN = -150;
export const JUDGE_OFFSET_MAX = 150;

export const LOW_REFRESH_WARN_HZ = 75;

export const GENERATOR_VERSION = '1.2.0';
// 配置変換・判定の結果が変わる改修をしたら上げる（プレイ記録に保存される）
export const PLACEMENT_VERSION = '1.0.0';
export const JUDGE_VERSION = '1.1.0';

/** 1.2.0 で連皿の並びだけが変わった。それ以外の譜面は 1.1.0 のコードからも同じものになる */
export const SUPPORTED_GENERATOR_VERSIONS = ['1.1.0', '1.2.0'] as const;

export const SHARE_CODE_MAX_LEN = 6000;
export const SHARE_DECODED_MAX_BYTES = 32 * 1024; // 32KB

export const MAX_AUDIO_FILE_BYTES = 5 * 1024 * 1024; // 5MB
export const MAX_MEDIA_BYTES = 50 * 1024 * 1024;     // 50MB
