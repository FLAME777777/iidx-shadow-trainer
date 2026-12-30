import { invoke } from '@tauri-apps/api/core';
import { requestLibrary } from '../engine/bms/library';
import { setSongFolders } from '../platform/files';
import { setInput } from '../platform/input';
import { setSoundDevice, setSoundOutput } from '../platform/sound';
import { openNativeInput } from './nativeInput';
import { openNativeSound } from './nativeSound';
import { setStore } from '../platform/storage';
import { createNativeStore } from './nativeStore';
import { startNativeClock } from './nativeClock';
import { nativeFolders } from './nativeFolders';
import { createSongFolders } from './songFolders';

/** 端末の機能を Rust のものに差し替えてから、Web版と同じ画面を開く */
await invoke('begin');
setStore(createNativeStore(await invoke('settings_load'), (changes) => invoke('settings_save', { changes })));
const clock = await startNativeClock();
const [keys, sound] = await Promise.all([openNativeInput(clock), openNativeSound(clock)]);
setInput(keys);
setSoundOutput(sound.open);
setSoundDevice(sound.device);
const folders = createSongFolders(nativeFolders, (files) => requestLibrary('scan', files));
setSongFolders(folders);
await import('../main');
await folders.start();
