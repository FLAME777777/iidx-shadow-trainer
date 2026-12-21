export const RATE_MIN = 0.5;
export const RATE_MAX = 2.0;
export const STEP_UP_MAX = RATE_MAX;

export const GENERATOR_VERSION = '1.1.0';
export const SUPPORTED_GENERATOR_VERSIONS = ['1.1.0'] as const;

export const SHARE_CODE_MAX_LEN = 6000;
export const SHARE_DECODED_MAX_BYTES = 32 * 1024; // 32KB

export const MAX_AUDIO_FILE_BYTES = 5 * 1024 * 1024; // 5MB
export const MAX_MEDIA_BYTES = 50 * 1024 * 1024;     // 50MB