import { useEffect, useState } from 'react';
import { loadRivals } from '../engine/versus/rivalStore';

export interface RivalScore {
  name: string;
  exScore: number;
}

/** 読み込んであるライバルの中で、この譜面の EX スコアがいちばん高い人（SCR-009） */
export function useRivalBest(md5: string | null): RivalScore | null {
  const [found, setFound] = useState<{ md5: string; best: RivalScore | null } | null>(null);
  useEffect(() => {
    if (!md5) return;
    let alive = true;
    void loadRivals().then((cards) => {
      const scores = cards.flatMap((c) => c.records.filter((r) => r.md5 === md5 && r.exScore !== null).map((r) => ({ name: c.name, exScore: r.exScore! })));
      if (alive) setFound({ md5, best: scores.sort((a, b) => b.exScore - a.exScore)[0] ?? null });
    }, () => undefined);
    return () => {
      alive = false;
    };
  }, [md5]);
  return found?.md5 === md5 ? found.best : null;
}
