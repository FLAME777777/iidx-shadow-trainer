import { invoke } from '@tauri-apps/api/core';
import type { MovieHost } from '../platform/movies';

export const nativeMovies: MovieHost = {
  set: (state) => invoke('movies_set', state),
  convert: async (bytes) => new Uint8Array(await invoke<ArrayBuffer>('movie_convert', bytes)),
  state: () => invoke('movies_state'),
};
