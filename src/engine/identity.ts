/**
 * アプリの名称と、名称に由来する識別子の唯一の定義場所。
 *
 * 改名するときに変えるのは APP_NAME だけ。STORAGE_NAMESPACE は利用者のブラウザに残っている
 * データの住所なので、名称とは切り離して固定する（変えると設定・履歴が見えなくなる）。
 */
export const APP_NAME = 'IIDX Shadow Trainer';

export const STORAGE_NAMESPACE = 'iidx-shadow-trainer';

/** 発行する共有コードの接頭辞。改名時に新しい接頭辞へ変えても、受理リストに旧接頭辞を残せば読める。 */
export const SHARE_PREFIX = 'IIDX2-';
export const ACCEPTED_SHARE_PREFIXES: readonly string[] = [SHARE_PREFIX];

export function storageKey(name: string): string {
  return `${STORAGE_NAMESPACE}:${name}`;
}
