import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/{engine,desktop,platform}/__tests__/**/*.test.ts'],
    // たくさんの譜面を作るテストがあり、CI の機械では手元の3倍以上かかる
    testTimeout: 20_000,
  },
});