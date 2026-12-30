import { defineConfig, mergeConfig } from 'vite'
import base from './vite.config.ts'

/** PC版の試作の画面。Web版のビルドには入れない */
export default mergeConfig(
  base,
  defineConfig({ base: './', build: { outDir: 'dist-desktop', rollupOptions: { input: 'desktop.html' } } }),
)
