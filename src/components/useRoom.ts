import { useLayoutEffect, useState } from 'react';
import type { RefObject } from 'react';

/** 枠の下の余白（px） */
export const EDGE = 30;

/** 置いた場所から画面の下までの高さ（px） */
export function useRoom(ref: RefObject<HTMLElement | null>, below = EDGE): number {
  const [room, setRoom] = useState(480);
  useLayoutEffect(() => {
    const measure = () => {
      const box = ref.current;
      const home = box?.closest('.home-container');
      if (box && home) setRoom(Math.max(240, Math.floor(home.getBoundingClientRect().bottom - box.getBoundingClientRect().top - home.scrollTop - below)));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(document.documentElement);
    const above = ref.current?.closest('.panel');
    if (above) watch.observe(above);
    return () => watch.disconnect();
  }, [ref, below]);
  return room;
}
