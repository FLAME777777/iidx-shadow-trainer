import { invoke } from '@tauri-apps/api/core';
import { requestLibrary } from '../engine/bms/library';
import { runsSaved } from '../engine/runStore';
import { announceClosing } from '../platform/closing';
import { setSongFolders } from '../platform/files';
import { setLinks } from '../platform/links';
import { setLeavingWatch } from '../platform/leaving';
import { setMovies } from '../platform/movies';
import { input, setInput } from '../platform/input';
import { setSoundDevice, setSoundOutput } from '../platform/sound';
import { setStore } from '../platform/storage';
import { startNativeClock } from './nativeClock';
import { nativeFolders } from './nativeFolders';
import { nativeLinks, openLinksOutside } from './nativeLinks';
import { openNativeInput } from './nativeInput';
import { nativeMovies } from './nativeMovies';
import { openNativeSound } from './nativeSound';
import { createNativeStore } from './nativeStore';
import { createSongFolders } from './songFolders';

/** 端末の機能を Rust のものに差し替えてから、Web版と同じ画面を開く */
await invoke('begin');
const store = createNativeStore(await invoke('settings_load'), (changes) => invoke('settings_save', { changes }));
setStore(store);

const close = async () => {
  announceClosing();
  // 止まったことで変わる設定も、書いてから閉じる
  await new Promise((r) => setTimeout(r, 50));
  await Promise.all([runsSaved(), store.settled()]);
  await invoke('window_quit');
};
const leaving = new Set<() => void>();
setLeavingWatch((listener) => {
  leaving.add(listener);
  return () => void leaving.delete(listener);
});
const clock = await startNativeClock();
const [keys, sound] = await Promise.all([openNativeInput(clock, () => void close(), () => leaving.forEach((f) => f())), openNativeSound(clock)]);
setInput(keys);
setSoundOutput(sound.open);
setSoundDevice(sound.device);
input.listenKeys({
  first: true,
  down: (e) => {
    if (e.code !== 'F11') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) void invoke('window_fullscreen');
  },
});
const folders = createSongFolders(nativeFolders, (files) => requestLibrary('scan', files));
setSongFolders(folders);
setLinks(nativeLinks);
setMovies(nativeMovies);
openLinksOutside();
await import('../main');
await folders.start();
