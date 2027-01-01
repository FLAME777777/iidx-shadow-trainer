import { useEffect } from 'react';
import { mediaOf, urlOf } from '../songMedia';

/** 皿を止めてから、試し聞きが始まるまで */
const WAIT_MS = 500;
const VOLUME = 0.6;

/** 試し聞き用の音が付いている曲だけ、選んでいる間くり返し流す */
export function SongPreview({ md5 }: { md5: string }) {
  useEffect(() => {
    let alive = true;
    let stop = () => undefined as void;
    const timer = window.setTimeout(() => void mediaOf(md5).then(async (m) => {
      if (!alive || !m?.preview) return;
      const { url, free } = await urlOf(m.preview);
      if (!alive) return free();
      const audio = new Audio(url);
      audio.loop = true;
      audio.volume = VOLUME;
      stop = () => {
        audio.pause();
        audio.removeAttribute('src');
        free();
      };
      await audio.play();
    }).catch(() => undefined), WAIT_MS);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      stop();
    };
  }, [md5]);
  return null;
}
