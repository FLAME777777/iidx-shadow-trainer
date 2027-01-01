import { useEffect, useState } from 'react';
import { mediaOf, urlOf } from '../songMedia';

/** 曲に付いている絵。なければ何も出さない */
export function SongArt({ md5, className = '' }: { md5: string; className?: string }) {
  const [art, setArt] = useState<{ md5: string; url: string } | null>(null);
  useEffect(() => {
    let alive = true;
    let free = () => undefined as void;
    void mediaOf(md5).then(async (m) => {
      if (!alive || !m?.art) return;
      const made = await urlOf(m.art);
      if (!alive) return made.free();
      free = made.free;
      setArt({ md5, url: made.url });
    }).catch(() => undefined);
    return () => {
      alive = false;
      free();
    };
  }, [md5]);
  return art?.md5 === md5 ? <img className={`song-art ${className}`} src={art.url} alt="" onError={() => setArt(null)} /> : null;
}
