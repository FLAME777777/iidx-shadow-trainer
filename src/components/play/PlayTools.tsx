import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

/** マウスを止めてから、操作の帯を消すまで */
const AWAKE_MS = 2500;

/** プレイ画面の操作の帯。コントローラーで遊んでいる間は出さず、マウスを動かしたときだけ出す */
export function PlayTools({ children }: { children: ReactNode }) {
  const [awake, setAwake] = useState(false);
  useEffect(() => {
    let timer = 0;
    const wake = (e: MouseEvent) => {
      // 窓が動いただけでも、動きのない mousemove が届く
      if (e.movementX === 0 && e.movementY === 0) return;
      setAwake(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setAwake(false), AWAKE_MS);
    };
    window.addEventListener('mousemove', wake);
    return () => {
      window.removeEventListener('mousemove', wake);
      window.clearTimeout(timer);
    };
  }, []);
  return awake ? <div className="play-tools">{children}</div> : null;
}
