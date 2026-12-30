import { useEffect } from 'react';
import { useLiveStore } from '../liveStore';
import { todayKey, useDailyPractice } from '../useDailyPractice';

interface PracticeTimeInput {
  isPlaying: boolean;
  view: 'home' | 'play';
}

/** 今日の練習時間と打鍵の数、続けて遊んでいる時間を数える */
export function usePracticeTime({
  isPlaying,
  view,
}: PracticeTimeInput) {
  const dailyStore = useDailyPractice();
  const setDailyPractice = dailyStore.set;
  const continuousStore = useLiveStore(() => 0);
  const setContinuousPlaySec = continuousStore.set;

  useEffect(() => {
    if (!isPlaying || view !== 'play') return;
    const id = window.setInterval(() => {
      const today = todayKey();
      setDailyPractice((prev) =>
        prev.date === today
          ? { ...prev, playSec: prev.playSec + 1 }
          : { date: today, playSec: 1, presses: 0 }
      );
      setContinuousPlaySec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isPlaying, view, setDailyPractice, setContinuousPlaySec]);

  const bumpDailyPress = () => {
    const today = todayKey();
    setDailyPractice((prev) =>
      prev.date === today
        ? { ...prev, presses: prev.presses + 1 }
        : { date: today, playSec: 0, presses: 1 }
    );
  };

  return { bumpDailyPress, dailyStore, continuousStore, setContinuousPlaySec };
}
