import { defineConfig } from 'vitest/config';

// Integration tests against the local Supabase stack (npm run db:start).
export default defineConfig({
  test: {
    include: ['supabase/tests/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
