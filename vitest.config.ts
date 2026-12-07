import { defineConfig } from 'vitest/config';
import path from 'node:path';
export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname) } },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    env: { DB_MODE: 'pglite', PGLITE_DIR: 'memory://', AI_MODE: 'mock', AI_FIXTURES_DIR: path.resolve(import.meta.dirname, 'tests', 'fixtures-ai') },
    testTimeout: 30000,
  },
});
