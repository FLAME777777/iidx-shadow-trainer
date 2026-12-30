import { storageKey } from '../identity';
import { storage } from '../../platform/storage';

/** 相手に見せる自分の名前と、同じ人のカードだと分かるための ID。名前は本人が決めたものだけ */
export interface PlayerProfile {
  id: string;
  name: string;
}

const KEY = storageKey('player');
const NAME_LIMIT = 24;

export const cleanName = (name: unknown): string => (typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, NAME_LIMIT) : '');
export const isPlayerId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v);

export function newPlayerId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

let memory: PlayerProfile | null = null;

export function loadProfile(): PlayerProfile {
  if (memory) return memory;
  try {
    const raw: unknown = JSON.parse(storage.getItem(KEY) ?? 'null');
    if (raw && typeof raw === 'object' && 'id' in raw && isPlayerId(raw.id)) memory = { id: raw.id, name: cleanName('name' in raw ? raw.name : '') };
  } catch {
    // 読めなければ作り直す
  }
  if (!memory) saveProfile({ id: newPlayerId(), name: '' });
  return memory!;
}

export function saveProfile(profile: PlayerProfile): void {
  memory = { id: profile.id, name: cleanName(profile.name) };
  try {
    storage.setItem(KEY, JSON.stringify(memory));
  } catch {
    // 保存できない環境では、開いている間だけ使う
  }
}
