import { useEffect } from 'react';
import { storageKey } from './engine/identity';
import { useLiveStore } from './liveStore';
import type { LiveStore } from './liveStore';
import { onClosing } from './platform/closing';
import { storage } from './platform/storage';

/** 今日の練習時間（秒）と打鍵の数 */
export interface DailyPractice {
  date: string;
  playSec: number;
  presses: number;
}

const DAILY_PRACTICE_KEY = storageKey('daily-practice-v1');

export function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

/** 今日の分だけを読む。日付が変わっていれば 0 から */
export function loadDailyPractice(): DailyPractice {
  const today = todayKey();
  try {
    const raw = storage.getItem(DAILY_PRACTICE_KEY);
    if (!raw) return { date: today, playSec: 0, presses: 0 };
    const parsed = JSON.parse(raw) as { date?: string; playSec?: number; presses?: number };
    if (parsed.date !== today) return { date: today, playSec: 0, presses: 0 };
    return {
      date: today,
      playSec:
        typeof parsed.playSec === 'number' && Number.isFinite(parsed.playSec)
          ? Math.max(0, parsed.playSec)
          : 0,
      presses:
        typeof parsed.presses === 'number' && Number.isFinite(parsed.presses)
          ? Math.max(0, Math.round(parsed.presses))
          : 0,
    };
  } catch {
    return { date: today, playSec: 0, presses: 0 };
  }
}

/** 今日の練習時間と打鍵の数を数え、端末に残す */
export function useDailyPractice(): LiveStore<DailyPractice> {
  const dailyStore = useLiveStore(loadDailyPractice);

  // 打鍵ごとに変わるので、保存は1秒に1回まで
  useEffect(() => {
    let timer: number | null = null;
    const save = () => {
      timer = null;
      try {
        storage.setItem(DAILY_PRACTICE_KEY, JSON.stringify(dailyStore.get()));
      } catch {
        // 無視
      }
    };
    const flush = () => {
      if (timer === null) return;
      window.clearTimeout(timer);
      save();
    };
    const unsubscribe = dailyStore.subscribe(() => {
      timer ??= window.setTimeout(save, 1000);
    });
    window.addEventListener('pagehide', flush);
    const forget = onClosing(flush);
    return () => {
      forget();
      unsubscribe();
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [dailyStore]);

  return dailyStore;
}
