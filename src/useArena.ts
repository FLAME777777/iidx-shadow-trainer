import { useEffect, useState, useSyncExternalStore } from 'react';
import { loadOwnChart, packOwnSong } from './bmsSongs';
import { keepReceived } from './storedSongs';
import { ArenaClient } from './engine/arena/client';
import type { ArenaState } from './engine/arena/client';

export interface Arena {
  client: ArenaClient;
  state: ArenaState;
}

/** 部屋との接続。画面を移っても切れないよう、アプリのいちばん外側で1つだけ持つ */
export function useArena(): Arena {
  const [client] = useState(() => new ArenaClient(loadOwnChart, { pack: packOwnSong, keep: keepReceived }));
  const state = useSyncExternalStore(client.subscribe, client.getState);
  useEffect(() => () => client.disconnect(), [client]);
  return { client, state };
}
