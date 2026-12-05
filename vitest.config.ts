import { defineConfig } from 'vitest/config';
import path from 'node:path';
export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname) } },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    env: { DB_MODE: 'pglite', PGLITE_DIR: 'memory://', AI_MODE: 'mock' },
    testTimeout: 30000,
  },
});
