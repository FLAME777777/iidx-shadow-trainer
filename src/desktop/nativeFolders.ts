import { invoke } from '@tauri-apps/api/core';
import type { FolderHost } from './songFolders';

export const nativeFolders: FolderHost = {
  folders: () => invoke('song_folders'),
  pick: () => invoke('song_folder_pick'),
  forget: (id) => invoke('song_folder_forget', { id }),
  scan: (id) => invoke('song_scan', { id }),
  names: (id, folder) => invoke('song_names', { id, folder }),
  // Worker からも読めるように、呼び出しではなく場所で渡す
  url: (id, path) => `http://songs.localhost/${id}/${path.split('/').map(encodeURIComponent).join('/')}`,
};
