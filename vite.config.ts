import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { APP_NAME } from './src/engine/identity.ts'

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }

function commitId(): string {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
  } catch {
    return 'unknown'
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    { name: 'app-name', transformIndexHtml: (html) => html.replaceAll('%APP_NAME%', APP_NAME) },
  ],
  define: { __APP_VERSION__: JSON.stringify(`${version}+${commitId()}`) },
  // GitHub Pages の URL（リポジトリ名）に対応する。リポジトリを改名したらここも変える
  base: '/iidx-shadow-trainer/',
})
